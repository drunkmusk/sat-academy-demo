package dev.satacademy.demo;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * The free practice test on the website. A visitor leaves an email, gets a limited student account
 * (role STUDENT,TRIAL) with access to that one test, and takes it in the normal test player; the
 * normal results page then shows the score and the explanations. The emails are kept for the team.
 */
@RestController
@RequestMapping("/api/trial")
public class TrialApi {
  public static final String ROLE = "TRIAL";

  private final JdbcTemplate db;
  private final AuthService auth;

  @Value("${app.demo-hosted:false}")
  private boolean demoHosted;

  @Value("${app.trial.test-name:Demo Practice Test 1}")
  private String testName;

  public TrialApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  public static boolean isTrial(Map<String, Object> user) {
    return user.get("roles") instanceof List<?> r && r.contains(ROLE);
  }

  private long testId() {
    var ids =
        db.queryForList(
            "select id from pt_tests where lower(name)=lower(?) and package_no=1 order by id",
            Long.class,
            testName);
    if (ids.isEmpty())
      throw new ResponseStatusException(
          HttpStatus.NOT_FOUND, "The free test is not available right now.");
    return ids.get(0);
  }

  private static String nameFrom(String email) {
    String local = email.substring(0, email.indexOf('@')).replaceAll("[^A-Za-z0-9]+", " ").trim();
    if (local.length() < 2) return "Guest";
    return local.substring(0, 1).toUpperCase(Locale.ROOT) + local.substring(1);
  }

  /** What the free-test page needs to know about the current visitor. */
  @GetMapping("/me")
  Map<String, Object> me(@RequestHeader(value = "Authorization", required = false) String a) {
    var user = auth.require(a);
    var out = new LinkedHashMap<String, Object>();
    out.put("trial", isTrial(user));
    out.put("id", user.get("id"));
    out.put("name", user.get("name"));
    if (isTrial(user)) {
      out.put("email", user.get("email"));
      out.put("testId", testId());
    }
    return out;
  }

  @Transactional
  @PostMapping("/start")
  ResponseEntity<Map<String, Object>> start(@RequestBody Map<String, Object> in) {
    String email = Objects.toString(in.get("email"), "").trim().toLowerCase(Locale.ROOT);
    if (email.length() > 200 || !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}"))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Please enter a valid email address");
    String phone = Objects.toString(in.get("phone"), "").trim();
    if (!phone.isEmpty() && !phone.matches("\\+?[0-9 ()\\-]{7,20}"))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Phone number looks incorrect. Example: +1 555 010 1234");
    boolean marketing = Boolean.TRUE.equals(in.get("marketing"));
    long test = testId();
    if (demoHosted && !email.endsWith(".test"))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "In this demo, use a made-up address ending in .test, for example visitor@example.test");
    var rows = db.queryForList("select id,roles,status from users where lower(email)=?", email);
    long uid;
    if (rows.isEmpty()) {
      db.update(
          "insert into users(email,password_hash,name,roles,language,must_change_password,activated) values(?,?,?,?,?,false,true)",
          email,
          auth.hash(UUID.randomUUID() + UUID.randomUUID().toString()),
          nameFrom(email),
          "STUDENT," + ROLE,
          "EN");
      uid = db.queryForObject("select id from users where lower(email)=?", Long.class, email);
    } else {
      var r = rows.get(0);
      uid = ((Number) r.get("ID")).longValue();
      if (!Objects.toString(r.get("ROLES"), "").contains(ROLE))
        throw new ResponseStatusException(
            HttpStatus.CONFLICT, "This email already has an account. Please log in instead.");
      if (!"ACTIVE".equals(r.get("STATUS")))
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This email cannot be used.");
    }
    int has =
        db.queryForObject("select count(*) from trial_leads where user_id=?", Integer.class, uid);
    if (has == 0)
      db.update(
          "insert into trial_leads(email,user_id,marketing) values(?,?,?)", email, uid, marketing);
    else if (marketing) db.update("update trial_leads set marketing=true where user_id=?", uid);
    if (!phone.isEmpty()) db.update("update trial_leads set phone=? where user_id=?", phone, uid);
    if (db.update(
            "update access_grants set status='APPROVED',decided_at=current_timestamp where user_id=? and kind='TEST' and ref_id=?",
            uid,
            test)
        == 0)
      db.update(
          "insert into access_grants(user_id,kind,ref_id,status,decided_at) values(?,'TEST',?,'APPROVED',current_timestamp)",
          uid,
          test);
    var row = db.queryForMap("select * from users where id=?", uid);
    var user = new LinkedHashMap<String, Object>();
    user.put("id", uid);
    user.put("email", row.get("EMAIL"));
    user.put("name", row.get("NAME"));
    user.put("roles", List.of(Objects.toString(row.get("ROLES")).split(",")));
    user.put("language", row.get("LANGUAGE"));
    user.put("status", row.get("STATUS"));
    var started = auth.startSession(user);
    var body = new LinkedHashMap<String, Object>(started.getBody());
    body.put("testId", test);
    return ResponseEntity.ok().headers(started.getHeaders()).body(body);
  }

  /** Admin: the emails collected so far. */
  @GetMapping("/leads")
  List<Map<String, Object>> leads(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    if (!(u.get("roles") instanceof List<?> r && r.contains("ADMIN")))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Admins only");
    return db.queryForList(
        "select l.email, l.phone, l.marketing, l.created_at, (select count(*) from pt_attempts t where t.user_id=l.user_id and t.status='COMPLETED') finished from trial_leads l order by l.created_at desc");
  }
}
