package dev.satacademy.demo;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Remembers which one-time tips and tours a person has seen, per account instead of per browser.
 */
@RestController
@RequestMapping("/api/flags")
public class FlagsApi {
  private static final Pattern NAME = Pattern.compile("[a-z0-9-]{1,40}");

  private final JdbcTemplate db;
  private final AuthService auth;

  public FlagsApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  @GetMapping
  List<String> mine(@RequestHeader(value = "Authorization", required = false) String authz) {
    return db.queryForList(
        "select flag from user_flags where user_id=?", String.class, userId(authz));
  }

  @PutMapping("/{name}")
  Map<String, Object> set(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable String name) {
    if (!NAME.matcher(name).matches())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown flag");
    JdbcUpsert.write(db, "user_flags(user_id, flag)", "user_id, flag", "?, ?", userId(authz), name);
    return Map.of("saved", true);
  }

  private long userId(String authz) {
    return ((Number) auth.require(authz).get("id")).longValue();
  }
}
