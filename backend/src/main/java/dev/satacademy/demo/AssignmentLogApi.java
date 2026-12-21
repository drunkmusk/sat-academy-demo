package dev.satacademy.demo;

import java.sql.Timestamp;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * The activity log of one assignment: for every book, recording, practice test or question bank in
 * it, what the student did since it was assigned, event by event. A teacher sees any of their
 * students; a student sees only their own log.
 */
@RestController
@RequestMapping("/api/hw")
class AssignmentLogApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  AssignmentLogApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  private static long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private static int num(Object o) {
    return o == null ? 0 : ((Number) o).intValue();
  }

  private static Long ms(Object ts) {
    return ts == null ? null : ((Timestamp) ts).getTime();
  }

  /** How much of a book the student really read, judged by active time per page. */
  static String bookEngagement(int activeSeconds, int pages) {
    if (activeSeconds < 30) return "OPENED_ONLY";
    return activeSeconds / (double) Math.max(1, pages) < 10 ? "SKIMMED" : "READ";
  }

  /** How much of a recording the student really watched. */
  static String recordingEngagement(int watchedSeconds, int total, boolean ended) {
    if (ended || (total > 0 && watchedSeconds >= total * 0.7)) return "WATCHED";
    if (watchedSeconds < 15 || (total > 0 && watchedSeconds < total * 0.1)) return "OPENED_ONLY";
    return "PARTLY";
  }

  @GetMapping("/{id}/log")
  Map<String, Object> log(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestParam(required = false) Long studentId) {
    var user = auth.require(authz);
    long me = lng(user.get("id"));
    var hw = db.queryForList("select * from hw where id=?", id);
    if (hw.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    long student;
    if (auth.isStudent(user)) student = me;
    else {
      boolean admin = ((List<?>) user.get("roles")).contains("ADMIN");
      if (!admin && lng(hw.get(0).get("CREATED_BY")) != me)
        throw new ResponseStatusException(HttpStatus.FORBIDDEN);
      if (studentId == null)
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a student");
      student = studentId;
    }
    var name =
        db.queryForList(
            "select u.name from hw_targets t join users u on u.id=t.user_id where t.hw_id=? and t.user_id=?",
            String.class,
            id,
            student);
    if (name.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Timestamp since = (Timestamp) hw.get(0).get("CREATED_AT");
    var out = new LinkedHashMap<String, Object>();
    out.put("student", Map.of("id", student, "name", name.get(0)));
    out.put("assignedAt", since.getTime());
    var items = new ArrayList<Map<String, Object>>();
    for (var i :
        db.queryForList("select kind,ref_id,title from hw_items where hw_id=? order by ord", id)) {
      String kind = Objects.toString(i.get("KIND"));
      long ref = lng(i.get("REF_ID"));
      var m = new LinkedHashMap<String, Object>();
      m.put("kind", kind);
      m.put("refId", ref);
      m.put("title", i.get("TITLE"));
      m.put(
          "entries",
          switch (kind) {
            case "BOOK", "REC" ->
                sessions(student, kind.equals("BOOK") ? "BOOK" : "RECORDING", ref, since);
            case "TEST" -> attempts(student, ref, since);
            default -> bank(student, ref, since);
          });
      items.add(m);
    }
    out.put("items", items);
    return out;
  }

  private List<Map<String, Object>> sessions(long student, String kind, long ref, Timestamp since) {
    var out = new ArrayList<Map<String, Object>>();
    boolean book = kind.equals("BOOK");
    for (var s :
        db.queryForList(
            "select * from usage_sessions where user_id=? and kind=? and ref_id=? and started_at>=? order by started_at",
            student,
            kind,
            ref,
            since)) {
      String key = Objects.toString(s.get("SESSION_KEY"));
      int active = num(s.get("ACTIVE_SECONDS")),
          pages = num(s.get("PAGES_VIEWED")),
          total = num(s.get("TOTAL"));
      var ev =
          db.queryForList(
              "select type,page,position,seconds from activity_events where user_id=? and session_key=? order by seq",
              student,
              key);
      var m = new LinkedHashMap<String, Object>();
      m.put("event", "Opened");
      m.put("start", ms(s.get("STARTED_AT")));
      m.put("end", ms(s.get("LAST_SEEN_AT")));
      m.put("openSeconds", num(s.get("OPEN_SECONDS")));
      m.put("activeSeconds", active);
      if (book) {
        m.put("pagesRead", pages);
        m.put("furthestPage", s.get("MAX_PAGE"));
        m.put("totalPages", total > 0 ? total : null);
        m.put("avgSecondsPerPage", pages > 0 ? Math.round(active / (double) pages) : null);
        m.put("engagement", bookEngagement(active, pages));
        var per = new TreeMap<Integer, Integer>();
        for (var e : ev)
          if ("PAGE".equals(e.get("TYPE")) && e.get("PAGE") != null)
            per.merge(num(e.get("PAGE")), num(e.get("SECONDS")), Integer::sum);
        var pg = new ArrayList<Map<String, Object>>();
        per.forEach((p, sec) -> pg.add(Map.of("page", p, "seconds", sec)));
        m.put("pageSeconds", pg);
      } else {
        int plays = 0, seeks = 0, furthest = 0;
        boolean ended = false;
        for (var e : ev) {
          String t = Objects.toString(e.get("TYPE"));
          if (t.equals("PLAY")) plays++;
          if (t.equals("SEEK")) seeks++;
          if (t.equals("END")) ended = true;
          if (e.get("POSITION") != null && !t.equals("SEEK"))
            furthest = Math.max(furthest, num(e.get("POSITION")));
        }
        m.put("watchedSeconds", active);
        m.put("durationSeconds", total > 0 ? total : null);
        m.put("furthestSecond", furthest);
        m.put("plays", plays);
        m.put("skips", seeks);
        m.put("finished", ended);
        m.put("engagement", recordingEngagement(active, total, ended));
      }
      out.add(m);
    }
    return out;
  }

  private List<Map<String, Object>> attempts(long student, long test, Timestamp since) {
    var out = new ArrayList<Map<String, Object>>();
    for (var a :
        db.queryForList(
            "select a.id,a.mode,a.status,a.started_at,a.finished_at,s.correct,s.total,s.pct,s.seconds from pt_attempts a left join pt_summary s on s.attempt_id=a.id where a.user_id=? and a.test_id=? and a.started_at>=? order by a.started_at",
            student,
            test,
            since)) {
      boolean done = "COMPLETED".equals(a.get("STATUS"));
      var m = new LinkedHashMap<String, Object>();
      m.put("event", done ? "Finished test" : "Started test");
      m.put("attemptId", a.get("ID"));
      m.put("mode", a.get("MODE"));
      m.put("start", ms(a.get("STARTED_AT")));
      m.put("end", ms(a.get("FINISHED_AT")));
      m.put("finished", done);
      if (done) {
        m.put("correct", a.get("CORRECT"));
        m.put("totalQuestions", a.get("TOTAL"));
        m.put("pct", a.get("PCT"));
        m.put("seconds", a.get("SECONDS"));
      }
      out.add(m);
    }
    return out;
  }

  /**
   * A bank has no start or end: one entry per day with how many questions were answered and how
   * many were right.
   */
  private List<Map<String, Object>> bank(long student, long bank, Timestamp since) {
    var days = new TreeMap<String, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select a.question_id,a.correct,a.created_at from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=? and a.created_at>=? order by a.created_at",
            student,
            bank,
            since)) {
      Timestamp t = (Timestamp) r.get("CREATED_AT");
      String day = t.toLocalDateTime().toLocalDate().toString();
      var m =
          days.computeIfAbsent(
              day,
              d -> {
                var x = new LinkedHashMap<String, Object>();
                x.put("event", "Practiced");
                x.put("start", t.getTime());
                x.put("attempts", 0);
                x.put("correct", 0);
                x.put("questions", new HashSet<Long>());
                return x;
              });
      m.put("end", t.getTime());
      m.put("attempts", (int) m.get("attempts") + 1);
      if (Boolean.TRUE.equals(r.get("CORRECT"))) m.put("correct", (int) m.get("correct") + 1);
      @SuppressWarnings("unchecked")
      var set = (Set<Long>) m.get("questions");
      set.add(lng(r.get("QUESTION_ID")));
    }
    var out = new ArrayList<Map<String, Object>>();
    for (var m : days.values()) {
      @SuppressWarnings("unchecked")
      var set = (Set<Long>) m.remove("questions");
      m.put("questionsAnswered", set.size());
      out.add(m);
    }
    return out;
  }
}
