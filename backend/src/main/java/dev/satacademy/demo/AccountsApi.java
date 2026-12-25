package dev.satacademy.demo;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Accounts and relationships (id-keyed): people, teacher-student links, score history, book
 * sharing, and one private conversation per teacher-student pair.
 *
 * <p>Business rules: - Only admins create, deactivate and reactivate accounts, and attach students
 * to teachers. - A deactivated person cannot log in; their contact details, scores, messages and
 * links are kept. - A teacher sees and manages only the students attached to them; admins see
 * everyone. - Students see only books that were shared with them. - A conversation exists for each
 * teacher-student link; students can only write to their own teachers.
 */
@RestController
@RequestMapping("/api/acc")
public class AccountsApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final SecureRandom rnd = new SecureRandom();
  private boolean seeded;

  @Value("${app.demo-seed.enabled:true}")
  private boolean demoSeed;

  @Value("${app.mail.test-mode:true}")
  private boolean testMode;

  /** On a public hosted demo the shared demo accounts must stay usable for the next visitor. */
  @Value("${app.demo-hosted:false}")
  private boolean demoHosted;

  @Value("${app.features.tests-only:false}")
  private boolean testsOnly;

  @Value("${app.otp-key:}")
  private String otpKey;

  @Value("${app.public-url:http://localhost:3000}")
  private String publicUrl;

  private final CardVault vault;

  private final AuditLog audit;

  public AccountsApi(JdbcTemplate db, AuthService auth, CardVault vault, AuditLog audit) {
    this.audit = audit;
    this.db = db;
    this.auth = auth;
    this.vault = vault;
  }

  // ---------- helpers ----------
  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private boolean has(Map<String, Object> u, String role) {
    return ((List<?>) u.get("roles")).contains(role);
  }

  private boolean admin(Map<String, Object> u) {
    return has(u, "ADMIN");
  }

  private boolean staff(Map<String, Object> u) {
    return has(u, "ADMIN") || has(u, "TEACHER");
  }

  private void keepDemoAccount(String email) {
    if (demoHosted && email != null && email.toLowerCase().matches(".+@(demo|student)\\.test"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN,
          "This is a shared demo account, so its password, email and status are locked.");
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private ResponseStatusException forbid(String m) {
    return new ResponseStatusException(HttpStatus.FORBIDDEN, m);
  }

  /** A time for the screens: null when there is none, never 1 January 1970. */
  private Long at(Object ts) {
    return ts == null ? null : ((Timestamp) ts).getTime();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private String str(Object o) {
    return o == null ? "" : o.toString().trim();
  }

  private Map<String, Object> me(String a) {
    ensureSeed();
    return auth.require(a);
  }

  private Map<String, Object> staffOnly(String a) {
    var u = me(a);
    if (!staff(u)) throw forbid("Only teachers and admins can do this");
    return u;
  }

  private Map<String, Object> adminOnly(String a) {
    var u = me(a);
    if (!admin(u)) throw forbid("Only an admin can do this");
    return u;
  }

  private String tempPassword() {
    String c = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var sb = new StringBuilder();
    for (int i = 0; i < 10; i++) sb.append(c.charAt(rnd.nextInt(c.length())));
    return sb.toString();
  }

  private List<Map<String, Object>> lc(List<Map<String, Object>> rows) {
    var out = new ArrayList<Map<String, Object>>();
    for (var r : rows) {
      var m = new LinkedHashMap<String, Object>();
      r.forEach((k, v) -> m.put(k.toLowerCase(), v));
      out.add(m);
    }
    return out;
  }

  private String primaryRole(String roles) {
    return roles.contains("ADMIN") ? "ADMIN" : roles.contains("TEACHER") ? "TEACHER" : "STUDENT";
  }

  /** Demo links and scores, created once after the legacy seed has run. */
  private boolean groupsSeeded;

  /**
   * The first time groups are used, the class names already on the demo students become real
   * groups.
   */
  synchronized void seedGroups() {
    if (!demoSeed || groupsSeeded) return;
    groupsSeeded = true;
    ensureSeed();
    Integer n = db.queryForObject("select count(*) from grp", Integer.class);
    if (n != null && n > 0) return;
    var teacher = db.queryForList("select id from users where email='teacher@demo.test'");
    var admin = db.queryForList("select id from users where email='admin@demo.test'");
    Long owner =
        !teacher.isEmpty()
            ? ((Number) teacher.get(0).get("id")).longValue()
            : !admin.isEmpty() ? ((Number) admin.get(0).get("id")).longValue() : null;
    if (owner == null) return;
    for (var g :
        db.queryForList(
            "select distinct s.group_name from students s join users u on u.id=s.user_id where u.roles='STUDENT' and u.status='ACTIVE' and s.group_name is not null and s.group_name<>'' and s.group_name<>'Unassigned' order by s.group_name")) {
      String name = g.get("GROUP_NAME").toString();
      db.update("insert into grp(name,owner_id) values(?,?)", name, owner);
      long id = db.queryForObject("select max(id) from grp", Long.class);
      db.update(
          "insert into grp_members(group_id,user_id) select ?,s.user_id from students s join users u on u.id=s.user_id where s.group_name=? and u.roles='STUDENT'",
          id,
          name);
    }
  }

  synchronized void ensureSeed() {
    if (!demoSeed || seeded) return;
    Integer n = db.queryForObject("select count(*) from teacher_students", Integer.class);
    if (n != null && n > 0) {
      seeded = true;
      return;
    }
    Integer studentCount =
        db.queryForObject("select count(*) from users where roles='STUDENT'", Integer.class);
    if (studentCount == null || studentCount == 0)
      return; // the demo students are created on first use: try again later
    seeded = true;
    var admin = db.queryForList("select id from users where email='admin@demo.test'");
    var teacher = db.queryForList("select id from users where email='teacher@demo.test'");
    if (admin.isEmpty()) return;
    long a = ((Number) admin.get(0).get("id")).longValue();
    Long t = teacher.isEmpty() ? null : ((Number) teacher.get(0).get("id")).longValue();
    for (var s : db.queryForList("select id,email from users where roles='STUDENT'")) {
      long sid = ((Number) s.get("id")).longValue();
      JdbcUpsert.write(
          db, "teacher_students(teacher_id,student_id)", "teacher_id,student_id", "?,?", a, sid);
      if (t != null
          && (s.get("email").toString().startsWith("david")
              || s.get("email").toString().startsWith("aram")))
        JdbcUpsert.write(
            db, "teacher_students(teacher_id,student_id)", "teacher_id,student_id", "?,?", t, sid);
    }
    db.update("update users set phone='+1 555 010 0100' where phone is null or phone=''");
    var lilit = db.queryForList("select id from users where email='lilit@student.test'");
    if (!lilit.isEmpty()) {
      long l = ((Number) lilit.get(0).get("id")).longValue();
      db.update(
          "insert into student_scores(student_id,taken_on,kind,math_score,rw_score,total_score,note,created_by) values(?,?,?,?,?,?,?,?)",
          l,
          Date.valueOf(Academy.today().minusDays(120)),
          "DIAGNOSTIC",
          560,
          null,
          560,
          "Math only diagnostic",
          a);
      db.update(
          "insert into student_scores(student_id,taken_on,kind,math_score,rw_score,total_score,note,created_by) values(?,?,?,?,?,?,?,?)",
          l,
          Date.valueOf(Academy.today().minusDays(60)),
          "PRACTICE",
          620,
          null,
          620,
          "Bluebook practice test 2",
          a);
      db.update(
          "insert into student_scores(student_id,taken_on,kind,math_score,rw_score,total_score,note,created_by) values(?,?,?,?,?,?,?,?)",
          l,
          Date.valueOf(Academy.today().minusDays(14)),
          "PRACTICE",
          680,
          null,
          680,
          "Bluebook practice test 4",
          a);
    }
  }

  private boolean teaches(long teacherId, long studentId) {
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            teacherId,
            studentId);
    return n != null && n > 0;
  }

  private void canManage(Map<String, Object> u, long studentId) {
    if (admin(u)) return;
    if (has(u, "TEACHER") && teaches(uid(u), studentId)) return;
    throw forbid("This student is not assigned to you");
  }

  private Map<String, Object> userRow(long id) {
    var r = db.queryForList("select * from users where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Person not found");
    return r.get(0);
  }

  private Map<String, Object> person(Map<String, Object> r, boolean detail) {
    long id = ((Number) r.get("id")).longValue();
    String roles = str(r.get("roles"));
    String role = primaryRole(roles);
    var m = new LinkedHashMap<String, Object>();
    m.put("id", id);
    m.put("name", r.get("name"));
    m.put("email", r.get("email"));
    m.put("phone", str(r.get("phone")));
    m.put("language", r.get("language"));
    m.put("roles", Arrays.asList(roles.split(",")));
    m.put("role", role);
    m.put("status", r.get("status"));
    m.put("createdAt", at(r.get("created_at")));
    m.put("lastLoginAt", at(r.get("last_login_at")));
    m.put("deactivatedAt", at(r.get("deactivated_at")));
    m.put("mustChangePassword", Boolean.TRUE.equals(r.get("must_change_password")));
    m.put("activated", !Boolean.FALSE.equals(r.get("activated")));
    m.put(
        "contactPref", str(r.get("contact_pref")).isEmpty() ? "EMAIL" : str(r.get("contact_pref")));
    m.put("guardianName", str(r.get("guardian_name")));
    m.put("guardianPhone", str(r.get("guardian_phone")));
    m.put("guardianEmail", str(r.get("guardian_email")));
    m.put(
        "profileComplete",
        !Boolean.FALSE.equals(r.get("activated")) && !str(r.get("phone")).isEmpty());
    if ("STUDENT".equals(role)) {
      m.put(
          "teachers",
          lc(
              db.queryForList(
                  "select u.id,u.name,u.status from teacher_students ts join users u on u.id=ts.teacher_id where ts.student_id=? order by u.name",
                  id)));
      var sc =
          db.queryForList(
              "select taken_on,total_score from student_scores where student_id=? order by taken_on desc,id desc",
              id);
      m.put("scoreCount", sc.size());
      m.put(
          "latestScore",
          sc.isEmpty()
              ? null
              : Map.of(
                  "total",
                  sc.get(0).get("total_score"),
                  "takenOn",
                  sc.get(0).get("taken_on").toString()));
      var act =
          db.queryForList(
              "select max(t) t from (select max(created_at) t from qb_attempts where user_id=? union all select max(started_at) from pt_attempts where user_id=?)",
              id,
              id);
      m.put("lastPracticeAt", act.isEmpty() ? null : at(act.get(0).get("t")));
    } else {
      if (!testsOnly) {
        m.put("payCard", str(vault.decrypt(str(r.get("pay_card")))));
        m.put("payCardHolder", str(r.get("pay_card_holder")));
      }
      m.put(
          "studentCount",
          db.queryForObject(
              "select count(*) from teacher_students ts join users u on u.id=ts.student_id where ts.teacher_id=? and u.status='ACTIVE'",
              Integer.class,
              id));
    }
    if (detail) {
      if ("STUDENT".equals(role)) m.put("scores", scores(id));
      else
        m.put(
            "students",
            lc(
                db.queryForList(
                    "select u.id,u.name,u.status from teacher_students ts join users u on u.id=ts.student_id where ts.teacher_id=? order by u.name",
                    id)));
    }
    return m;
  }

  private List<Map<String, Object>> scores(long studentId) {
    var out = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select * from student_scores where student_id=? order by taken_on desc,id desc",
            studentId)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("id", r.get("id"));
      m.put("takenOn", r.get("taken_on").toString());
      m.put("kind", r.get("kind"));
      m.put("math", r.get("math_score"));
      m.put("rw", r.get("rw_score"));
      m.put("total", r.get("total_score"));
      m.put("note", str(r.get("note")));
      out.add(m);
    }
    return out;
  }

  // ---------- my account ----------
  @GetMapping("/me")
  Map<String, Object> profile(@RequestHeader(value = "Authorization", required = false) String a) {
    var u = me(a);
    var p = person(userRow(uid(u)), true);
    if ("STUDENT".equals(p.get("role")))
      p.put(
          "teachers",
          lc(
              db.queryForList(
                  "select u.id,u.name,u.email,u.phone from teacher_students ts join users u on u.id=ts.teacher_id where ts.student_id=? and u.status='ACTIVE' order by u.name",
                  uid(u))));
    return p;
  }

  @PutMapping("/me")
  Map<String, Object> updateProfile(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = me(a);
    String name = str(in.get("name")),
        phone = str(in.get("phone")),
        lang = str(in.get("language")),
        pref = str(in.get("contactPref")).toUpperCase();
    // A student's name is set by the academy; changing it is an admin's job.
    if (auth.isStudent(u) && !str(u.get("name")).isEmpty()) name = str(u.get("name"));
    if (name.length() < 2) throw bad("Please enter your full name");
    checkPhone(phone, true);
    if (!Set.of("EMAIL", "WHATSAPP", "PHONE").contains(pref)) pref = "EMAIL";
    String gName = str(in.get("guardianName")),
        gPhone = str(in.get("guardianPhone")),
        gEmail = str(in.get("guardianEmail"));
    checkPhone(gPhone, false);
    if (!gEmail.isEmpty() && !gEmail.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
      throw bad("Parent or guardian email looks incorrect");
    if (!Set.of("EN", "HY", "RU").contains(lang)) lang = str(u.get("language"));
    db.update(
        "update users set name=?,phone=?,language=?,contact_pref=?,guardian_name=?,guardian_phone=?,guardian_email=? where id=?",
        name,
        phone,
        lang,
        pref,
        gName,
        gPhone,
        gEmail,
        uid(u));
    auth.patchSessions(uid(u), name, lang);
    return profile(a);
  }

  private void checkPhone(String phone, boolean required) {
    if (phone.isEmpty()) {
      if (required)
        throw bad("Please add a phone number. Your teachers use it for lesson reminders");
      return;
    }
    if (!phone.matches("\\+?[0-9 ()\\-]{7,20}"))
      throw bad("Phone number looks incorrect. Example: +1 555 010 1234");
  }

  /**
   * Card number for receiving transfers: digits only, 13 to 19 of them, and a valid check digit
   * (catches typos). Empty clears it.
   */
  private String cleanCard(String raw) {
    String d = raw == null ? "" : raw.replaceAll("[\\s-]", "");
    if (d.isEmpty()) return "";
    if (!d.matches("\\d{13,19}"))
      throw bad(
          "Enter the card number using digits only (13 to 19 digits). Never enter the CVV or expiry date.");
    int sum = 0;
    boolean alt = false;
    for (int i = d.length() - 1; i >= 0; i--) {
      int n = d.charAt(i) - '0';
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    if (sum % 10 != 0) throw bad("This card number does not look right. Please check the digits.");
    return d;
  }

  private void saveCard(long userId, Map<String, Object> in) {
    String holder = str(in.get("holder"));
    if (holder.length() > 120) throw bad("The name on the card is too long");
    db.update(
        "update users set pay_card=?,pay_card_holder=? where id=?",
        vault.encrypt(cleanCard(str(in.get("number")))),
        holder,
        userId);
  }

  /** A teacher or admin saves the card that parents transfer lesson payments to. */
  @PutMapping("/me/card")
  Map<String, Object> myCard(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    saveCard(uid(u), in);
    return profile(a);
  }

  /** Admins can set the card for any teacher or admin. */
  @PutMapping("/users/{id}/card")
  Map<String, Object> userCard(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminOnly(a);
    var r = userRow(id);
    if ("STUDENT".equals(primaryRole(str(r.get("roles")))))
      throw bad("Only teachers and admins have a payment card");
    saveCard(id, in);
    return person(userRow(id), true);
  }

  private void checkPassword(String pw) {
    if (pw == null || pw.length() < 8) throw bad("The password must be at least 8 characters");
    if (pw.getBytes(StandardCharsets.UTF_8).length > 72) throw bad("The password is too long");
    if (!pw.matches(".*[A-Za-z].*") || !pw.matches(".*[0-9].*"))
      throw bad("Use letters and at least one number");
  }

  @PutMapping("/me/password")
  org.springframework.http.ResponseEntity<Map<String, Object>> changePassword(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = me(a);
    keepDemoAccount(str(u.get("email")));
    String cur = str(in.get("current")), next = Objects.toString(in.get("next"), "");
    checkPassword(next);
    String hash =
        db.queryForObject("select password_hash from users where id=?", String.class, uid(u));
    if (!auth.passwordMatches(cur, hash)) throw bad("Your current password is incorrect");
    db.update(
        "update users set password_hash=?,must_change_password=false where id=?",
        auth.hash(next),
        uid(u));
    return auth.rotateSession(u);
  }

  // ---------- people (admin: everyone, teacher: own students) ----------
  @GetMapping("/users")
  List<Map<String, Object>> users(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "role", required = false) String role,
      @RequestParam(value = "status", required = false) String status,
      @RequestParam(value = "q", required = false) String q) {
    var u = staffOnly(a);
    var out = new ArrayList<Map<String, Object>>();
    String query = q == null ? "" : q.trim().toLowerCase();
    var records =
        admin(u)
            ? db.queryForList("select * from users where roles not like '%TRIAL%' order by name")
            : db.queryForList(
                "select s.* from users s join teacher_students t on t.student_id=s.id where t.teacher_id=? and s.roles='STUDENT' order by s.name",
                uid(u));
    for (var r : records) {
      String pr = primaryRole(str(r.get("roles")));
      if (role != null && !role.isBlank() && !role.equals(pr)) continue;
      if (status != null && !status.isBlank() && !status.equals(r.get("status"))) continue;
      if (!query.isEmpty()
          && !(str(r.get("name")).toLowerCase().contains(query)
              || str(r.get("email")).toLowerCase().contains(query)
              || str(r.get("phone")).contains(query))) continue;
      out.add(person(r, false));
    }
    return out;
  }

  @GetMapping("/users/{id}")
  Map<String, Object> userDetail(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staffOnly(a);
    var r = userRow(id);
    if (!admin(u)) {
      if (!"STUDENT".equals(primaryRole(str(r.get("roles"))))) throw forbid("Not allowed");
      canManage(u, id);
    }
    return person(r, true);
  }

  /** Active students a person can pick from (book sharing, assignments). */
  @GetMapping("/students/active")
  List<Map<String, Object>> activeStudents(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = staffOnly(a);
    String base =
        "select u.id,u.name,u.email from users u where u.roles='STUDENT' and u.status='ACTIVE'";
    return admin(u)
        ? lc(db.queryForList(base + " order by u.name"))
        : lc(
            db.queryForList(
                base
                    + " and exists(select 1 from teacher_students ts where ts.student_id=u.id and ts.teacher_id=?) order by u.name",
                uid(u)));
  }

  @Transactional
  @PostMapping("/users")
  Map<String, Object> create(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var admin = adminOnly(a);
    String name = str(in.get("name")),
        email = str(in.get("email")).toLowerCase(),
        phone = str(in.get("phone")),
        role = str(in.get("role")).toUpperCase();
    if (name.length() < 2) throw bad("Please enter the full name");
    if (!email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
      throw bad("Please enter a valid email address");
    if (!Set.of("STUDENT", "TEACHER", "ADMIN").contains(role)) throw bad("Choose a role");
    checkPhone(phone, false);
    Integer ex =
        db.queryForObject("select count(*) from users where lower(email)=?", Integer.class, email);
    if (ex != null && ex > 0)
      throw new ResponseStatusException(HttpStatus.CONFLICT, "This email is already registered");
    String roles = "ADMIN".equals(role) ? "ADMIN,TEACHER" : role;
    db.update(
        "insert into users(email,password_hash,name,roles,language,phone,must_change_password,activated) values(?,?,?,?,?,?,false,false)",
        email,
        auth.hash(UUID.randomUUID().toString() + tempPassword()),
        name,
        roles,
        "EN",
        phone);
    long id = db.queryForObject("select id from users where lower(email)=?", Long.class, email);
    if ("STUDENT".equals(role) && in.get("teacherIds") instanceof List<?> l) setTeachers(id, l);
    int startCount = 0;
    if ("STUDENT".equals(role) && !str(in.get("startingCount")).isEmpty()) {
      try {
        startCount = Integer.parseInt(str(in.get("startingCount")));
      } catch (NumberFormatException e) {
        throw bad("Classes already attended must be a whole number");
      }
      if (startCount < 0 || startCount > 60)
        throw bad("Classes already attended must be between 0 and 60");
    }
    if ("STUDENT".equals(role) && (startCount > 0 && str(in.get("price")).isEmpty()))
      JdbcUpsert.write(
          db,
          "student_billing(student_id,package_size,starting_count)",
          "student_id",
          "?,10,?",
          id,
          startCount);
    if ("STUDENT".equals(role) && !str(in.get("price")).isEmpty()) {
      int price;
      try {
        price = (int) Math.round(Double.parseDouble(str(in.get("price"))));
      } catch (NumberFormatException e) {
        throw bad("The price of one class must be a number");
      }
      if (price < 0 || price > 100_000_000) throw bad("The price of one class is out of range");
      String cur = str(in.get("currency")).toUpperCase();
      if (cur.isEmpty()) cur = "AMD";
      if (!Set.of("AMD", "USD").contains(cur)) throw bad("Choose AMD or USD");
      JdbcUpsert.write(
          db,
          "student_billing(student_id,package_size,price,currency,starting_count)",
          "student_id",
          "?,10,?,?,?",
          id,
          price,
          cur,
          startCount);
    }
    var out = new LinkedHashMap<String, Object>();
    out.put("person", person(userRow(id), false));
    out.put("invite", invite(id, str(admin.get("name"))));
    return out;
  }

  /**
   * Emails a one-time activation code (valid 7 days). In test mode the code is also returned so it
   * can be reviewed without a mail server.
   */
  private Map<String, Object> invite(long userId, String invitedBy) {
    var r = userRow(userId);
    String code = issueCode(userId, "INVITE", 7 * 24 * 60);
    mail(
        str(r.get("email")),
        "You are invited to Sample Prep Demo",
        "Hello "
            + r.get("name")
            + ",\n\n"
            + invitedBy
            + " created your Sample Prep Demo account.\n\nYour activation code: "
            + code
            + "\n(valid for 7 days)\n\nOpen "
            + publicUrl
            + ", choose Log in, then “I have an invitation code”, and enter this email address and the code. You will pick your own password and confirm your contact details.\n\nIf you did not expect this email, you can ignore it.");
    var m = new LinkedHashMap<String, Object>();
    m.put("sent", true);
    m.put("email", r.get("email"));
    m.put("testMode", testMode);
    if (testMode) m.put("devCode", code);
    return m;
  }

  @Transactional
  @PostMapping("/users/{id}/invite")
  Map<String, Object> resendInvite(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var admin = adminOnly(a);
    var r = userRow(id);
    if (!Boolean.FALSE.equals(r.get("activated")))
      throw bad("This person has already activated their account");
    return invite(id, str(admin.get("name")));
  }

  // ---------- one-time codes (hashed, expiring, limited attempts) and the test-mode mailer
  // ----------
  private String hashCode(long userId, String purpose, String code) {
    try {
      if (otpKey.isBlank()) {
        return HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256")
                    .digest((userId + ":" + code).getBytes(StandardCharsets.UTF_8)));
      }
      var mac = javax.crypto.Mac.getInstance("HmacSHA256");
      mac.init(
          new javax.crypto.spec.SecretKeySpec(
              otpKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return HexFormat.of()
          .formatHex(
              mac.doFinal((userId + ":" + purpose + ":" + code).getBytes(StandardCharsets.UTF_8)));
    } catch (java.security.GeneralSecurityException e) {
      throw new IllegalStateException("Unable to protect the one-time code", e);
    }
  }

  private void lockAccount(long userId) {
    db.queryForObject("select id from users where id=? for update", Long.class, userId);
  }

  private String issueCode(long userId, String purpose, int ttlMinutes) {
    lockAccount(userId);
    var last =
        db.queryForList(
            "select created_at from otp_codes where user_id=? and purpose=? order by id desc limit 1",
            userId,
            purpose);
    if (!last.isEmpty() && System.currentTimeMillis() - ms(last.get(0).get("created_at")) < 30_000)
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS,
          "A code was just sent. Please wait about 30 seconds before requesting another.");
    String code = String.format("%06d", rnd.nextInt(1_000_000));
    db.update(
        "insert into otp_codes(user_id,purpose,code_hash,expires_at) values(?,?,?,?)",
        userId,
        purpose,
        hashCode(userId, purpose, code),
        new Timestamp(System.currentTimeMillis() + ttlMinutes * 60_000L));
    return code;
  }

  /**
   * Checks a one-time code. The last three unused, unexpired codes are accepted, so a person who
   * asked for a second email while the first was still on its way can use whichever arrives. Five
   * wrong tries lock the code.
   */
  private void verifyCode(long userId, String purpose, String code, boolean consume) {
    lockAccount(userId);
    var rows =
        db.queryForList(
            "select * from otp_codes where user_id=? and purpose=? and used=false order by id desc limit 3 for update",
            userId,
            purpose);
    if (rows.isEmpty()) throw bad("This code is not valid any more. Ask for a new one.");
    long now = System.currentTimeMillis();
    var live = rows.stream().filter(x -> ms(x.get("expires_at")) >= now).toList();
    if (live.isEmpty()) {
      for (var x : rows)
        db.update("update otp_codes set used=true where id=?", ((Number) x.get("id")).longValue());
      throw bad("This code has expired. Ask for a new one.");
    }
    if (live.stream().anyMatch(x -> ((Number) x.get("attempts")).intValue() >= 5)) {
      for (var x : rows)
        db.update("update otp_codes set used=true where id=?", ((Number) x.get("id")).longValue());
      throw bad("Too many wrong attempts. Ask for a new code.");
    }
    byte[] given = str(code).getBytes(StandardCharsets.UTF_8);
    for (var x : live) {
      String expected = x.get("code_hash").toString();
      if (MessageDigest.isEqual(
          hashCode(userId, purpose, new String(given, StandardCharsets.UTF_8))
              .getBytes(StandardCharsets.UTF_8),
          expected.getBytes(StandardCharsets.UTF_8))) {
        if (consume)
          db.update(
              "update otp_codes set used=true where user_id=? and purpose=? and used=false",
              userId,
              purpose);
        return;
      }
    }
    for (var x : live)
      db.update(
          "update otp_codes set attempts=attempts+1 where id=?",
          ((Number) x.get("id")).longValue());
    throw bad("That code is not correct. Check the email and try again.");
  }

  String publicUrl() {
    return publicUrl;
  }

  void mail(String to, String subject, String body) {
    db.update(
        "insert into outbox(to_email,subject,body,status,delivery_id) values(?,?,?,?,?)",
        to,
        subject,
        body,
        testMode ? "TEST_MODE" : "QUEUED",
        UUID.randomUUID().toString());
  }

  @GetMapping("/outbox")
  List<Map<String, Object>> outbox(
      @RequestHeader(value = "Authorization", required = false) String a) {
    adminOnly(a);
    if (!testMode) throw forbid("The test-mode outbox is switched off");
    var out = new ArrayList<Map<String, Object>>();
    for (var r : db.queryForList("select * from outbox order by id desc limit 30")) {
      var m = new LinkedHashMap<String, Object>();
      m.put("id", r.get("id"));
      m.put("to", r.get("to_email"));
      m.put("subject", r.get("subject"));
      m.put("body", r.get("body"));
      m.put("at", ms(r.get("created_at")));
      out.add(m);
    }
    return out;
  }

  private Map<String, Object> byEmail(String email) {
    var r = db.queryForList("select * from users where lower(email)=?", email.trim().toLowerCase());
    return r.isEmpty() ? null : r.get(0);
  }

  // ---------- public: activate an invitation, forgot password ----------
  @Transactional(noRollbackFor = ResponseStatusException.class)
  @PostMapping("/activate/check")
  Map<String, Object> activateCheck(@RequestBody Map<String, Object> in) {
    var r = byEmail(str(in.get("email")));
    if (r == null || !Boolean.FALSE.equals(r.get("activated")))
      throw bad(
          "That code is not correct or has expired. Check the email and the code, or ask your administrator to send a new one.");
    verifyCode(((Number) r.get("id")).longValue(), "INVITE", str(in.get("code")), false);
    return Map.of(
        "name",
        r.get("name"),
        "email",
        r.get("email"),
        "role",
        primaryRole(str(r.get("roles"))),
        "phone",
        str(r.get("phone")));
  }

  @Transactional(noRollbackFor = ResponseStatusException.class)
  @PostMapping("/activate")
  org.springframework.http.ResponseEntity<Map<String, Object>> activate(
      @RequestBody Map<String, Object> in) {
    var r = byEmail(str(in.get("email")));
    if (r == null || !Boolean.FALSE.equals(r.get("activated")))
      throw bad(
          "That code is not correct or has expired. Check the email and the code, or ask your administrator to send a new one.");
    long id = ((Number) r.get("id")).longValue();
    String pw = Objects.toString(in.get("password"), ""),
        name = str(in.get("name")),
        phone = str(in.get("phone")),
        pref = str(in.get("contactPref")).toUpperCase(),
        lang = str(in.get("language"));
    if (!Boolean.TRUE.equals(in.get("accept")))
      throw bad("Please confirm that you agree to the academy terms to continue");
    if (name.length() < 2) throw bad("Please enter your full name");
    checkPhone(phone, true);
    checkPassword(pw);
    String gPhone = str(in.get("guardianPhone")), gEmail = str(in.get("guardianEmail"));
    checkPhone(gPhone, false);
    if (!gEmail.isEmpty() && !gEmail.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
      throw bad("Parent or guardian email looks incorrect");
    verifyCode(id, "INVITE", str(in.get("code")), true);
    if (!Set.of("EMAIL", "WHATSAPP", "PHONE").contains(pref)) pref = "EMAIL";
    if (!Set.of("EN", "HY", "RU").contains(lang)) lang = "EN";
    db.update(
        "update users set password_hash=?,name=?,phone=?,contact_pref=?,language=?,guardian_name=?,guardian_phone=?,guardian_email=?,activated=true,activated_at=current_timestamp,must_change_password=false where id=?",
        auth.hash(pw),
        name,
        phone,
        pref,
        lang,
        str(in.get("guardianName")),
        gPhone,
        gEmail,
        id);
    var login = new HashMap<String, String>();
    login.put("email", str(r.get("email")));
    login.put("password", pw);
    return auth.startSession(auth.loginInner(login));
  }

  @Transactional
  @PostMapping("/password/forgot")
  Map<String, Object> forgot(@RequestBody Map<String, Object> in) {
    var r = byEmail(str(in.get("email")));
    var out = new LinkedHashMap<String, Object>();
    out.put("sent", true);
    out.put("testMode", testMode);
    // Invited but never signed in: "forgot password" cannot work (there is no password yet), so
    // send them
    // a fresh activation code instead of silently doing nothing. The answer looks the same either
    // way.
    if (r != null && "ACTIVE".equals(r.get("status")) && Boolean.FALSE.equals(r.get("activated"))) {
      try {
        var inv = invite(((Number) r.get("id")).longValue(), "The academy");
        if (testMode) out.put("devCode", inv.get("devCode"));
      } catch (ResponseStatusException e) {
        if (e.getStatusCode() != HttpStatus.TOO_MANY_REQUESTS) throw e;
      }
      return out;
    }
    if (r != null
        && "ACTIVE".equals(r.get("status"))
        && !Boolean.FALSE.equals(r.get("activated"))) {
      String code;
      try {
        code = issueCode(((Number) r.get("id")).longValue(), "RESET", 15);
      } catch (ResponseStatusException e) {
        if (e.getStatusCode() == HttpStatus.TOO_MANY_REQUESTS) return out;
        throw e;
      }
      mail(
          str(r.get("email")),
          "Your Sample Prep Demo password code",
          "Hello "
              + r.get("name")
              + ",\n\nYour password reset code: "
              + code
              + "\n(valid for 15 minutes)\n\nIf you did not ask for this, you can ignore this email; your password has not changed.");
      if (testMode) out.put("devCode", code);
    }
    return out;
  }

  @Transactional(noRollbackFor = ResponseStatusException.class)
  @PostMapping("/password/reset")
  Map<String, Object> resetWithCode(@RequestBody Map<String, Object> in) {
    var r = byEmail(str(in.get("email")));
    if (r == null || !"ACTIVE".equals(r.get("status")) || !Boolean.TRUE.equals(r.get("activated")))
      throw bad("That code is not correct. Check the email and try again.");
    long id = ((Number) r.get("id")).longValue();
    String pw = Objects.toString(in.get("password"), "");
    checkPassword(pw);
    verifyCode(id, "RESET", str(in.get("code")), true);
    db.update(
        "update users set password_hash=?,must_change_password=false where id=?",
        auth.hash(pw),
        id);
    auth.dropSessions(id);
    return Map.of("changed", true);
  }

  @PutMapping("/users/{id}")
  Map<String, Object> edit(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminOnly(a);
    var r = userRow(id);
    keepDemoAccount(str(r.get("email")));
    String name = str(in.getOrDefault("name", r.get("name"))),
        phone = str(in.getOrDefault("phone", r.get("phone"))),
        email = str(in.getOrDefault("email", r.get("email"))).toLowerCase();
    if (name.length() < 2) throw bad("Please enter the full name");
    if (!email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
      throw bad("Please enter a valid email address");
    Integer ex =
        db.queryForObject(
            "select count(*) from users where lower(email)=? and id<>?", Integer.class, email, id);
    if (ex != null && ex > 0)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "This email is already used by someone else");
    db.update("update users set name=?,phone=?,email=? where id=?", name, phone, email, id);
    auth.patchSessions(id, name, str(r.get("language")));
    return person(userRow(id), true);
  }

  @PostMapping("/users/{id}/status")
  Map<String, Object> setStatus(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = adminOnly(a);
    boolean active = Boolean.TRUE.equals(in.get("active"));
    if (id == uid(u) && !active) throw bad("You cannot deactivate your own account");
    var r = userRow(id);
    keepDemoAccount(str(r.get("email")));
    if (!active) {
      if (primaryRole(str(r.get("roles"))).equals("ADMIN")) {
        Integer admins =
            db.queryForObject(
                "select count(*) from users where roles like '%ADMIN%' and status='ACTIVE'",
                Integer.class);
        if (admins != null && admins <= 1) throw bad("At least one active admin is required");
      }
    }
    db.update(
        "update users set status=?,deactivated_at="
            + (active ? "null" : "current_timestamp")
            + " where id=?",
        active ? "ACTIVE" : "INACTIVE",
        id);
    if (!active) auth.dropSessions(id);
    return person(userRow(id), true);
  }

  @Transactional
  @PostMapping("/users/{id}/reset-password")
  Map<String, Object> reset(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    adminOnly(a);
    var r = userRow(id);
    keepDemoAccount(str(r.get("email")));
    if (Boolean.FALSE.equals(r.get("activated")))
      throw bad("This person has not activated their account yet. Resend the invitation instead.");
    String code = issueCode(id, "RESET", 60);
    mail(
        str(r.get("email")),
        "Reset your Sample Prep Demo password",
        "Hello "
            + r.get("name")
            + ",\n\nAn administrator started a password reset for you.\n\nYour reset code: "
            + code
            + "\n(valid for 60 minutes)\n\nOpen "
            + publicUrl
            + ", choose Log in, then “Forgot password?” and enter this email address and the code.");
    auth.dropSessions(id);
    var m = new LinkedHashMap<String, Object>();
    m.put("sent", true);
    m.put("email", r.get("email"));
    m.put("testMode", testMode);
    if (testMode) m.put("devCode", code);
    return m;
  }

  private void setTeachers(long studentId, List<?> ids) {
    db.update("delete from teacher_students where student_id=?", studentId);
    for (Object o : ids) {
      long t = ((Number) o).longValue();
      var r = userRow(t);
      if (!str(r.get("roles")).contains("TEACHER")) throw bad(r.get("name") + " is not a teacher");
      JdbcUpsert.write(
          db,
          "teacher_students(teacher_id,student_id)",
          "teacher_id,student_id",
          "?,?",
          t,
          studentId);
    }
  }

  @Transactional
  @PutMapping("/users/{id}/teachers")
  Map<String, Object> teachers(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminOnly(a);
    if (!"STUDENT".equals(primaryRole(str(userRow(id).get("roles")))))
      throw bad("Only students are attached to teachers");
    setTeachers(id, (List<?>) in.getOrDefault("teacherIds", List.of()));
    return person(userRow(id), true);
  }

  /** Staff keep a student's parent or guardian contact (and the student's own phone) up to date. */
  @PutMapping("/students/{id}/contact")
  Map<String, Object> studentContact(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    canManage(u, id);
    var r = userRow(id);
    if (!"STUDENT".equals(primaryRole(str(r.get("roles"))))) throw bad("This is not a student");
    String gName = str(in.get("guardianName")),
        gPhone = str(in.get("guardianPhone")),
        gEmail = str(in.get("guardianEmail"));
    checkPhone(gPhone, false);
    if (!gEmail.isEmpty() && !gEmail.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
      throw bad("Parent email looks incorrect");
    if (gName.length() > 200) throw bad("The parent name is too long");
    db.update(
        "update users set guardian_name=?,guardian_phone=?,guardian_email=? where id=?",
        gName,
        gPhone,
        gEmail,
        id);
    if (in.containsKey("phone")) {
      String ph = str(in.get("phone"));
      checkPhone(ph, false);
      db.update("update users set phone=? where id=?", ph, id);
    }
    return person(userRow(id), true);
  }

  /**
   * Existing student groups (classes), so a chat can pick a whole class at once. Teachers only see
   * their own groups and students.
   */
  @GetMapping("/student-groups")
  List<Map<String, Object>> studentGroups(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = staffOnly(a);
    seedGroups();
    var out = new ArrayList<Map<String, Object>>();
    for (var g :
        admin(u)
            ? db.queryForList("select * from grp order by name")
            : db.queryForList("select * from grp where owner_id=? order by name", uid(u))) {
      long gid = ((Number) g.get("ID")).longValue();
      var ids = new ArrayList<Long>();
      for (var m :
          db.queryForList(
              "select gm.user_id from grp_members gm join users x on x.id=gm.user_id where gm.group_id=? and x.status='ACTIVE'",
              gid)) {
        long s = ((Number) m.get("USER_ID")).longValue();
        if (admin(u) || teaches(uid(u), s)) ids.add(s);
      }
      if (!ids.isEmpty())
        out.add(Map.of("id", gid, "name", g.get("NAME"), "userIds", ids, "count", ids.size()));
    }
    return out;
  }

  @GetMapping("/teachers")
  List<Map<String, Object>> teacherList(
      @RequestHeader(value = "Authorization", required = false) String a) {
    me(a);
    return lc(
        db.queryForList(
            "select id,name from users where roles like '%TEACHER%' and status='ACTIVE' order by name"));
  }

  // ---------- scores (many per student, on different dates) ----------
  @GetMapping("/students/{id}/scores")
  List<Map<String, Object>> getScores(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = me(a);
    if (uid(u) != id) canManage(u, id);
    return scores(id);
  }

  @PostMapping("/students/{id}/scores")
  Map<String, Object> addScore(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    canManage(u, id);
    Integer math = num(in.get("math"), "Math score", 200, 800),
        rw = num(in.get("rw"), "Reading & Writing score", 200, 800),
        total = num(in.get("total"), "Total score", 200, 1600);
    if (total == null && math != null && rw != null) total = math + rw;
    if (total == null && math != null) total = math;
    if (total == null) throw bad("Enter at least a Math or Reading & Writing score");
    String kind = str(in.get("kind")).toUpperCase();
    if (!Set.of("OFFICIAL", "PRACTICE", "DIAGNOSTIC", "OTHER").contains(kind)) kind = "PRACTICE";
    LocalDate d;
    try {
      d = LocalDate.parse(str(in.get("takenOn")));
    } catch (Exception e) {
      throw bad("Choose the date the test was taken");
    }
    if (d.isAfter(Academy.today())) throw bad("The date cannot be in the future");
    db.update(
        "insert into student_scores(student_id,taken_on,kind,math_score,rw_score,total_score,note,created_by) values(?,?,?,?,?,?,?,?)",
        id,
        Date.valueOf(d),
        kind,
        math,
        rw,
        total,
        str(in.get("note")),
        uid(u));
    return Map.of("scores", scores(id));
  }

  private Integer num(Object o, String label, int min, int max) {
    if (o == null || str(o).isEmpty()) return null;
    int v;
    try {
      v = (int) Math.round(Double.parseDouble(str(o)));
    } catch (Exception e) {
      throw bad(label + " must be a number");
    }
    if (v < min || v > max) throw bad(label + " must be between " + min + " and " + max);
    return v;
  }

  @DeleteMapping("/scores/{id}")
  Map<String, Object> delScore(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staffOnly(a);
    var r =
        db.queryForList(
            "select student_id,taken_on,total_score from student_scores where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    long sid = ((Number) r.get(0).get("student_id")).longValue();
    canManage(u, sid);
    db.update("delete from student_scores where id=?", id);
    audit.record(
        "SCORE_DELETED",
        "score="
            + id
            + " student="
            + sid
            + " takenOn="
            + r.get(0).get("taken_on")
            + " total="
            + r.get(0).get("total_score")
            + " by="
            + uid(u));
    return Map.of("scores", scores(sid));
  }

  // ---------- book sharing ----------
  @GetMapping("/books/share-counts")
  Map<Long, Integer> shareCounts(
      @RequestHeader(value = "Authorization", required = false) String a) {
    return visibleShareCounts(staffOnly(a), "book_shares", "book_id");
  }

  @GetMapping("/books/{id}/shares")
  List<Long> shares(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    return visibleShares(staffOnly(a), "book_shares", "book_id", id);
  }

  /**
   * Replaces the set of students a book is shared with. A teacher only changes shares for their own
   * students.
   */
  @Transactional
  @PutMapping("/books/{id}/shares")
  Map<String, Object> setShares(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    Integer b = db.queryForObject("select count(*) from books where id=?", Integer.class, id);
    if (b == null || b == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found");
    return replaceShares(u, "book_shares", "book_id", id, in);
  }

  @GetMapping("/book-folders/share-counts")
  Map<Long, Integer> folderShareCounts(
      @RequestHeader(value = "Authorization", required = false) String a) {
    return visibleShareCounts(staffOnly(a), "book_folder_shares", "folder_id");
  }

  @GetMapping("/book-folders/{id}/shares")
  List<Long> folderShares(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    return visibleShares(staffOnly(a), "book_folder_shares", "folder_id", id);
  }

  /** Sharing a folder opens every book in it, including books added later. */
  @Transactional
  @PutMapping("/book-folders/{id}/shares")
  Map<String, Object> setFolderShares(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    Integer f =
        db.queryForObject("select count(*) from book_folders where id=?", Integer.class, id);
    if (f == null || f == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Folder not found");
    return replaceShares(u, "book_folder_shares", "folder_id", id, in);
  }

  @GetMapping("/recordings/share-counts")
  Map<Long, Integer> recordingShareCounts(
      @RequestHeader(value = "Authorization", required = false) String a) {
    return visibleShareCounts(staffOnly(a), "recording_shares", "recording_id");
  }

  @GetMapping("/recordings/{id}/shares")
  List<Long> recordingShares(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    return visibleShares(staffOnly(a), "recording_shares", "recording_id", id);
  }

  @Transactional
  @PutMapping("/recordings/{id}/shares")
  Map<String, Object> setRecordingShares(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staffOnly(a);
    Integer n = db.queryForObject("select count(*) from recordings where id=?", Integer.class, id);
    if (n == null || n == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Recording not found");
    return replaceShares(u, "recording_shares", "recording_id", id, in);
  }

  /** A teacher only learns about shares with their own students; an admin sees all of them. */
  private List<Long> visibleShares(Map<String, Object> u, String table, String key, long id) {
    String sql = "select s.user_id from " + table + " s where s." + key + "=?";
    if (admin(u)) return db.queryForList(sql, Long.class, id);
    return db.queryForList(
        sql
            + " and exists(select 1 from teacher_students t where t.teacher_id=? and t.student_id=s.user_id)",
        Long.class,
        id,
        uid(u));
  }

  private Map<Long, Integer> visibleShareCounts(Map<String, Object> u, String table, String key) {
    String own =
        admin(u)
            ? ""
            : " where exists(select 1 from teacher_students t where t.teacher_id=? and t.student_id=s.user_id)";
    String sql =
        "select s." + key + " item,count(*) c from " + table + " s" + own + " group by s." + key;
    var rows = admin(u) ? db.queryForList(sql) : db.queryForList(sql, uid(u));
    var m = new LinkedHashMap<Long, Integer>();
    for (var r : rows)
      m.put(((Number) r.get("item")).longValue(), ((Number) r.get("c")).intValue());
    return m;
  }

  /**
   * Replaces the set of students an item (book or folder) is shared with. A teacher only changes
   * shares for their own students.
   */
  private Map<String, Object> replaceShares(
      Map<String, Object> u, String table, String key, long id, Map<String, Object> in) {
    Set<Long> want = new HashSet<>();
    for (Object o : (List<?>) in.getOrDefault("userIds", List.of()))
      want.add(((Number) o).longValue());
    for (long sid : want) {
      if (!"STUDENT".equals(primaryRole(str(userRow(sid).get("roles")))))
        throw bad("Only students can be given access");
      if (!admin(u) && !teaches(uid(u), sid))
        throw forbid("You can only share with your own students");
    }
    Set<Long> managed = new HashSet<>();
    if (admin(u))
      managed.addAll(db.queryForList("select id from users where roles='STUDENT'", Long.class));
    else
      managed.addAll(
          db.queryForList(
              "select student_id from teacher_students where teacher_id=?", Long.class, uid(u)));
    for (long sid : managed) {
      if (want.contains(sid))
        JdbcUpsert.write(
            db,
            table + "(" + key + ",user_id,shared_by)",
            key + ",user_id",
            "?,?,?",
            id,
            sid,
            uid(u));
      else db.update("delete from " + table + " where " + key + "=? and user_id=?", id, sid);
    }
    return Map.of(
        "shared",
        db.queryForObject(
            "select count(*) from " + table + " where " + key + "=?", Integer.class, id));
  }

  // ---------- conversations: one private thread per teacher-student pair ----------
  private void ensureConversations(Map<String, Object> u) {
    if (has(u, "STUDENT"))
      db.update(
          "insert into conversations(teacher_id,student_id) select ts.teacher_id,ts.student_id from teacher_students ts where ts.student_id=? and not exists(select 1 from conversations c where c.teacher_id=ts.teacher_id and c.student_id=ts.student_id)",
          uid(u));
    else
      db.update(
          "insert into conversations(teacher_id,student_id) select ts.teacher_id,ts.student_id from teacher_students ts where ts.teacher_id=? and not exists(select 1 from conversations c where c.teacher_id=ts.teacher_id and c.student_id=ts.student_id)",
          uid(u));
  }

  private Map<String, Object> conv(long id, Map<String, Object> u) {
    var r = db.queryForList("select * from conversations where id=?", id);
    if (r.isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Conversation not found");
    long me = uid(u);
    long t = ((Number) r.get(0).get("teacher_id")).longValue(),
        s = ((Number) r.get(0).get("student_id")).longValue();
    if (me != t && me != s) throw forbid("This conversation is not yours");
    return r.get(0);
  }

  private int unread(long convId, long userId) {
    Integer n =
        db.queryForObject(
            "select count(*) from conv_messages m where m.conversation_id=? and m.sender_id<>? and m.id>coalesce((select last_read_id from conv_reads r where r.conversation_id=? and r.user_id=?),0)",
            Integer.class,
            convId,
            userId,
            convId,
            userId);
    return n == null ? 0 : n;
  }

  @GetMapping("/conversations")
  List<Map<String, Object>> conversations(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = me(a);
    ensureConversations(u);
    long me = uid(u);
    boolean student = has(u, "STUDENT");
    var out = new ArrayList<Map<String, Object>>();
    for (var c :
        db.queryForList(
            "select * from conversations where "
                + (student ? "student_id" : "teacher_id")
                + "=? order by id",
            me)) {
      long cid = ((Number) c.get("id")).longValue();
      long other = ((Number) c.get(student ? "teacher_id" : "student_id")).longValue();
      var o = userRow(other);
      var last =
          db.queryForList(
              "select body,sent_at,sender_id from conv_messages where conversation_id=? order by id desc limit 1",
              cid);
      var m = new LinkedHashMap<String, Object>();
      m.put("id", cid);
      m.put("withId", other);
      m.put("withName", o.get("name"));
      m.put("withRole", student ? "Teacher" : "Student");
      m.put("withStatus", o.get("status"));
      m.put("unread", unread(cid, me));
      m.put("lastBody", last.isEmpty() ? "" : last.get(0).get("body"));
      m.put("lastAt", last.isEmpty() ? null : at(last.get(0).get("sent_at")));
      m.put(
          "lastMine", !last.isEmpty() && ((Number) last.get(0).get("sender_id")).longValue() == me);
      out.add(m);
    }
    out.sort((x, y) -> Long.compare((Long) y.get("lastAt"), (Long) x.get("lastAt")));
    return out;
  }

  @GetMapping("/conversations/unread")
  Map<String, Object> unreadTotal(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = me(a);
    ensureConversations(u);
    int total = 0;
    for (var c :
        db.queryForList(
            "select id from conversations where "
                + (has(u, "STUDENT") ? "student_id" : "teacher_id")
                + "=?",
            uid(u))) total += unread(((Number) c.get("id")).longValue(), uid(u));
    return Map.of("count", total);
  }

  @GetMapping("/conversations/{id}/messages")
  Map<String, Object> messages(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = me(a);
    conv(id, u);
    var list = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select m.id,m.sender_id,m.body,m.sent_at from conv_messages m where m.conversation_id=? order by m.id",
            id)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("id", r.get("id"));
      m.put("mine", ((Number) r.get("sender_id")).longValue() == uid(u));
      m.put("body", r.get("body"));
      m.put("sentAt", ms(r.get("sent_at")));
      list.add(m);
    }
    long lastId = list.isEmpty() ? 0 : ((Number) list.get(list.size() - 1).get("id")).longValue();
    JdbcUpsert.write(
        db,
        "conv_reads(conversation_id,user_id,last_read_id)",
        "conversation_id,user_id",
        "?,?,?",
        id,
        uid(u),
        lastId);
    var out = new LinkedHashMap<String, Object>();
    out.put("messages", list);
    out.put(
        "readOnly",
        !"ACTIVE"
            .equals(
                userRow(
                        ((Number) conv(id, u).get(has(u, "STUDENT") ? "teacher_id" : "student_id"))
                            .longValue())
                    .get("status")));
    return out;
  }

  @PostMapping("/conversations/{id}/messages")
  Map<String, Object> send(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = me(a);
    var c = conv(id, u);
    String body = str(in.get("body"));
    if (body.isEmpty()) throw bad("Write a message first");
    if (body.length() > 4000) throw bad("That message is too long");
    long other = ((Number) c.get(has(u, "STUDENT") ? "teacher_id" : "student_id")).longValue();
    if (!"ACTIVE".equals(userRow(other).get("status"))
        || !"ACTIVE".equals(userRow(uid(u)).get("status")))
      throw bad("This conversation is read-only because an account is inactive");
    if (!teaches(
        ((Number) c.get("teacher_id")).longValue(), ((Number) c.get("student_id")).longValue()))
      throw bad("You are no longer connected with this person");
    db.update(
        "insert into conv_messages(conversation_id,sender_id,body) values(?,?,?)",
        id,
        uid(u),
        body);
    return messages(a, id);
  }
}
