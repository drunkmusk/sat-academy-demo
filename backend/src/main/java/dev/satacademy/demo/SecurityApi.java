package dev.satacademy.demo;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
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

  public SecurityApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  @GetMapping("/events")
  List<Map<String, Object>> events(
      @RequestHeader(value = "Authorization", required = false) String a) {
    if (!((List<?>) auth.require(a).get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Admins only");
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
