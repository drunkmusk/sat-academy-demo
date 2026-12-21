package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Assignments: a teacher combines books and practice tests into homework for students or groups.
 * Each student gets a card in their chat with the teacher; the student marks it done and the
 * teacher is told in the same chat. Finished practice tests also send the teacher a result card
 * with the main numbers.
 */
@RestController
@RequestMapping("/api/hw")
public class HomeworkApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final AccountsApi accounts;
  private final ObjectMapper json;

  public HomeworkApi(JdbcTemplate db, AuthService auth, AccountsApi accounts, ObjectMapper json) {
    this.db = db;
    this.auth = auth;
    this.accounts = accounts;
    this.json = json;
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private boolean has(Map<String, Object> u, String r) {
    return ((List<?>) u.get("roles")).contains(r);
  }

  private boolean admin(Map<String, Object> u) {
    return has(u, "ADMIN");
  }

  private boolean staff(Map<String, Object> u) {
    return admin(u) || has(u, "TEACHER");
  }

  private String str(Object o) {
    return o == null ? "" : o.toString().trim();
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private ResponseStatusException forbid(String m) {
    return new ResponseStatusException(HttpStatus.FORBIDDEN, m);
  }

  private Map<String, Object> me(String a) {
    accounts.ensureSeed();
    return auth.require(a);
  }

  private Map<String, Object> staffOnly(String a) {
    var u = me(a);
    if (!staff(u)) throw forbid("Only teachers and admins can do this");
    return u;
  }

  private boolean teaches(long t, long s) {
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            t,
            s);
    return n != null && n > 0;
  }

  private String nameOf(long id) {
    var r = db.queryForList("select name from users where id=?", id);
    return r.isEmpty() ? "Unknown" : str(r.get(0).get("NAME"));
  }

  // ---------- chat helpers (messages are rows of room_messages, so the chat shows them like any
  // other message) ----------
  private long roomWith(long a, long b) {
    synchronized (ChatApi.ROOM_LOCK) {
      return roomWithLocked(a, b);
    }
  }

  private long roomWithLocked(long a, long b) {
    var r =
        db.queryForList(
            "select id from rooms where kind='DIRECT' and ((direct_a=? and direct_b=?) or (direct_a=? and direct_b=?))",
            a,
            b,
            b,
            a);
    if (!r.isEmpty()) return lng(r.get(0).get("ID"));
    db.update("insert into rooms(kind,direct_a,direct_b) values('DIRECT',?,?)", a, b);
    long id =
        db.queryForObject("select id from rooms where direct_a=? and direct_b=?", Long.class, a, b);
    db.update("insert into room_members(room_id,user_id,role) values(?,?,'MEMBER')", id, a);
    db.update("insert into room_members(room_id,user_id,role) values(?,?,'MEMBER')", id, b);
    return id;
  }

  private void post(
      long room,
      long sender,
      String kind,
      String body,
      String attachKind,
      String ref,
      String name) {
    db.update(
        "insert into room_messages(room_id,sender_id,kind,body,attach_kind,attach_ref,attach_name) values(?,?,?,?,?,?,?)",
        room,
        sender,
        kind,
        body,
        attachKind,
        ref,
        name);
    long mid =
        db.queryForObject(
            "select max(id) from room_messages where room_id=? and sender_id=?",
            Long.class,
            room,
            sender);
    db.update(
        "update room_members set last_read_id=greatest(last_read_id,?),last_delivered_id=greatest(last_delivered_id,?) where room_id=? and user_id=?",
        mid,
        mid,
        room,
        sender);
  }

  // ---------- shapes ----------
  private List<Map<String, Object>> items(long hw) {
    var out = new ArrayList<Map<String, Object>>();
    for (var i :
        db.queryForList("select kind,ref_id,title from hw_items where hw_id=? order by ord", hw)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("kind", i.get("KIND"));
      m.put("refId", i.get("REF_ID"));
      m.put("title", i.get("TITLE"));
      if ("BOOK".equals(i.get("KIND"))) {
        var b = db.queryForList("select page_count from books where id=?", lng(i.get("REF_ID")));
        m.put("pages", b.isEmpty() ? null : b.get(0).get("PAGE_COUNT"));
        m.put("available", !b.isEmpty());
      } else if ("BANK".equals(i.get("KIND"))) {
        Integer n =
            db.queryForObject(
                "select count(*) from qb_banks where id=?", Integer.class, lng(i.get("REF_ID")));
        m.put("available", n != null && n > 0);
      } else if ("REC".equals(i.get("KIND"))) {
        Integer n =
            db.queryForObject(
                "select count(*) from recordings where id=?", Integer.class, lng(i.get("REF_ID")));
        m.put("available", n != null && n > 0);
      } else {
        Integer n =
            db.queryForObject(
                "select count(*) from pt_tests where id=?", Integer.class, lng(i.get("REF_ID")));
        m.put("available", n != null && n > 0);
      }
      out.add(m);
    }
    return out;
  }

  /** Where one student stands on every item: a finished test (with its score) or an opened book. */
  private List<Map<String, Object>> progress(long hw, long student, Timestamp since) {
    var out = new ArrayList<Map<String, Object>>();
    for (var i :
        db.queryForList("select kind,ref_id,title from hw_items where hw_id=? order by ord", hw)) {
      var m = new LinkedHashMap<String, Object>();
      long ref = lng(i.get("REF_ID"));
      m.put("kind", i.get("KIND"));
      m.put("refId", ref);
      m.put("title", i.get("TITLE"));
      if ("TEST".equals(i.get("KIND"))) {
        var at =
            db.queryForList(
                "select a.id,a.finished_at from pt_attempts a where a.user_id=? and a.test_id=? and a.status='COMPLETED' and a.finished_at>=? order by a.id desc limit 1",
                student,
                ref,
                since);
        boolean done = !at.isEmpty();
        m.put("done", done);
        if (done) {
          long att = lng(at.get(0).get("ID"));
          m.put("attemptId", att);
          m.put("at", ms(at.get(0).get("FINISHED_AT")));
          var s =
              db.queryForList(
                  "select correct,total,pct,seconds from pt_summary where attempt_id=?", att);
          if (!s.isEmpty()) {
            m.put("correct", s.get(0).get("CORRECT"));
            m.put("totalQ", s.get(0).get("TOTAL"));
            m.put("pct", s.get(0).get("PCT"));
            m.put("seconds", s.get(0).get("SECONDS"));
          }
        } else {
          var ip =
              db.queryForList(
                  "select id from pt_attempts where user_id=? and test_id=? and status='IN_PROGRESS' and started_at>=? limit 1",
                  student,
                  ref,
                  since);
          m.put("inProgress", !ip.isEmpty());
        }
      } else if ("BANK".equals(i.get("KIND"))) {
        // A question bank has no "finish": show how many of its questions the student answered
        // since it was assigned.
        Integer n =
            db.queryForObject(
                "select count(distinct a.question_id) from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=? and a.created_at>=?",
                Integer.class,
                student,
                ref,
                since);
        m.put("answered", n == null ? 0 : n);
        m.put("done", false);
      } else if ("REC".equals(i.get("KIND"))) {
        // A recording counts as opened as soon as the student starts it; "watched" tells how much
        // they really saw.
        var u =
            db.queryForList(
                "select count(*) opens, coalesce(sum(active_seconds),0) active, max(total) total from usage_sessions where user_id=? and kind='RECORDING' and ref_id=? and started_at>=?",
                student,
                ref,
                since);
        int opens = ((Number) u.get(0).get("OPENS")).intValue();
        m.put("done", opens > 0);
        m.put("opens", opens);
        m.put("activeSeconds", u.get(0).get("ACTIVE"));
        m.put("totalSeconds", u.get(0).get("TOTAL"));
      } else {
        var bp =
            db.queryForList(
                "select last_page,updated_at from book_progress where user_id=? and book_id=? and updated_at>=?",
                student,
                ref,
                since);
        m.put("done", !bp.isEmpty());
        if (!bp.isEmpty()) m.put("lastPage", bp.get(0).get("LAST_PAGE"));
        var pc = db.queryForList("select page_count from books where id=?", ref);
        m.put("pages", pc.isEmpty() ? null : pc.get(0).get("PAGE_COUNT"));
        var u =
            db.queryForList(
                "select count(*) opens, coalesce(sum(active_seconds),0) active, coalesce(sum(pages_viewed),0) pv from usage_sessions where user_id=? and kind='BOOK' and ref_id=? and started_at>=?",
                student,
                ref,
                since);
        int opens = ((Number) u.get(0).get("OPENS")).intValue();
        m.put("opens", opens);
        m.put("activeSeconds", u.get(0).get("ACTIVE"));
        if (opens > 0) m.put("done", true);
        if (opens > 0)
          m.put(
              "engagement",
              AssignmentLogApi.bookEngagement(
                  ((Number) u.get(0).get("ACTIVE")).intValue(),
                  ((Number) u.get(0).get("PV")).intValue()));
      }
      out.add(m);
    }
    return out;
  }

  /**
   * The small card shown inside a chat bubble. Also tells the viewer whether they are a student who
   * still has to finish it.
   */
  Map<String, Object> card(long id, long viewer) {
    var h = db.queryForList("select * from hw where id=?", id);
    var m = new LinkedHashMap<String, Object>();
    m.put("id", id);
    if (h.isEmpty()) {
      m.put("removed", true);
      return m;
    }
    var x = h.get(0);
    m.put("title", x.get("TITLE"));
    m.put("instructions", str(x.get("INSTRUCTIONS")));
    m.put("due", x.get("DUE_ON") == null ? null : x.get("DUE_ON").toString());
    m.put("teacher", nameOf(lng(x.get("CREATED_BY"))));
    var t =
        db.queryForList(
            "select done,done_at from hw_targets where hw_id=? and user_id=?", id, viewer);
    if (!t.isEmpty()) {
      m.put("mine", true);
      m.put("done", Boolean.TRUE.equals(t.get(0).get("DONE")));
      m.put("items", progress(id, viewer, (Timestamp) x.get("CREATED_AT")));
    } else {
      m.put("mine", false);
      m.put("items", items(id));
    }
    return m;
  }

  // ---------- list / detail ----------
  @GetMapping
  List<Map<String, Object>> list(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = me(a);
    long me = uid(u);
    var out = new ArrayList<Map<String, Object>>();
    if (has(u, "STUDENT")) {
      for (var h :
          db.queryForList(
              "select h.*,t.done,t.done_at from hw h join hw_targets t on t.hw_id=h.id where t.user_id=? order by t.done,case when h.due_on is null then 1 else 0 end,h.due_on,h.id desc",
              me)) {
        long id = lng(h.get("ID"));
        var m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("title", h.get("TITLE"));
        m.put("instructions", str(h.get("INSTRUCTIONS")));
        m.put("due", h.get("DUE_ON") == null ? null : h.get("DUE_ON").toString());
        m.put("teacher", nameOf(lng(h.get("CREATED_BY"))));
        m.put("done", Boolean.TRUE.equals(h.get("DONE")));
        m.put("doneAt", ms(h.get("DONE_AT")));
        m.put("createdAt", ms(h.get("CREATED_AT")));
        m.put("items", progress(id, me, (Timestamp) h.get("CREATED_AT")));
        out.add(m);
      }
      return out;
    }
    for (var h :
        admin(u)
            ? db.queryForList("select * from hw order by id desc")
            : db.queryForList("select * from hw where created_by=? order by id desc", me)) {
      long id = lng(h.get("ID"));
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("title", h.get("TITLE"));
      m.put("instructions", str(h.get("INSTRUCTIONS")));
      m.put("due", h.get("DUE_ON") == null ? null : h.get("DUE_ON").toString());
      m.put("audience", str(h.get("AUDIENCE")));
      m.put("createdBy", nameOf(lng(h.get("CREATED_BY"))));
      m.put("createdAt", ms(h.get("CREATED_AT")));
      m.put("items", items(id));
      Integer
          total =
              db.queryForObject("select count(*) from hw_targets where hw_id=?", Integer.class, id),
          done =
              db.queryForObject(
                  "select count(*) from hw_targets where hw_id=? and done=true", Integer.class, id);
      m.put("total", total);
      m.put("done", done);
      out.add(m);
    }
    return out;
  }

  @GetMapping("/{id}")
  Map<String, Object> detail(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staffOnly(a);
    var h = owned(u, id);
    var m = new LinkedHashMap<String, Object>();
    m.put("id", id);
    m.put("title", h.get("TITLE"));
    m.put("instructions", str(h.get("INSTRUCTIONS")));
    m.put("due", h.get("DUE_ON") == null ? null : h.get("DUE_ON").toString());
    m.put("audience", str(h.get("AUDIENCE")));
    m.put("createdAt", ms(h.get("CREATED_AT")));
    m.put("items", items(id));
    var students = new ArrayList<Map<String, Object>>();
    for (var t :
        db.queryForList(
            "select t.user_id,t.done,t.done_at,u.name,u.status from hw_targets t join users u on u.id=t.user_id where t.hw_id=? order by u.name",
            id)) {
      long sid = lng(t.get("USER_ID"));
      var s = new LinkedHashMap<String, Object>();
      s.put("id", sid);
      s.put("name", t.get("NAME"));
      s.put("active", "ACTIVE".equals(t.get("STATUS")));
      s.put("done", Boolean.TRUE.equals(t.get("DONE")));
      s.put("doneAt", ms(t.get("DONE_AT")));
      s.put("items", progress(id, sid, (Timestamp) h.get("CREATED_AT")));
      students.add(s);
    }
    m.put("students", students);
    return m;
  }

  private Map<String, Object> owned(Map<String, Object> u, long id) {
    var r = db.queryForList("select * from hw where id=?", id);
    if (r.isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Assignment not found");
    if (!admin(u) && lng(r.get(0).get("CREATED_BY")) != uid(u))
      throw forbid("This is another teacher's assignment");
    return r.get(0);
  }

  // ---------- create ----------
  @Transactional
  @PostMapping
  Map<String, Object> create(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    long me = uid(u);
    String title = str(in.get("title")), instr = str(in.get("instructions"));
    if (title.length() > 200) throw bad("The title is too long");
    if (instr.length() > 2000) throw bad("The instructions are too long");
    LocalDate due = null;
    if (!str(in.get("due")).isEmpty()) {
      try {
        due = LocalDate.parse(str(in.get("due")));
      } catch (Exception e) {
        throw bad("The due date looks wrong");
      }
      if (due.isBefore(LocalDate.now())) throw bad("The due date cannot be in the past");
    }
    var its = new ArrayList<Map<String, Object>>();
    if (in.get("items") instanceof List<?> l)
      for (Object o : l) {
        if (!(o instanceof Map<?, ?> mm)) continue;
        String k = str(mm.get("kind")).toUpperCase();
        long ref;
        try {
          ref = ((Number) mm.get("refId")).longValue();
        } catch (Exception e) {
          continue;
        }
        String t;
        if ("BOOK".equals(k)) {
          var b = db.queryForList("select title from books where id=?", ref);
          if (b.isEmpty()) throw bad("A chosen book no longer exists");
          t = str(b.get(0).get("TITLE"));
        } else if ("REC".equals(k)) {
          var b = db.queryForList("select title from recordings where id=?", ref);
          if (b.isEmpty()) throw bad("A chosen recording no longer exists");
          t = str(b.get(0).get("TITLE"));
        } else if ("TEST".equals(k)) {
          var b = db.queryForList("select name from pt_tests where id=?", ref);
          if (b.isEmpty()) throw bad("A chosen practice test no longer exists");
          t = str(b.get(0).get("NAME"));
        } else if ("BANK".equals(k)) {
          var b =
              db.queryForList(
                  "select name from qb_banks where id=? and coalesce(hidden,false)=false", ref);
          if (b.isEmpty()) throw bad("A chosen question bank no longer exists");
          t = str(b.get(0).get("NAME"));
        } else continue;
        var dup = false;
        for (var x : its) if (x.get("kind").equals(k) && lng(x.get("refId")) == ref) dup = true;
        if (!dup) its.add(Map.of("kind", k, "refId", ref, "title", t));
      }
    if (its.isEmpty() && instr.isEmpty())
      throw bad(
          "Add at least one book, recording, practice test or question bank, or write instructions");
    // a title is optional: when it is left empty it is made from the materials (or the date), and
    // the teacher can always rename the text they typed
    if (title.length() < 2) {
      if (its.isEmpty()) title = "Homework · " + LocalDate.now();
      else {
        var names = new ArrayList<String>();
        for (var x : its) names.add(str(x.get("title")));
        title =
            names.size() == 1 ? names.get(0) : names.get(0) + " + " + (names.size() - 1) + " more";
        if (title.length() > 200) title = title.substring(0, 200);
      }
    }
    // who gets it: chosen students plus the members of chosen groups
    var students = new LinkedHashSet<Long>();
    var names = new ArrayList<String>();
    int loose = 0;
    if (in.get("studentIds") instanceof List<?> l)
      for (Object o : l) {
        long sid = ((Number) o).longValue();
        checkStudent(u, sid, true);
        if (students.add(sid)) loose++;
      }
    if (in.get("groupIds") instanceof List<?> l)
      for (Object o : l) {
        long gid = ((Number) o).longValue();
        var g = db.queryForList("select name,owner_id from grp where id=?", gid);
        if (g.isEmpty()) continue;
        if (!admin(u) && lng(g.get(0).get("OWNER_ID")) != me)
          throw forbid("You can only assign to your own groups");
        names.add(str(g.get(0).get("NAME")));
        for (var m : db.queryForList("select user_id from grp_members where group_id=?", gid)) {
          long sid = lng(m.get("USER_ID"));
          if (checkStudent(u, sid, false)) students.add(sid);
        }
      }
    if (students.isEmpty()) throw bad("Choose at least one student or group");
    var first = new ArrayList<String>();
    int c = 0;
    for (long sid : students) {
      if (c++ < 3) first.add(nameOf(sid).split(" ")[0]);
    }
    String aud =
        names.isEmpty()
            ? String.join(", ", first) + (students.size() > 3 ? " +" + (students.size() - 3) : "")
            : String.join(", ", names)
                + (loose > 0 ? " + " + loose + " student" + (loose == 1 ? "" : "s") : "");
    db.update(
        "insert into hw(title,instructions,due_on,created_by,audience) values(?,?,?,?,?)",
        title,
        instr,
        due == null ? null : Date.valueOf(due),
        me,
        aud.length() > 400 ? aud.substring(0, 400) : aud);
    long id = db.queryForObject("select max(id) from hw where created_by=?", Long.class, me);
    int ord = 0;
    for (var it : its)
      db.update(
          "insert into hw_items(hw_id,ord,kind,ref_id,title) values(?,?,?,?,?)",
          id,
          ord++,
          it.get("kind"),
          it.get("refId"),
          it.get("title"));
    for (long sid : students) {
      db.update("insert into hw_targets(hw_id,user_id) values(?,?)", id, sid);
      for (var it : its) {
        if ("BOOK".equals(it.get("kind")))
          JdbcUpsert.write(
              db,
              "book_shares(book_id,user_id,shared_by)",
              "book_id,user_id",
              "?,?,?",
              it.get("refId"),
              sid,
              me);
        if ("REC".equals(it.get("kind")))
          JdbcUpsert.write(
              db,
              "recording_shares(recording_id,user_id,shared_by)",
              "recording_id,user_id",
              "?,?,?",
              it.get("refId"),
              sid,
              me);
        if ("BANK".equals(it.get("kind")) || "TEST".equals(it.get("kind"))) {
          // Assigning a question bank or practice test also opens it for the student (no separate
          // access request needed). Any earlier pending or declined request becomes approved.
          String kind = (String) it.get("kind");
          int n =
              db.update(
                  "update access_grants set status='APPROVED',decided_by=?,decided_at=current_timestamp where user_id=? and kind=? and ref_id=?",
                  me,
                  sid,
                  kind,
                  it.get("refId"));
          if (n == 0)
            db.update(
                "insert into access_grants(user_id,kind,ref_id,status,decided_by,decided_at) values(?,?,?,'APPROVED',?,current_timestamp)",
                sid,
                kind,
                it.get("refId"),
                me);
        }
      }
      post(roomWith(me, sid), me, "HW", title, "HW", String.valueOf(id), title);
    }
    return Map.of("id", id, "students", students.size());
  }

  /**
   * A teacher can only assign to their own active students; an admin to any active student.
   * Explicit picks that fail are errors, group members are skipped quietly.
   */
  private boolean checkStudent(Map<String, Object> u, long sid, boolean strict) {
    var r = db.queryForList("select roles,status,name from users where id=?", sid);
    boolean ok =
        !r.isEmpty()
            && "STUDENT".equals(r.get(0).get("ROLES"))
            && "ACTIVE".equals(r.get(0).get("STATUS"))
            && (admin(u) || teaches(uid(u), sid));
    if (!ok && strict) throw forbid("You can only assign to your own active students");
    return ok;
  }

  // ---------- student marks done, teacher reminds, delete ----------
  @Transactional
  @PostMapping("/{id}/done")
  Map<String, Object> done(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = me(a);
    long me = uid(u);
    var t = db.queryForList("select done from hw_targets where hw_id=? and user_id=?", id, me);
    if (t.isEmpty()) throw forbid("This assignment is not yours");
    boolean want = !Boolean.FALSE.equals(in.get("done"));
    boolean was = Boolean.TRUE.equals(t.get(0).get("DONE"));
    var h = db.queryForList("select title,created_by from hw where id=?", id).get(0);
    db.update(
        "update hw_targets set done=?,done_at=? where hw_id=? and user_id=?",
        want,
        want ? new Timestamp(System.currentTimeMillis()) : null,
        id,
        me);
    if (want && !was)
      post(
          roomWith(lng(h.get("CREATED_BY")), me),
          me,
          "DONE",
          "✅ Done: “" + h.get("TITLE") + "”",
          null,
          null,
          null);
    return Map.of("done", want);
  }

  @PostMapping("/{id}/remind")
  Map<String, Object> remind(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staffOnly(a);
    var h = owned(u, id);
    int n = 0;
    String due = h.get("DUE_ON") == null ? "" : " It is due on " + h.get("DUE_ON") + ".";
    for (var t :
        db.queryForList(
            "select t.user_id from hw_targets t join users x on x.id=t.user_id where t.hw_id=? and t.done=false and x.status='ACTIVE'",
            id)) {
      post(
          roomWith(uid(u), lng(t.get("USER_ID"))),
          uid(u),
          "TEXT",
          "Reminder: please finish “" + h.get("TITLE") + "”." + due,
          null,
          null,
          null);
      n++;
    }
    return Map.of("reminded", n);
  }

  @Transactional
  @DeleteMapping("/{id}")
  Map<String, Object> delete(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staffOnly(a);
    owned(u, id);
    db.update("delete from hw_targets where hw_id=?", id);
    db.update("delete from hw_items where hw_id=?", id);
    db.update("delete from hw where id=?", id);
    return Map.of("deleted", true);
  }

  // ---------- practice test finished: tell the teacher(s) ----------
  /**
   * Called when a practice test attempt is completed. `modules` is the per-module score list with
   * question detail.
   */
  void onTestCompleted(
      long attemptId,
      long studentId,
      String testName,
      List<Map<String, Object>> modules,
      long startedMs,
      long finishedMs) {
    try {
      int correct = 0, total = 0, answered = 0;
      var secs = new LinkedHashMap<String, int[]>();
      var skills = new LinkedHashMap<String, int[]>();
      var mods = new ArrayList<Map<String, Object>>();
      for (var m : modules) {
        int c = ((Number) m.get("correct")).intValue(), t = ((Number) m.get("total")).intValue();
        correct += c;
        total += t;
        answered += ((Number) m.get("answered")).intValue();
        var sc = secs.computeIfAbsent(str(m.get("sectionName")), k -> new int[2]);
        sc[0] += c;
        sc[1] += t;
        var mm = new LinkedHashMap<String, Object>();
        mm.put("name", m.get("name"));
        mm.put("correct", c);
        mm.put("total", t);
        mm.put("seconds", m.get("seconds"));
        mods.add(mm);
        if (m.get("questions") instanceof List<?> qs)
          for (Object o : qs) {
            var q = (Map<?, ?>) o;
            String sk = str(q.get("skill"));
            if (sk.isEmpty()) continue;
            var s = skills.computeIfAbsent(sk, k -> new int[2]);
            s[1]++;
            if (!Boolean.TRUE.equals(q.get("correct"))) s[0]++;
          }
      }
      int pct = total == 0 ? 0 : Math.round(100f * correct / total);
      long seconds = Math.max(0, (finishedMs - startedMs) / 1000);
      var weak = new ArrayList<Map<String, Object>>();
      skills.entrySet().stream()
          .filter(e -> e.getValue()[0] > 0)
          .sorted(
              (x, y) ->
                  y.getValue()[0] != x.getValue()[0]
                      ? Integer.compare(y.getValue()[0], x.getValue()[0])
                      : Integer.compare(y.getValue()[1], x.getValue()[1]))
          .limit(3)
          .forEach(
              e ->
                  weak.add(
                      Map.of(
                          "skill",
                          e.getKey(),
                          "wrong",
                          e.getValue()[0],
                          "total",
                          e.getValue()[1])));
      var sections = new ArrayList<Map<String, Object>>();
      secs.forEach((k, v) -> sections.add(Map.of("name", k, "correct", v[0], "total", v[1])));
      var hwTitles = new ArrayList<String>();
      for (var h :
          db.queryForList(
              "select h.title from hw h join hw_targets t on t.hw_id=h.id join hw_items i on i.hw_id=h.id and i.kind='TEST' where t.user_id=? and t.done=false and i.title=? order by h.id desc",
              studentId,
              testName)) hwTitles.add(str(h.get("TITLE")));
      String student = nameOf(studentId);
      var body = new LinkedHashMap<String, Object>();
      body.put("student", student);
      body.put("test", testName);
      body.put("correct", correct);
      body.put("total", total);
      body.put("pct", pct);
      body.put("unanswered", total - answered);
      body.put("seconds", seconds);
      body.put("sections", sections);
      body.put("modules", mods);
      body.put("weak", weak);
      body.put("assignments", hwTitles);
      body.put("attemptId", attemptId);
      JdbcUpsert.write(
          db,
          "pt_summary(attempt_id,correct,total,pct,seconds)",
          "attempt_id",
          "?,?,?,?,?",
          attemptId,
          correct,
          total,
          pct,
          seconds);
      String text = student + " finished " + testName + ": " + pct + "%";
      String payload = json.writeValueAsString(body);
      for (var t :
          db.queryForList("select teacher_id from teacher_students where student_id=?", studentId))
        post(
            roomWith(lng(t.get("TEACHER_ID")), studentId),
            studentId,
            "RESULT",
            payload,
            "RESULT",
            String.valueOf(attemptId),
            text);
    } catch (Exception e) {
      /* a failed notification must never break the student's test */
    }
  }
}
