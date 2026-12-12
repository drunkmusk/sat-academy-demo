package dev.satacademy.demo;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** The security audit log for admins: blocked bots, scraping suspicions, rejected sign-ins. */
@RestController
@RequestMapping("/api/security")
public class SecurityApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final AntiScrape guard;

  public SecurityApi(JdbcTemplate db, AuthService auth, AntiScrape guard) {
    this.db = db;
    this.auth = auth;
    this.guard = guard;
  }

  private Map<String, Object> admin(String a) {
    var user = auth.require(a);
    if (!((List<?>) user.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Admins only");
    return user;
  }

  /** Accounts whose question reads are paused by the scraping guard right now. */
  @GetMapping("/paused")
  List<Map<String, Object>> paused(
      @RequestHeader(value = "Authorization", required = false) String a) {
    admin(a);
    var out = new java.util.ArrayList<Map<String, Object>>();
    guard
        .paused()
        .forEach(
            (id, ms) -> {
              var u = db.queryForList("select name,email from users where id=?", id);
              Map<String, Object> m = new java.util.LinkedHashMap<>();
              m.put("userId", id);
              m.put("name", u.isEmpty() ? "Account " + id : u.get(0).get("NAME"));
              m.put("email", u.isEmpty() ? "" : u.get(0).get("EMAIL"));
              m.put("secondsLeft", Math.max(1, ms / 1000));
              out.add(m);
            });
    return out;
  }

  /** An admin lifts a pause. The action is written to the audit log with the admin's name. */
  @PostMapping("/unblock")
  Map<String, Object> unblock(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var admin = admin(a);
    if (!(in.get("userId") instanceof Number n))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose an account");
    long id = n.longValue();
    boolean was = guard.unlock(id);
    guard.record(id, "SCRAPING_UNBLOCK", "Unblocked by " + admin.get("name"), "");
    return Map.of("unblocked", was);
  }

  @GetMapping("/events")
  List<Map<String, Object>> events(
      @RequestHeader(value = "Authorization", required = false) String a) {
    admin(a);
    return db.query(
        "select e.id,e.at,e.kind,e.detail,e.ip,u.name user_name from security_events e left join users u on u.id=e.user_id order by e.id desc limit 200",
        (rs, n) -> {
          Map<String, Object> m = new java.util.LinkedHashMap<>();
          m.put("id", rs.getLong("id"));
          m.put("at", rs.getTimestamp("at").toInstant().toString());
          m.put("kind", rs.getString("kind"));
          m.put("detail", rs.getString("detail"));
          m.put("ip", rs.getString("ip"));
          m.put("user", rs.getString("user_name"));
          return m;
        });
  }
}
