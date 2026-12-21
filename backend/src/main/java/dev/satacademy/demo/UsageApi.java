package dev.satacademy.demo;

import java.sql.Timestamp;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * How students use books and recordings. The reader reports a session every few seconds; staff see
 * per item and per student: how many times it was opened, how long it was open, and how long the
 * student was actually reading or watching ("active"). A teacher sees only their own students.
 */
@RestController
@RequestMapping("/api/usage")
public class UsageApi {
  private final JdbcTemplate db;
  private final org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate named;
  private final AuthService auth;
  private final StaffScope scope;
  private final BooksApi books;
  private final AccessApi access;

  public UsageApi(
      JdbcTemplate db, AuthService auth, StaffScope scope, BooksApi books, AccessApi access) {
    this.db = db;
    this.named = new org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate(db);
    this.auth = auth;
    this.scope = scope;
    this.books = books;
    this.access = access;
  }

  private static String kindOf(String k) {
    return switch (k) {
      case "book" -> "BOOK";
      case "recording" -> "RECORDING";
      default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown kind");
    };
  }

  private static int num(Object o, int max) {
    return o instanceof Number n ? Math.max(0, Math.min(max, n.intValue())) : 0;
  }

  /**
   * The reader calls this every ~15 s and when it closes. Values are running totals for the
   * session.
   */
  @PutMapping("/{kind}/{ref}/ping")
  Map<String, Object> ping(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable String kind,
      @PathVariable long ref,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    String k = kindOf(kind);
    // Only students are measured; staff opening a book or recording to check it do not count.
    if (!auth.isStudent(user)) return Map.of("saved", false);
    boolean ok =
        k.equals("BOOK") ? books.bookVisible(user, ref) : access.has(user, "RECORDING", ref);
    if (!ok) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    String key = Objects.toString(in.get("key"), "");
    if (!key.matches("[A-Za-z0-9-]{8,40}"))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Bad session key");
    long uid = ((Number) user.get("id")).longValue();
    var now = new Timestamp(System.currentTimeMillis());
    var found =
        db.queryForList(
            "select started_at from usage_sessions where user_id=? and session_key=? and kind=? and ref_id=?",
            uid,
            key,
            k,
            ref);
    if (found.isEmpty()) {
      try {
        db.update(
            "insert into usage_sessions(user_id,kind,ref_id,session_key,started_at,last_seen_at) values(?,?,?,?,?,?)",
            uid,
            k,
            ref,
            key,
            now,
            now);
      } catch (DuplicateKeyException ignored) {
        // Another ping of the same session won the race; the update below still applies.
      }
      found =
          db.queryForList(
              "select started_at from usage_sessions where user_id=? and session_key=? and kind=? and ref_id=?",
              uid,
              key,
              k,
              ref);
      if (found.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }
    // A client cannot report more time than has really passed since the session started.
    long elapsed =
        (now.getTime() - ((Timestamp) found.get(0).values().iterator().next()).getTime()) / 1000
            + 5;
    int open = (int) Math.min(num(in.get("openSeconds"), 86_400), elapsed);
    int active = Math.min(num(in.get("activeSeconds"), 86_400), open);
    int pages = num(in.get("pagesViewed"), 100_000);
    Integer page = in.get("page") instanceof Number p && p.intValue() > 0 ? p.intValue() : null;
    int total = num(in.get("total"), 1_000_000);
    if (total > 0)
      db.update(
          "update usage_sessions set total=? where user_id=? and session_key=?", total, uid, key);
    saveEvents(uid, k, ref, key, in.get("events"), now);
    db.update(
        "update usage_sessions set last_seen_at=?, open_seconds=greatest(open_seconds,?), active_seconds=greatest(active_seconds,?), pages_viewed=greatest(pages_viewed,?) where user_id=? and session_key=?",
        now,
        open,
        active,
        pages,
        uid,
        key);
    // Only books report a page. PostgreSQL cannot type a null bound into "? is null", so this is a
    // separate update.
    if (page != null)
      db.update(
          "update usage_sessions set max_page=? where user_id=? and session_key=? and (max_page is null or max_page<?)",
          page,
          uid,
          key,
          page);
    return Map.of("saved", true);
  }

  private static final Set<String> EVENT_TYPES =
      Set.of("OPEN", "PAGE", "PLAY", "PAUSE", "SEEK", "END");

  /**
   * Stores the events the reader batched since its last ping. A resent event (same seq) is ignored.
   */
  private void saveEvents(long uid, String kind, long ref, String key, Object raw, Timestamp now) {
    if (!(raw instanceof List<?> list)) return;
    int n = 0;
    for (Object o : list) {
      if (n++ >= 100 || !(o instanceof Map<?, ?> e)) break;
      String type = Objects.toString(e.get("type"), "");
      if (!EVENT_TYPES.contains(type) || !(e.get("seq") instanceof Number seq)) continue;
      long at = e.get("at") instanceof Number t ? t.longValue() : now.getTime();
      // A phone clock can be off; never store a time from the far past or future.
      at = Math.max(now.getTime() - 86_400_000L, Math.min(now.getTime() + 60_000L, at));
      try {
        db.update(
            "insert into activity_events(user_id,kind,ref_id,session_key,seq,type,at,page,position,seconds) values(?,?,?,?,?,?,?,?,?,?)",
            uid,
            kind,
            ref,
            key,
            Math.max(0, seq.intValue()),
            type,
            new Timestamp(at),
            e.get("page") instanceof Number p && p.intValue() > 0 ? p.intValue() : null,
            e.get("position") instanceof Number p
                ? Math.max(0, Math.min(p.intValue(), 1_000_000))
                : null,
            e.get("seconds") instanceof Number s
                ? Math.max(0, Math.min(s.intValue(), 86_400))
                : null);
      } catch (DuplicateKeyException ignored) {
        // Already stored by an earlier ping that the browser did not hear back from.
      }
    }
  }

  private List<Long> ids(Map<String, Object> user, Long teacherId) {
    var out = new ArrayList<Long>();
    for (var s : scope.students(user, teacherId)) out.add(((Number) s.get("id")).longValue());
    return out;
  }

  private Map<String, Object> staff(String authz) {
    var user = auth.require(authz);
    if (auth.isStudent(user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    return user;
  }

  private static Map<String, Object> row(Map<String, Object> r, String... fields) {
    var m = new LinkedHashMap<String, Object>();
    for (String f : fields) m.put(f, r.get(f.toUpperCase()));
    return m;
  }

  private static final String TOTALS =
      "count(*) opens, coalesce(sum(s.open_seconds),0) open_seconds, coalesce(sum(s.active_seconds),0) active_seconds, max(s.last_seen_at) last_at";

  // Fixed SQL only: the caller's values (kind, ids, dates) are bound as named parameters, never
  // joined into the text.
  private static final String SUMMARY_SQL =
      "select s.ref_id, count(distinct s.user_id) students, "
          + TOTALS
          + " from usage_sessions s where s.kind=:kind and s.user_id in (:ids) and s.started_at >= :since group by s.ref_id";
  private static final String ITEM_SQL =
      "select u.id, u.name, "
          + TOTALS
          + ", max(s.max_page) max_page from usage_sessions s join users u on u.id=s.user_id where s.kind=:kind and s.ref_id=:ref and s.user_id in (:ids) group by u.id,u.name order by max(s.last_seen_at) desc";

  /** Never an empty IN list. */
  private static List<Long> idList(List<Long> ids) {
    return ids.isEmpty() ? List.of(-1L) : ids;
  }

  /** Every book (or recording) with how many students opened it and for how long. */
  @GetMapping("/summary")
  List<Map<String, Object>> summary(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestParam String kind,
      @RequestParam(required = false) Long teacherId,
      @RequestParam(defaultValue = "0") int days) {
    var user = staff(authz);
    String k = kindOf(kind);
    var ids = ids(user, teacherId);
    String titles =
        k.equals("BOOK") ? "select id,title from books" : "select id,title from recordings";
    var used = new HashMap<Long, Map<String, Object>>();
    var since =
        java.sql.Timestamp.from(
            days > 0
                ? java.time.Instant.now()
                    .minus(Math.min(days, 366), java.time.temporal.ChronoUnit.DAYS)
                : java.time.Instant.EPOCH);
    for (var r :
        named.queryForList(SUMMARY_SQL, Map.of("kind", k, "ids", idList(ids), "since", since)))
      used.put(((Number) r.get("REF_ID")).longValue(), r);
    var out = new ArrayList<Map<String, Object>>();
    for (var t : db.queryForList(titles + " order by id desc")) {
      long id = ((Number) t.get("ID")).longValue();
      var u = used.get(id);
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("title", t.get("TITLE"));
      m.put("students", u == null ? 0 : u.get("STUDENTS"));
      m.put("opens", u == null ? 0 : u.get("OPENS"));
      m.put("openSeconds", u == null ? 0 : u.get("OPEN_SECONDS"));
      m.put("activeSeconds", u == null ? 0 : u.get("ACTIVE_SECONDS"));
      m.put("lastAt", u == null || u.get("LAST_AT") == null ? null : u.get("LAST_AT").toString());
      out.add(m);
    }
    return out;
  }

  /** One book or recording: each student's opens, time and furthest page. */
  @GetMapping("/item/{kind}/{ref}")
  List<Map<String, Object>> item(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable String kind,
      @PathVariable long ref,
      @RequestParam(required = false) Long teacherId) {
    var user = staff(authz);
    String k = kindOf(kind);
    var out = new ArrayList<Map<String, Object>>();
    var who = ids(user, teacherId);
    for (var r : named.queryForList(ITEM_SQL, Map.of("kind", k, "ref", ref, "ids", idList(who)))) {
      var m = row(r, "id", "name", "opens");
      m.put("openSeconds", r.get("OPEN_SECONDS"));
      m.put("activeSeconds", r.get("ACTIVE_SECONDS"));
      m.put("maxPage", r.get("MAX_PAGE"));
      m.put("lastAt", r.get("LAST_AT") == null ? null : r.get("LAST_AT").toString());
      out.add(m);
    }
    return out;
  }

  /** One student: every book and recording they opened. */
  @GetMapping("/student/{id}")
  List<Map<String, Object>> student(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var user = staff(authz);
    if (!ids(user, null).contains(id)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    var out = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select s.kind, s.ref_id, coalesce(b.title, rc.title, '(removed)') title, "
                + TOTALS
                + ", max(s.max_page) max_page from usage_sessions s left join books b on s.kind='BOOK' and b.id=s.ref_id left join recordings rc on s.kind='RECORDING' and rc.id=s.ref_id where s.user_id=? group by s.kind,s.ref_id,b.title,rc.title order by max(s.last_seen_at) desc",
            id)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("kind", r.get("KIND"));
      m.put("refId", r.get("REF_ID"));
      m.put("title", r.get("TITLE"));
      m.put("opens", r.get("OPENS"));
      m.put("openSeconds", r.get("OPEN_SECONDS"));
      m.put("activeSeconds", r.get("ACTIVE_SECONDS"));
      m.put("maxPage", r.get("MAX_PAGE"));
      m.put("lastAt", r.get("LAST_AT") == null ? null : r.get("LAST_AT").toString());
      out.add(m);
    }
    return out;
  }
}
