package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Who is signed in, and what they may do. Every controller asks this class instead of reading
 * sessions itself.
 */
@Service
public class AuthService {
  private final JdbcTemplate db;
  private final SessionManager sessions;
  private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
  private final String dummyHash = passwords.encode(UUID.randomUUID().toString());

  public AuthService(JdbcTemplate db, SessionManager sessions) {
    this.db = db;
    this.sessions = sessions;
  }

  /** Creates the session for an authenticated user and builds the response carrying the cookie. */
  ResponseEntity<Map<String, Object>> startSession(Map<String, Object> user) {
    // Students may have only one active session: signing in here ends every other session of this
    // account.
    long me = ((Number) user.get("id")).longValue();
    if (isStudent(user)) sessions.endAll(me, true);
    String id = sessions.create(user);
    db.update("update users set last_login_at=current_timestamp where id=?", me);
    var body = new LinkedHashMap<String, Object>();
    body.put("token", sessions.bearerAllowed() ? id : "session");
    body.put("user", user);
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, sessions.issueCookie(id).toString())
        .body(body);
  }

  /**
   * After a password change: every other device is signed out and this one continues with a fresh
   * session id.
   */
  ResponseEntity<Map<String, Object>> rotateSession(Map<String, Object> user) {
    sessions.endAll(((Number) user.get("id")).longValue(), false);
    String id = sessions.create(user);
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, sessions.issueCookie(id).toString())
        .body(Map.of("changed", true));
  }

  Map<String, Object> loginInner(Map<String, String> input) {
    var users =
        db.query(
            "select * from users where lower(email)=lower(?)",
            (rs, n) ->
                Map.<String, Object>of(
                    "id",
                    rs.getLong("id"),
                    "email",
                    rs.getString("email"),
                    "hash",
                    rs.getString("password_hash"),
                    "name",
                    rs.getString("name"),
                    "roles",
                    List.of(rs.getString("roles").split(",")),
                    "language",
                    rs.getString("language"),
                    "status",
                    rs.getString("status")),
            Objects.toString(input.get("email"), "").trim());
    String rawPassword = Objects.toString(input.get("password"), "");
    if (rawPassword.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72
        || !passwords.matches(
            rawPassword, users.isEmpty() ? dummyHash : (String) users.get(0).get("hash"))
        || users.isEmpty())
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Incorrect email or password");
    if (!users.isEmpty()) {
      var act =
          db.queryForObject(
              "select activated from users where id=?", Boolean.class, users.get(0).get("id"));
      if (!Boolean.TRUE.equals(act))
        throw new ResponseStatusException(
            HttpStatus.FORBIDDEN,
            "Your account is not activated yet. Open the invitation email and use “I have an invitation code”.");
    }
    if (!"ACTIVE".equals(users.get(0).get("status")))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This account is inactive. Please contact your administrator.");
    var user = new LinkedHashMap<>(users.get(0));
    user.remove("hash");
    return user;
  }

  /** Ends every session of a user (used when an account is deactivated or its roles change). */
  void dropSessions(long userId) {
    sessions.endAll(userId, false);
  }

  /** Keeps live sessions in step with profile edits. */
  void patchSessions(long userId, String name, String language) {
    sessions.patchProfile(userId, name, language);
  }

  String hash(String raw) {
    return passwords.encode(raw);
  }

  boolean passwordMatches(String raw, String hash) {
    return passwords.matches(raw, hash);
  }

  /**
   * The signed-in user of the current request, or 401. The parameter is only used by command-line
   * tools in development; browsers authenticate with the cookie.
   */
  Map<String, Object> require(String authorization) {
    var attrs =
        (org.springframework.web.context.request.ServletRequestAttributes)
            org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
    String token = sessions.tokenFrom(attrs == null ? null : attrs.getRequest(), authorization);
    var session = sessions.resolve(token);
    if (session.isPresent()) return session.get().user();
    if (sessions.wasReplaced(token))
      throw new ResponseStatusException(
          HttpStatus.UNAUTHORIZED,
          "You were signed out because your account was opened on another device.");
    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please log in");
  }

  /** Same as {@link #require} but only for admins and teachers; students get 403. */
  Map<String, Object> requireStaff(String authorization) {
    var user = require(authorization);
    if (!StaffScope.staff(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This action is for teachers and admins");
    return user;
  }

  boolean isStudent(Map<String, Object> user) {
    return ((List<?>) user.get("roles")).contains("STUDENT");
  }
}
