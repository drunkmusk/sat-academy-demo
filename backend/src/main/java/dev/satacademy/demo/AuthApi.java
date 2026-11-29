package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.HttpServletRequest;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Sign-in, sign-out and the key for sealed content. */
@RestController
@RequestMapping("/api")
public class AuthApi {
  private final AuthService auth;
  private final SessionManager sessions;
  private final AuditLog audit;

  public AuthApi(AuthService auth, SessionManager sessions, AuditLog audit) {
    this.audit = audit;
    this.auth = auth;
    this.sessions = sessions;
  }

  private record LoginFailure(long firstMiss, int count, long lockedUntil) {}

  private final Map<String, LoginFailure> loginFails = new ConcurrentHashMap<>();

  /**
   * Signs in with email and password. The session id travels only in an HttpOnly cookie; the body
   * never contains it (except for local command-line tools).
   */
  @PostMapping("/auth/login")
  ResponseEntity<Map<String, Object>> login(@RequestBody Map<String, String> input) {
    String key =
        java.util.Objects.toString(input.get("email"), "")
            .trim()
            .toLowerCase(java.util.Locale.ROOT);
    if (key.isEmpty() || key.length() > 200)
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Incorrect email or password");
    long now = System.currentTimeMillis();
    var fail = loginFails.get(key);
    if (fail != null && fail.lockedUntil() > now)
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS,
          "Too many attempts. Please wait a few minutes or reset your password.");
    try {
      var user = auth.loginInner(input);
      loginFails.remove(key);
      audit.recordFor(((Number) user.get("id")).longValue(), "LOGIN_OK", "password");
      return auth.startSession(user);
    } catch (ResponseStatusException e) {
      audit.record("LOGIN_FAILED", "status=" + e.getStatusCode().value());
      if (e.getStatusCode() == HttpStatus.UNAUTHORIZED) {
        if (loginFails.size() > 5_000) {
          loginFails
              .values()
              .removeIf(
                  entry -> now - entry.firstMiss() >= 5 * 60_000 && entry.lockedUntil() <= now);
        }
        loginFails.compute(
            key,
            (ignored, entry) -> {
              if (entry != null && entry.lockedUntil() > now) return entry;
              if (entry == null || now - entry.firstMiss() >= 5 * 60_000 || entry.lockedUntil() > 0)
                return new LoginFailure(now, 1, 0);
              int misses = entry.count() + 1;
              return new LoginFailure(
                  entry.firstMiss(), misses, misses >= 5 ? now + 5 * 60_000 : 0);
            });
      }
      throw e;
    }
  }

  /**
   * Cheap "am I signed in?" check for the landing page: always answers 200, so signed-out visitors
   * see no error.
   */
  @GetMapping("/auth/session")
  Map<String, Object> session(
      HttpServletRequest req,
      @RequestHeader(value = "Authorization", required = false) String authz) {
    return Map.of("signedIn", sessions.resolve(sessions.tokenFrom(req, authz)).isPresent());
  }

  @PostMapping("/auth/logout")
  ResponseEntity<Map<String, Object>> logout(
      HttpServletRequest req,
      @RequestHeader(value = "Authorization", required = false) String authz) {
    audit.record("LOGOUT", "");
    sessions.end(sessions.tokenFrom(req, authz));
    return ResponseEntity.ok()
        .header(HttpHeaders.SET_COOKIE, sessions.clearCookie().toString())
        .body(Map.of("signedOut", true));
  }

  /**
   * The key the browser uses to open sealed question content (see PayloadEncryption). Exists only
   * for this session.
   */
  @GetMapping("/auth/payload-key")
  Map<String, Object> payloadKey(
      HttpServletRequest req,
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var s =
        sessions
            .resolve(sessions.tokenFrom(req, authz))
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Please log in"));
    return Map.of("key", java.util.Base64.getEncoder().encodeToString(s.payloadKey()));
  }
}
