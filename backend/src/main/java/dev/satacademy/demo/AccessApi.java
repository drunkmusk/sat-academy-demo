package dev.satacademy.demo;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Access to question banks and practice tests. Staff can always open everything; a student can open
 * an item only after a teacher or admin approved a request.
 */
@RestController
@RequestMapping("/api/access")
public class AccessApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  public AccessApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private boolean admin(Map<String, Object> u) {
    return ((List<?>) u.get("roles")).contains("ADMIN");
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private static String kindOf(Object k) {
    String s = Objects.toString(k, "").toUpperCase();
    if (!s.equals("BANK") && !s.equals("TEST") && !s.equals("RECORDING"))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "kind must be BANK, TEST or RECORDING");
    return s;
  }

  /** True when this user may work on the bank (kind BANK) or practice test (kind TEST). */
  public boolean has(Map<String, Object> user, String kind, long ref) {
    if (!auth.isStudent(user)) return true;
    // Recordings a teacher already shared with this student stay open without a request.
    if (kind.equals("RECORDING")
        && db.queryForObject(
                "select count(*) from recording_shares where recording_id=? and user_id=?",
                Integer.class,
                ref,
                uid(user))
            > 0) return true;
    Integer n =
        db.queryForObject(
            "select count(*) from access_grants where user_id=? and kind=? and ref_id=? and status='APPROVED'",
            Integer.class,
            uid(user),
            kind,
            ref);
    return n != null && n > 0;
  }

  public void require(Map<String, Object> user, String kind, long ref) {
    if (!has(user, kind, ref))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Ask your teacher for access first");
  }

  /**
   * May this user see this question? A question in a visible bank needs access to that bank. A
   * question that only belongs to practice tests (a hidden bank) needs access to at least one test
   * that contains it. Staff always may. Every endpoint that returns question content or checks an
   * answer must call this, whatever URL it lives under.
   */
  public void requireQuestion(Map<String, Object> user, long questionId) {
    if (!auth.isStudent(user)) return;
    var bank =
        db.queryForList(
            "select b.id, coalesce(b.hidden,false) hid from test_questions q join qb_banks b on b.id=q.bank_id where q.id=?",
            questionId);
    if (bank.isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Question not found");
    if (!Boolean.TRUE.equals(bank.get(0).get("HID"))) {
      require(user, "BANK", ((Number) bank.get(0).get("ID")).longValue());
      return;
    }
    var tests =
        db.queryForList(
            "select distinct m.test_id from pt_module_questions pq join pt_modules m on m.id=pq.module_id where pq.question_id=?",
            Long.class,
            questionId);
    for (Long t : tests) if (has(user, "TEST", t)) return;
    throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Ask your teacher for access first");
  }

  /** Status for a student: APPROVED, PENDING, DENIED or NONE. Staff are always APPROVED. */
  public String status(Map<String, Object> user, String kind, long ref) {
    if (!auth.isStudent(user)) return "APPROVED";
    if (has(user, kind, ref)) return "APPROVED";
    var r =
        db.queryForList(
            "select status from access_grants where user_id=? and kind=? and ref_id=?",
            String.class,
            uid(user),
            kind,
            ref);
    return r.isEmpty() ? "NONE" : r.get(0);
  }

  private String itemName(String kind, long ref) {
    var r =
        db.queryForList(
            kind.equals("BANK")
                ? "select name from qb_banks where id=?"
                : kind.equals("RECORDING")
                    ? "select title from recordings where id=?"
                    : "select name from pt_tests where id=?",
            String.class,
            ref);
    return r.isEmpty() ? null : r.get(0);
  }

  private void notify(String recipient, String body, long target) {
    db.update(
        "insert into notifications(recipient,body,notification_type,target_id) values(?,?,?,?)",
        recipient,
        body,
        "ACCESS",
        target);
  }

  @GetMapping("/mine")
  List<Map<String, Object>> mine(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    var out = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList("select kind,ref_id,status from access_grants where user_id=?", uid(u))) {
      var m = new LinkedHashMap<String, Object>();
      m.put("kind", r.get("KIND"));
      m.put("refId", ((Number) r.get("REF_ID")).longValue());
      m.put("status", r.get("STATUS"));
      out.add(m);
    }
    return out;
  }

  @PostMapping("/request")
  Map<String, Object> request(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    if (!auth.isStudent(u)) throw bad("Only students need to ask for access");
    if (TrialApi.isTrial(u)) throw bad("Open an account to get access to more tests");
    String kind = kindOf(in.get("kind"));
    long ref = ((Number) in.get("refId")).longValue();
    String name = itemName(kind, ref);
    if (name == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Not found");
    String cur = status(u, kind, ref);
    if (cur.equals("APPROVED") || cur.equals("PENDING")) return Map.of("status", cur);
    if (cur.equals("DENIED"))
      db.update(
          "update access_grants set status='PENDING',requested_at=current_timestamp,decided_by=null,decided_at=null where user_id=? and kind=? and ref_id=?",
          uid(u),
          kind,
          ref);
    else
      db.update("insert into access_grants(user_id,kind,ref_id) values(?,?,?)", uid(u), kind, ref);
    long id =
        db.queryForObject(
            "select id from access_grants where user_id=? and kind=? and ref_id=?",
            Long.class,
            uid(u),
            kind,
            ref);
    String body =
        u.get("name")
            + " asks to open the "
            + (kind.equals("BANK")
                ? "question bank"
                : kind.equals("RECORDING") ? "recording" : "practice test")
            + " “"
            + name
            + "”";
    var to = new LinkedHashSet<String>();
    to.addAll(
        db.queryForList(
            "select u.name from teacher_students t join users u on u.id=t.teacher_id where t.student_id=?",
            String.class,
            uid(u)));
    to.addAll(
        db.queryForList(
            "select name from users where roles like '%ADMIN%' and status='ACTIVE'", String.class));
    for (String r : to) notify(r, body, id);
    return Map.of("status", "PENDING");
  }

  private boolean inScope(Map<String, Object> staff, long studentId) {
    if (admin(staff)) return true;
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            uid(staff),
            studentId);
    return n != null && n > 0;
  }

  @GetMapping("/requests")
  List<Map<String, Object>> requests(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "status", defaultValue = "PENDING") String status) {
    var u = auth.require(a);
    if (auth.isStudent(u)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    var out = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select g.id,g.user_id,g.kind,g.ref_id,g.status,g.requested_at,s.name student from access_grants g join users s on s.id=g.user_id where g.status=? order by g.requested_at desc",
            status)) {
      long sid = ((Number) r.get("USER_ID")).longValue();
      if (!inScope(u, sid)) continue;
      String kind = r.get("KIND").toString();
      long ref = ((Number) r.get("REF_ID")).longValue();
      var m = new LinkedHashMap<String, Object>();
      m.put("id", ((Number) r.get("ID")).longValue());
      m.put("student", r.get("STUDENT"));
      m.put("studentId", sid);
      m.put("kind", kind);
      m.put("refId", ref);
      m.put("item", Objects.toString(itemName(kind, ref), "(removed)"));
      m.put("requestedAt", r.get("REQUESTED_AT").toString());
      out.add(m);
    }
    return out;
  }

  @PostMapping("/requests/{id}/decide")
  Map<String, Object> decide(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    if (auth.isStudent(u)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    var rows =
        db.queryForList("select user_id,kind,ref_id,status from access_grants where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var r = rows.get(0);
    long sid = ((Number) r.get("USER_ID")).longValue();
    if (!inScope(u, sid)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    boolean ok = Boolean.TRUE.equals(in.get("approve"));
    String kind = r.get("KIND").toString();
    long ref = ((Number) r.get("REF_ID")).longValue();
    db.update(
        "update access_grants set status=?,decided_by=?,decided_at=current_timestamp where id=?",
        ok ? "APPROVED" : "DENIED",
        uid(u),
        id);
    var sn = db.queryForList("select name from users where id=?", String.class, sid);
    if (!sn.isEmpty())
      notify(
          sn.get(0),
          ok
              ? "You can now open “" + itemName(kind, ref) + "”"
              : "Your request to open “" + itemName(kind, ref) + "” was not approved",
          id);
    return Map.of("status", ok ? "APPROVED" : "DENIED");
  }

  /**
   * Admin: approves a student for a bank or test (or for every bank and test with all=true) without
   * a request.
   */
  /**
   * Admin: takes access back. Body: studentId plus either {@code all:true} or {@code kind} and
   * {@code refId}. The student must request again.
   */
  @PostMapping("/revoke")
  Map<String, Object> revoke(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    if (!admin(u))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin can do this");
    long sid = ((Number) in.get("studentId")).longValue();
    int removed =
        Boolean.TRUE.equals(in.get("all"))
            ? db.update("delete from access_grants where user_id=?", sid)
            : db.update(
                "delete from access_grants where user_id=? and kind=? and ref_id=?",
                sid,
                kindOf(in.get("kind")),
                ((Number) in.get("refId")).longValue());
    return Map.of("revoked", removed);
  }

  /** Direct approval without a request; used by backend/scripts/reload_data.py --grant-demo. */
  @PostMapping("/grant")
  Map<String, Object> grant(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    if (!admin(u))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin can do this");
    long sid = ((Number) in.get("studentId")).longValue();
    var items = new ArrayList<Object[]>();
    if (Boolean.TRUE.equals(in.get("all"))) {
      for (Long b :
          db.queryForList("select id from qb_banks where coalesce(hidden,false)=false", Long.class))
        items.add(new Object[] {"BANK", b});
      for (Long t : db.queryForList("select id from pt_tests", Long.class))
        items.add(new Object[] {"TEST", t});
    } else items.add(new Object[] {kindOf(in.get("kind")), ((Number) in.get("refId")).longValue()});
    for (var it : items) {
      int n =
          db.update(
              "update access_grants set status='APPROVED',decided_by=?,decided_at=current_timestamp where user_id=? and kind=? and ref_id=?",
              uid(u),
              sid,
              it[0],
              it[1]);
      if (n == 0)
        db.update(
            "insert into access_grants(user_id,kind,ref_id,status,decided_by,decided_at) values(?,?,?,'APPROVED',?,current_timestamp)",
            sid,
            it[0],
            it[1],
            uid(u));
    }
    return Map.of("granted", items.size());
  }
}
