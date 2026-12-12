package dev.satacademy.demo;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/**
 * Telegram-style chat. Direct rooms exist for every teacher-student link; groups are created by
 * teachers/admins. Messages are text or stickers, can reply to another message and carry one emoji
 * reaction per person (10 allowed). Status per own message: SENT (stored) -> DELIVERED (every other
 * member's app fetched it) -> SEEN (at least one other member read it).
 */
@RestController
@RequestMapping("/api/chat")
public class ChatApi {
  static final List<String> REACTIONS =
      List.of("👍", "❤️", "✅", "🔥", "😂", "😮", "😢", "👏", "🎉", "🙏");
  private final JdbcTemplate db;
  private final AuthService auth;
  private final AccountsApi accounts;
  private final HomeworkApi homework;
  private final NotificationPrefs prefs;
  private final Path chatDir = Path.of("local-data", "uploads", "chat");
  private static final Set<String> QUESTION_IMAGES = Set.of("png", "jpg", "jpeg");
  private final Map<Long, Map<Long, Long>> typing = new ConcurrentHashMap<>();
  private final BooksApi books;

  public ChatApi(
      BooksApi books,
      JdbcTemplate db,
      AuthService auth,
      AccountsApi accounts,
      HomeworkApi homework,
      NotificationPrefs prefs) {
    this.books = books;
    this.db = db;
    this.auth = auth;
    this.accounts = accounts;
    this.homework = homework;
    this.prefs = prefs;
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private boolean has(Map<String, Object> u, String r) {
    return ((List<?>) u.get("roles")).contains(r);
  }

  private boolean staff(Map<String, Object> u) {
    return has(u, "ADMIN") || has(u, "TEACHER");
  }

  private String str(Object o) {
    return o == null ? "" : o.toString().trim();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private ResponseStatusException forbid(String m) {
    return new ResponseStatusException(HttpStatus.FORBIDDEN, m);
  }

  private Map<String, Object> userRow(long id) {
    var r = db.queryForList("select id,name,status,roles from users where id=?", id);
    return r.isEmpty() ? null : r.get(0);
  }

  private String nameOf(long id) {
    var r = userRow(id);
    return r == null ? "Unknown" : str(r.get("NAME"));
  }

  /** Makes sure a direct room exists for every teacher-student link of this user. */
  static final Object ROOM_LOCK = new Object();

  private void ensureDirect(Map<String, Object> u) {
    synchronized (ROOM_LOCK) {
      ensureDirectLocked(u);
    }
  }

  private void ensureDirectLocked(Map<String, Object> u) {
    accounts.ensureSeed();
    boolean student = has(u, "STUDENT");
    long me = uid(u);
    for (var l :
        db.queryForList(
            "select teacher_id,student_id from teacher_students where "
                + (student ? "student_id" : "teacher_id")
                + "=?",
            me)) {
      long t = lng(l.get("TEACHER_ID")), s = lng(l.get("STUDENT_ID"));
      Integer n =
          db.queryForObject(
              "select count(*) from rooms where direct_a=? and direct_b=?", Integer.class, t, s);
      if (n != null && n > 0) continue;
      db.update("insert into rooms(kind,title,direct_a,direct_b) values('DIRECT',null,?,?)", t, s);
      long id =
          db.queryForObject(
              "select id from rooms where direct_a=? and direct_b=?", Long.class, t, s);
      db.update("insert into room_members(room_id,user_id,role) values(?,?,'MEMBER')", id, t);
      db.update("insert into room_members(room_id,user_id,role) values(?,?,'MEMBER')", id, s);
      // carry over any history from the first-generation conversations table
      for (var old :
          db.queryForList(
              "select m.* from conv_messages m join conversations c on c.id=m.conversation_id where c.teacher_id=? and c.student_id=? order by m.id",
              t,
              s))
        db.update(
            "insert into room_messages(room_id,sender_id,body,sent_at) values(?,?,?,?)",
            id,
            lng(old.get("SENDER_ID")),
            old.get("BODY"),
            old.get("SENT_AT"));
    }
  }

  private Map<String, Object> member(long room, long user) {
    var r =
        db.queryForList(
            "select * from room_members where room_id=? and user_id=? and has_left=false",
            room,
            user);
    if (r.isEmpty()) throw forbid("You are not part of this chat");
    return r.get(0);
  }

  private Map<String, Object> room(long id) {
    var r = db.queryForList("select * from rooms where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Chat not found");
    return r.get(0);
  }

  private boolean isGroup(Map<String, Object> r) {
    return "GROUP".equals(r.get("KIND"));
  }

  /** A group chat run as a questions session: students send screenshots only. */
  private boolean questions(Map<String, Object> r) {
    return "QUESTIONS".equals(r.get("MODE"));
  }

  private boolean canManage(Map<String, Object> u, long roomId) {
    if (has(u, "ADMIN")) return true;
    var r =
        db.queryForList(
            "select role from room_members where room_id=? and user_id=? and has_left=false",
            roomId,
            uid(u));
    return !r.isEmpty() && "OWNER".equals(r.get(0).get("ROLE"));
  }

  private long otherOf(Map<String, Object> room, long me) {
    return lng(room.get("DIRECT_A")) == me ? lng(room.get("DIRECT_B")) : lng(room.get("DIRECT_A"));
  }

  private boolean writable(Map<String, Object> room, Map<String, Object> u) {
    if (!"ACTIVE".equals(userRow(uid(u)).get("STATUS"))) return false;
    if (isGroup(room)) return true;
    long other = otherOf(room, uid(u));
    var o = userRow(other);
    if (o == null || !"ACTIVE".equals(o.get("STATUS"))) return false;
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            lng(room.get("DIRECT_A")),
            lng(room.get("DIRECT_B")));
    return n != null && n > 0;
  }

  /** Presence: the last time this person had the app open and talking to the server. */
  private void touch(long me) {
    db.update("update users set last_active_at=current_timestamp where id=?", me);
  }

  private long lastSeen(long id) {
    var r = db.queryForList("select last_active_at from users where id=?", id);
    return r.isEmpty() ? 0 : ms(r.get(0).get("LAST_ACTIVE_AT"));
  }

  private void markDelivered(long me) {
    db.update(
        "update room_members m set last_delivered_id=coalesce((select max(x.id) from room_messages x where x.room_id=m.room_id),0) where m.user_id=? and m.has_left=false",
        me);
  }

  private String status(long msgId, long room, long me) {
    var others =
        db.queryForList(
            "select last_read_id,last_delivered_id from room_members where room_id=? and user_id<>? and has_left=false",
            room,
            me);
    if (others.isEmpty()) return "SENT";
    boolean seen = others.stream().anyMatch(o -> lng(o.get("LAST_READ_ID")) >= msgId),
        delivered = others.stream().allMatch(o -> lng(o.get("LAST_DELIVERED_ID")) >= msgId);
    return seen ? "SEEN" : delivered ? "DELIVERED" : "SENT";
  }

  private String preview(Map<String, Object> m) {
    if (Boolean.TRUE.equals(m.get("DELETED"))) return "Message deleted";
    String k = str(m.get("KIND"));
    return "STICKER".equals(k)
        ? "Sticker " + m.get("BODY")
        : "FILE".equals(k)
            ? "📎 " + m.get("BODY")
            : "BOOK".equals(k)
                ? "📚 " + m.get("BODY")
                : "HW".equals(k)
                    ? "📝 Assignment: " + m.get("BODY")
                    : "RESULT".equals(k) ? "📊 " + m.get("ATTACH_NAME") : str(m.get("BODY"));
  }

  // ---------- room list ----------
  @GetMapping("/rooms")
  List<Map<String, Object>> rooms(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    long me = uid(u);
    ensureDirect(u);
    markDelivered(me);
    touch(me);
    var out = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select r.* from rooms r join room_members m on m.room_id=r.id where m.user_id=? and m.has_left=false",
            me)) {
      long id = lng(r.get("ID"));
      boolean group = isGroup(r);
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("kind", r.get("KIND"));
      if (group) {
        m.put("title", r.get("TITLE"));
        m.put("questions", questions(r));
        m.put(
            "memberCount",
            db.queryForObject(
                "select count(*) from room_members where room_id=? and has_left=false",
                Integer.class,
                id));
      } else {
        long o = otherOf(r, me);
        var ou = userRow(o);
        m.put("title", nameOf(o));
        m.put("otherId", o);
        m.put(
            "otherRole",
            has(Map.of("roles", Arrays.asList(str(ou.get("ROLES")).split(","))), "STUDENT")
                ? "Student"
                : "Teacher");
        m.put("otherActive", "ACTIVE".equals(ou.get("STATUS")));
        m.put("otherLastSeen", lastSeen(o));
      }
      var last =
          db.queryForList(
              "select * from room_messages where room_id=? order by id desc limit 1", id);
      if (last.isEmpty()) {
        m.put("last", null);
      } else {
        var l = last.get(0);
        var lm = new LinkedHashMap<String, Object>();
        lm.put("id", l.get("ID"));
        lm.put("mine", lng(l.get("SENDER_ID")) == me);
        lm.put("sender", nameOf(lng(l.get("SENDER_ID"))));
        lm.put("text", preview(l));
        lm.put("kind", l.get("KIND"));
        lm.put("at", ms(l.get("SENT_AT")));
        if (lng(l.get("SENDER_ID")) == me) lm.put("status", status(lng(l.get("ID")), id, me));
        m.put("last", lm);
      }
      long lastRead = lng(member(id, me).get("LAST_READ_ID"));
      Integer unread =
          db.queryForObject(
              "select count(*) from room_messages where room_id=? and sender_id<>? and id>?",
              Integer.class,
              id,
              me,
              lastRead);
      m.put("unread", unread == null ? 0 : unread);
      m.put("canWrite", writable(r, u));
      m.put("createdAt", ms(r.get("CREATED_AT")));
      out.add(m);
    }
    out.sort(
        (x, y) -> {
          long
              ax =
                  x.get("last") == null
                      ? lng(x.get("createdAt"))
                      : (Long) ((Map<?, ?>) x.get("last")).get("at"),
              ay =
                  y.get("last") == null
                      ? lng(y.get("createdAt"))
                      : (Long) ((Map<?, ?>) y.get("last")).get("at");
          return Long.compare(ay, ax);
        });
    return out;
  }

  @GetMapping("/unread")
  Map<String, Object> unread(@RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    long me = uid(u);
    ensureDirect(u);
    markDelivered(me);
    touch(me);
    Integer n =
        db.queryForObject(
            "select count(*) from room_messages x join room_members m on m.room_id=x.room_id and m.user_id=? and m.has_left=false where x.sender_id<>? and x.id>m.last_read_id",
            Integer.class,
            me,
            me);
    return Map.of("count", n == null ? 0 : n);
  }

  /**
   * Feed for alerts: messages from other people newer than `after` (without `after` it only returns
   * the current high-water mark).
   */
  @GetMapping("/updates")
  Map<String, Object> updates(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "after", required = false) Long after) {
    var u = auth.require(a);
    long me = uid(u);
    ensureDirect(u);
    markDelivered(me);
    touch(me);
    long latest =
        db.queryForObject(
            "select coalesce(max(x.id),0) from room_messages x join room_members m on m.room_id=x.room_id and m.user_id=? and m.has_left=false",
            Long.class,
            me);
    var muted = prefs.disabled(me, "IN_APP");
    var items = new ArrayList<Map<String, Object>>();
    if (after != null)
      for (var x :
          db.queryForList(
              "select x.*,r.kind room_kind,r.title from room_messages x join room_members m on m.room_id=x.room_id and m.user_id=? and m.has_left=false join rooms r on r.id=x.room_id where x.id>? and x.sender_id<>? and x.deleted=false order by x.id limit 20",
              me,
              after,
              me)) {
        if (muted.contains(NotificationPrefs.typeOf(str(x.get("KIND"))))) continue;
        long sid = lng(x.get("SENDER_ID"));
        var m = new LinkedHashMap<String, Object>();
        m.put("id", x.get("ID"));
        m.put("roomId", x.get("ROOM_ID"));
        m.put("group", "GROUP".equals(x.get("ROOM_KIND")));
        m.put("title", "GROUP".equals(x.get("ROOM_KIND")) ? x.get("TITLE") : nameOf(sid));
        m.put("sender", nameOf(sid));
        m.put("senderId", sid);
        m.put("text", preview(x));
        items.add(m);
      }
    var out = new LinkedHashMap<String, Object>();
    out.put("latest", latest);
    out.put("items", items);
    return out;
  }

  // ---------- thread ----------
  @GetMapping("/rooms/{id}/messages")
  Map<String, Object> thread(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestParam(value = "read", defaultValue = "true") boolean read) {
    var u = auth.require(a);
    long me = uid(u);
    var r = room(id);
    long lastReadBefore = lng(member(id, me).get("LAST_READ_ID"));
    touch(me);
    var rows =
        db.queryForList(
            "select * from (select * from room_messages where room_id=? order by id desc limit 200) latest_messages order by id",
            id);
    var msgs = new ArrayList<Map<String, Object>>();
    var byId = new HashMap<Long, Map<String, Object>>();
    for (var x : rows) byId.put(lng(x.get("ID")), x);
    var react = new HashMap<Long, List<Map<String, Object>>>();
    if (!rows.isEmpty())
      for (var x :
          db.queryForList(
              "select message_id,user_id,emoji from msg_reactions where message_id>=? and message_id in (select id from room_messages where room_id=?) order by created_at",
              lng(rows.get(0).get("ID")),
              id)) react.computeIfAbsent(lng(x.get("MESSAGE_ID")), k -> new ArrayList<>()).add(x);
    for (var x : rows) {
      long mid = lng(x.get("ID")), sid = lng(x.get("SENDER_ID"));
      boolean del = Boolean.TRUE.equals(x.get("DELETED"));
      var m = new LinkedHashMap<String, Object>();
      m.put("id", mid);
      m.put("mine", sid == me);
      m.put("senderId", sid);
      m.put("senderName", nameOf(sid));
      m.put("kind", x.get("KIND"));
      m.put("body", del ? "" : x.get("BODY"));
      m.put("deleted", del);
      m.put("at", ms(x.get("SENT_AT")));
      if (x.get("REPLY_TO") != null) {
        var q = byId.get(lng(x.get("REPLY_TO")));
        if (q == null) {
          var qq =
              db.queryForList("select * from room_messages where id=?", lng(x.get("REPLY_TO")));
          q = qq.isEmpty() ? null : qq.get(0);
        }
        if (q != null)
          m.put(
              "replyTo",
              Map.of(
                  "id",
                  q.get("ID"),
                  "senderName",
                  nameOf(lng(q.get("SENDER_ID"))),
                  "text",
                  preview(q)));
      }
      if (x.get("ATTACH_KIND") != null && !del) {
        var at = new LinkedHashMap<String, Object>();
        at.put("kind", x.get("ATTACH_KIND"));
        at.put("name", x.get("ATTACH_NAME"));
        if ("FILE".equals(x.get("ATTACH_KIND"))) {
          at.put("size", x.get("ATTACH_SIZE"));
          at.put("type", x.get("ATTACH_TYPE"));
        } else if ("HW".equals(x.get("ATTACH_KIND"))) {
          at.put("hw", homework.card(Long.parseLong(str(x.get("ATTACH_REF"))), me));
        } else if ("RESULT".equals(x.get("ATTACH_KIND"))) {
          at.put("attemptId", Long.parseLong(str(x.get("ATTACH_REF"))));
        } else {
          long bid = Long.parseLong(str(x.get("ATTACH_REF")));
          at.put("bookId", bid);
          var bk = db.queryForList("select page_count from books where id=?", bid);
          at.put("pages", bk.isEmpty() ? null : bk.get(0).get("PAGE_COUNT"));
          at.put("available", !bk.isEmpty());
        }
        m.put("attach", at);
      }
      if (sid == me && !del) m.put("status", status(mid, id, me));
      var counts = new LinkedHashMap<String, int[]>();
      var mine = new HashSet<String>();
      if (!del)
        for (var rx : react.getOrDefault(mid, List.of())) {
          String e = str(rx.get("EMOJI"));
          counts.computeIfAbsent(e, k -> new int[1])[0]++;
          if (lng(rx.get("USER_ID")) == me) mine.add(e);
        }
      var rl = new ArrayList<Map<String, Object>>();
      counts.forEach((e, c) -> rl.add(Map.of("emoji", e, "count", c[0], "mine", mine.contains(e))));
      m.put("reactions", rl);
      msgs.add(m);
    }
    if (read) {
      long max = rows.isEmpty() ? 0 : lng(rows.get(rows.size() - 1).get("ID"));
      db.update(
          "update room_members set last_read_id=greatest(last_read_id,?),last_delivered_id=greatest(last_delivered_id,?) where room_id=? and user_id=?",
          max,
          max,
          id,
          me);
    }
    var names = new ArrayList<String>();
    long now = System.currentTimeMillis();
    var t = typing.get(id);
    if (t != null)
      t.forEach(
          (k, v) -> {
            if (k != me && now - v < 4500) names.add(nameOf(k).split(" ")[0]);
          });
    var out = new LinkedHashMap<String, Object>();
    out.put("messages", msgs);
    out.put("typing", names);
    out.put("canWrite", writable(r, u));
    out.put("lastRead", lastReadBefore);
    if (!isGroup(r)) out.put("otherLastSeen", lastSeen(otherOf(r, me)));
    return out;
  }

  @PostMapping("/rooms/{id}/typing")
  Map<String, Object> typing(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = auth.require(a);
    member(id, uid(u));
    typing
        .computeIfAbsent(id, k -> new ConcurrentHashMap<>())
        .put(uid(u), System.currentTimeMillis());
    return Map.of("ok", true);
  }

  @PostMapping("/rooms/{id}/messages")
  Map<String, Object> send(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    long me = uid(u);
    var r = room(id);
    member(id, me);
    if (!writable(r, u))
      throw bad("This chat is read-only because an account is inactive or no longer connected");
    String kindIn = str(in.get("kind"));
    if (questions(r) && !staff(u))
      throw forbid("This is a questions session: send a screenshot of your question.");
    if ("BOOK".equals(kindIn)) return sendBook(u, r, id, in);
    String kind = "STICKER".equals(kindIn) ? "STICKER" : "TEXT", body = str(in.get("body"));
    if (body.isEmpty()) throw bad("Write a message first");
    if (body.length() > 4000) throw bad("That message is too long");
    Long reply = null;
    if (in.get("replyTo") != null) {
      reply = ((Number) in.get("replyTo")).longValue();
      Integer ok =
          db.queryForObject(
              "select count(*) from room_messages where id=? and room_id=?",
              Integer.class,
              reply,
              id);
      if (ok == null || ok == 0) reply = null;
    }
    db.update(
        "insert into room_messages(room_id,sender_id,kind,body,reply_to) values(?,?,?,?,?)",
        id,
        me,
        kind,
        body,
        reply);
    long mid =
        db.queryForObject(
            "select max(id) from room_messages where room_id=? and sender_id=?",
            Long.class,
            id,
            me);
    db.update(
        "update room_members set last_read_id=greatest(last_read_id,?),last_delivered_id=greatest(last_delivered_id,?) where room_id=? and user_id=?",
        mid,
        mid,
        id,
        me);
    var t = typing.get(id);
    if (t != null) t.remove(me);
    return Map.of("id", mid);
  }

  private Long replyOk(Object o, long room) {
    if (o == null) return null;
    long q = ((Number) o).longValue();
    Integer ok =
        db.queryForObject(
            "select count(*) from room_messages where id=? and room_id=?", Integer.class, q, room);
    return ok != null && ok > 0 ? q : null;
  }

  private long afterInsert(long id, long me) {
    long mid =
        db.queryForObject(
            "select max(id) from room_messages where room_id=? and sender_id=?",
            Long.class,
            id,
            me);
    db.update(
        "update room_members set last_read_id=greatest(last_read_id,?),last_delivered_id=greatest(last_delivered_id,?) where room_id=? and user_id=?",
        mid,
        mid,
        id,
        me);
    var t = typing.get(id);
    if (t != null) t.remove(me);
    return mid;
  }

  /**
   * Sends a book from the library. Staff sending a book also share it with the students in the chat
   * they may share with, so they can open it.
   */
  private Map<String, Object> sendBook(
      Map<String, Object> u, Map<String, Object> room, long id, Map<String, Object> in) {
    long me = uid(u);
    long bookId;
    try {
      bookId = ((Number) in.get("bookId")).longValue();
    } catch (Exception e) {
      throw bad("Choose a book");
    }
    var bk = db.queryForList("select title from books where id=?", bookId);
    if (bk.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found");
    if (!books.bookVisible(u, bookId)) throw forbid("This book has not been shared with you");
    String title = str(bk.get(0).get("TITLE"));
    db.update(
        "insert into room_messages(room_id,sender_id,kind,body,reply_to,attach_kind,attach_ref,attach_name) values(?,?,'BOOK',?,?,'BOOK',?,?)",
        id,
        me,
        title,
        replyOk(in.get("replyTo"), id),
        String.valueOf(bookId),
        title);
    if (staff(u))
      for (var m :
          db.queryForList(
              "select u.id,u.roles from room_members m join users u on u.id=m.user_id where m.room_id=? and m.user_id<>? and m.has_left=false and u.status='ACTIVE'",
              id,
              me)) {
        long sid = lng(m.get("ID"));
        if (!"STUDENT".equals(str(m.get("ROLES")))) continue;
        Integer t =
            db.queryForObject(
                "select count(*) from teacher_students where teacher_id=? and student_id=?",
                Integer.class,
                me,
                sid);
        if (has(u, "ADMIN") || (t != null && t > 0))
          JdbcUpsert.write(
              db,
              "book_shares(book_id,user_id,shared_by)",
              "book_id,user_id",
              "?,?,?",
              bookId,
              sid,
              me);
      }
    return Map.of("id", afterInsert(id, me));
  }

  @PostMapping(value = "/rooms/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Map<String, Object> upload(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestParam("file") MultipartFile file,
      @RequestParam(value = "replyTo", required = false) Long replyTo)
      throws IOException {
    var u = auth.require(a);
    long me = uid(u);
    var r = room(id);
    member(id, me);
    if (!writable(r, u))
      throw bad("This chat is read-only because an account is inactive or no longer connected");
    if (file.isEmpty()) throw bad("That file is empty");
    if (file.getSize() > 25L * 1024 * 1024) throw bad("Files can be up to 25 MB");
    String name = str(file.getOriginalFilename()).replaceAll("[\\\\/:*?\"<>|]", "_");
    if (name.isEmpty()) name = "file";
    String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
    if (name.length() > 240 || name.codePoints().anyMatch(Character::isISOControl))
      throw bad("Invalid file name");
    String type = FilesApi.allowedUploadType(ext);
    if (type == null) throw bad("This type of file cannot be sent");
    if (questions(r) && !staff(u) && !QUESTION_IMAGES.contains(ext))
      throw bad("In a questions session you can send screenshots (PNG or JPG) only");
    Files.createDirectories(chatDir);
    String stored =
        UUID.randomUUID() + (ext.isEmpty() ? "" : "." + ext.replaceAll("[^a-z0-9]", ""));
    Files.write(chatDir.resolve(stored), file.getBytes());
    db.update(
        "insert into room_messages(room_id,sender_id,kind,body,reply_to,attach_kind,attach_ref,attach_name,attach_size,attach_type) values(?,?,'FILE',?,?,'FILE',?,?,?,?)",
        id,
        me,
        name,
        replyOk(replyTo, id),
        stored,
        name,
        file.getSize(),
        type);
    return Map.of("id", afterInsert(id, me));
  }

  @GetMapping("/files/{messageId}")
  ResponseEntity<byte[]> file(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long messageId,
      @RequestParam(value = "download", defaultValue = "false") boolean download)
      throws IOException {
    var u = auth.require(a);
    var rows =
        db.queryForList(
            "select * from room_messages where id=? and attach_kind='FILE' and deleted=false",
            messageId);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var m = rows.get(0);
    member(lng(m.get("ROOM_ID")), uid(u));
    Path p = chatDir.resolve(str(m.get("ATTACH_REF"))).normalize();
    if (!p.startsWith(chatDir.normalize()) || !Files.exists(p))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    String filename = str(m.get("ATTACH_NAME"));
    String ext =
        filename.contains(".")
            ? filename.substring(filename.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)
            : "";
    String type = FilesApi.allowedUploadType(ext);
    boolean inline = !download && FilesApi.safeInline(type, p);
    var disposition =
        (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
            .filename(filename, java.nio.charset.StandardCharsets.UTF_8)
            .build();
    return ResponseEntity.ok()
        .contentType(inline ? MediaType.parseMediaType(type) : MediaType.APPLICATION_OCTET_STREAM)
        .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
        .header("X-Content-Type-Options", "nosniff")
        .cacheControl(CacheControl.noStore())
        .body(Files.readAllBytes(p));
  }

  @DeleteMapping("/messages/{id}")
  Map<String, Object> delete(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = auth.require(a);
    var r = db.queryForList("select * from room_messages where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    long room = lng(r.get(0).get("ROOM_ID"));
    member(room, uid(u));
    if (lng(r.get(0).get("SENDER_ID")) != uid(u) && !(isGroup(room(room)) && canManage(u, room)))
      throw forbid("You can only delete your own messages");
    db.update("update room_messages set deleted=true where id=?", id);
    db.update("delete from msg_reactions where message_id=?", id);
    return Map.of("deleted", true);
  }

  @PutMapping("/messages/{id}/reaction")
  Map<String, Object> react(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    var r = db.queryForList("select room_id,deleted from room_messages where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    member(lng(r.get(0).get("ROOM_ID")), uid(u));
    if (Boolean.TRUE.equals(r.get(0).get("DELETED"))) throw bad("This message was deleted");
    String e = str(in.get("emoji"));
    if (!e.isEmpty() && !REACTIONS.contains(e)) throw bad("That reaction is not available");
    var cur =
        db.queryForList(
            "select emoji from msg_reactions where message_id=? and user_id=?", id, uid(u));
    db.update("delete from msg_reactions where message_id=? and user_id=?", id, uid(u));
    if (!e.isEmpty() && !(!cur.isEmpty() && e.equals(str(cur.get(0).get("EMOJI")))))
      db.update("insert into msg_reactions(message_id,user_id,emoji) values(?,?,?)", id, uid(u), e);
    return Map.of("ok", true);
  }

  // ---------- groups ----------
  /**
   * The chat that already covers exactly these people: the direct chat for one person, or a group
   * with exactly this member set.
   */
  private Map<String, Object> findExisting(Map<String, Object> u, Set<Long> others) {
    long me = uid(u);
    var out = new LinkedHashMap<String, Object>();
    if (others.size() == 1) {
      long o = others.iterator().next();
      ensureDirect(u);
      var r =
          db.queryForList(
              "select r.id from rooms r join room_members m on m.room_id=r.id and m.user_id=? and m.has_left=false where r.kind='DIRECT' and ((r.direct_a=? and r.direct_b=?) or (r.direct_a=? and r.direct_b=?))",
              me,
              me,
              o,
              o,
              me);
      if (!r.isEmpty()) {
        out.put("id", lng(r.get(0).get("ID")));
        out.put("kind", "DIRECT");
        out.put("title", nameOf(o));
        return out;
      }
      return null;
    }
    var all = new HashSet<>(others);
    all.add(me);
    String in = all.stream().map(String::valueOf).collect(java.util.stream.Collectors.joining(","));
    var r =
        db.queryForList(
            "select r.id,r.title from rooms r where r.kind='GROUP' and (select count(*) from room_members m where m.room_id=r.id and m.has_left=false)=? and not exists(select 1 from room_members m where m.room_id=r.id and m.has_left=false and m.user_id not in ("
                + in
                + ")) and exists(select 1 from room_members m where m.room_id=r.id and m.user_id=? and m.has_left=false) order by r.id limit 1",
            all.size(),
            me);
    if (r.isEmpty()) return null;
    out.put("id", lng(r.get(0).get("ID")));
    out.put("kind", "GROUP");
    out.put("title", r.get(0).get("TITLE"));
    return out;
  }

  private Set<Long> idsOf(Object o, long me) {
    var ids = new LinkedHashSet<Long>();
    if (o instanceof List<?> l) for (Object x : l) ids.add(((Number) x).longValue());
    ids.remove(me);
    return ids;
  }

  /**
   * Lets the "new chat" dialog ask before creating anything: does a chat with exactly these people
   * already exist?
   */
  @PostMapping("/lookup")
  Map<String, Object> lookup(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    var ids = idsOf(in.get("memberIds"), uid(u));
    if (ids.isEmpty()) return Map.of("found", false);
    var f = findExisting(u, ids);
    if (f == null) return Map.of("found", false);
    var out = new LinkedHashMap<String, Object>(f);
    out.put("found", true);
    return out;
  }

  @Transactional
  @PostMapping("/groups")
  Map<String, Object> createGroup(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    if (!staff(u)) throw forbid("Only teachers and admins can create groups");
    String title = str(in.get("title"));
    var ids = idsOf(in.get("memberIds"), uid(u));
    if (ids.isEmpty()) throw bad("Add at least one person");
    for (long m : ids) checkAddable(u, m);
    boolean questionsMode = "QUESTIONS".equals(str(in.get("mode")));
    var existing = questionsMode ? null : findExisting(u, ids);
    if (existing != null) {
      var o = new LinkedHashMap<String, Object>(existing);
      o.put("existing", true);
      return o;
    }
    if (title.length() < 2) throw bad("Give the group a name");
    if (title.length() > 80) throw bad("The group name is too long");
    db.update(
        "insert into rooms(kind,title,created_by,mode) values('GROUP',?,?,?)",
        title,
        uid(u),
        questionsMode ? "QUESTIONS" : "CHAT");
    long id =
        db.queryForObject(
            "select max(id) from rooms where created_by=? and kind='GROUP'", Long.class, uid(u));
    db.update("insert into room_members(room_id,user_id,role) values(?,?,'OWNER')", id, uid(u));
    for (long m : ids)
      db.update("insert into room_members(room_id,user_id,role) values(?,?,'MEMBER')", id, m);
    return Map.of("id", id);
  }

  /** Teachers may add only their own active students; admins may add any active person. */
  private void checkAddable(Map<String, Object> u, long target) {
    var t = userRow(target);
    if (t == null || !"ACTIVE".equals(t.get("STATUS"))) throw bad("You can only add active people");
    if (has(u, "ADMIN")) return;
    boolean isStudent = str(t.get("ROLES")).equals("STUDENT");
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            uid(u),
            target);
    if (!isStudent || n == null || n == 0) throw forbid("You can only add your own students");
  }

  @GetMapping("/rooms/{id}/info")
  Map<String, Object> info(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = auth.require(a);
    var r = room(id);
    member(id, uid(u));
    var members = new ArrayList<Map<String, Object>>();
    for (var m :
        db.queryForList(
            "select u.id,u.name,u.status,u.roles,m.role from room_members m join users u on u.id=m.user_id where m.room_id=? and m.has_left=false order by m.role desc,u.name",
            id)) {
      var x = new LinkedHashMap<String, Object>();
      x.put("id", m.get("ID"));
      x.put("name", m.get("NAME"));
      x.put("owner", "OWNER".equals(m.get("ROLE")));
      x.put("status", m.get("STATUS"));
      x.put(
          "role",
          str(m.get("ROLES")).contains("ADMIN")
              ? "Admin"
              : str(m.get("ROLES")).contains("TEACHER") ? "Teacher" : "Student");
      members.add(x);
    }
    var o = new LinkedHashMap<String, Object>();
    o.put("id", id);
    o.put("kind", r.get("KIND"));
    o.put("title", isGroup(r) ? r.get("TITLE") : nameOf(otherOf(r, uid(u))));
    o.put("members", members);
    o.put("canManage", isGroup(r) && canManage(u, id));
    o.put("questions", questions(r));
    o.put("createdBy", r.get("CREATED_BY") == null ? "" : nameOf(lng(r.get("CREATED_BY"))));
    return o;
  }

  @PutMapping("/rooms/{id}")
  Map<String, Object> rename(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    var r = room(id);
    if (!isGroup(r) || !canManage(u, id)) throw forbid("Only the group owner can rename it");
    String t = str(in.get("title"));
    if (t.length() < 2 || t.length() > 80) throw bad("Give the group a name");
    db.update("update rooms set title=? where id=?", t, id);
    return Map.of("ok", true);
  }

  @Transactional
  @PostMapping("/rooms/{id}/members")
  Map<String, Object> addMembers(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    var r = room(id);
    if (!isGroup(r) || !canManage(u, id)) throw forbid("Only the group owner can add people");
    for (Object o : (List<?>) in.getOrDefault("userIds", List.of())) {
      long m = ((Number) o).longValue();
      checkAddable(u, m);
      var ex = db.queryForList("select 1 from room_members where room_id=? and user_id=?", id, m);
      if (ex.isEmpty())
        db.update(
            "insert into room_members(room_id,user_id,role,last_read_id,last_delivered_id) values(?,?,'MEMBER',(select coalesce(max(id),0) from room_messages where room_id=?),(select coalesce(max(id),0) from room_messages where room_id=?))",
            id,
            m,
            id,
            id);
      else db.update("update room_members set has_left=false where room_id=? and user_id=?", id, m);
    }
    return Map.of("ok", true);
  }

  @DeleteMapping("/rooms/{id}/members/{userId}")
  Map<String, Object> removeMember(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @PathVariable long userId) {
    var u = auth.require(a);
    var r = room(id);
    if (!isGroup(r)) throw bad("Direct chats cannot be left");
    if (userId != uid(u) && !canManage(u, id))
      throw forbid("Only the group owner can remove people");
    db.update("update room_members set has_left=true where room_id=? and user_id=?", id, userId);
    return Map.of("ok", true);
  }

  /**
   * Turns the screenshots students sent in a questions session into one PDF, one question per page.
   * Staff only. With {@code post} the PDF is also sent into the chat so the students get it;
   * otherwise it is just returned for download.
   */
  @PostMapping("/rooms/{id}/questions-pdf")
  ResponseEntity<?> questionsPdf(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var u = auth.require(a);
    var r = room(id);
    member(id, uid(u));
    if (!staff(u)) throw forbid("Only teachers and admins can create the questions PDF");
    if (!questions(r)) throw bad("This chat is not a questions session");
    Set<Long> only = new HashSet<>();
    if (in.get("messageIds") instanceof List<?> l)
      for (Object o : l) if (o instanceof Number n) only.add(n.longValue());
    var shots = new ArrayList<QuestionsPdf.Shot>();
    for (var m :
        db.queryForList(
            "select * from room_messages where room_id=? and attach_kind='FILE' and deleted=false order by id",
            id)) {
      String type = str(m.get("ATTACH_TYPE"));
      if (!type.startsWith("image/")) continue;
      if (!only.isEmpty() && !only.contains(lng(m.get("ID")))) continue;
      Path p = chatDir.resolve(str(m.get("ATTACH_REF"))).normalize();
      if (!p.startsWith(chatDir.normalize()) || !Files.exists(p)) continue;
      String who = nameOf(lng(m.get("SENDER_ID")));
      shots.add(new QuestionsPdf.Shot(p, who));
    }
    if (shots.isEmpty()) throw bad("There are no screenshots to put in a PDF yet");
    String title = str(in.get("title"));
    if (title.isEmpty()) title = str(r.get("TITLE"));
    byte[] pdf = QuestionsPdf.build(title, shots);
    String day = java.time.LocalDate.now().toString();
    String fileName =
        ("Questions - " + title + " - " + day + ".pdf").replaceAll("[\\\\/:*?\"<>|]", "_");
    if (Boolean.TRUE.equals(in.get("post"))) {
      Files.createDirectories(chatDir);
      String stored = UUID.randomUUID() + ".pdf";
      Files.write(chatDir.resolve(stored), pdf);
      db.update(
          "insert into room_messages(room_id,sender_id,kind,body,attach_kind,attach_ref,attach_name,attach_size,attach_type) values(?,?,'FILE',?,'FILE',?,?,?,'application/pdf')",
          id,
          uid(u),
          fileName,
          stored,
          fileName,
          (long) pdf.length);
      return ResponseEntity.ok(Map.of("id", afterInsert(id, uid(u)), "pages", shots.size()));
    }
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_PDF)
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment()
                .filename(fileName, java.nio.charset.StandardCharsets.UTF_8)
                .build()
                .toString())
        .header("X-Pages", String.valueOf(shots.size()))
        .cacheControl(CacheControl.noStore())
        .body(pdf);
  }
}
