package dev.satacademy.demo;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

/**
 * Server-side sessions identified by an unguessable random id kept in an HttpOnly cookie.
 *
 * <p>Why not JWT: a JWT cannot be revoked before it expires, so "sign out everywhere", "deactivate
 * account" and "this student signed in on another device" would not work. An opaque id looked up on
 * the server can be ended instantly, and JavaScript on the page (including injected scripts) can
 * never read it because the cookie is HttpOnly.
 *
 * <p>Only a SHA-256 hash of the id is kept in memory, so a heap dump or log line never contains a
 * usable session id.
 */
@Component
public class SessionManager {
  public static final String COOKIE = "sid";

  /** One signed-in browser. {@code user} is the public profile shown to the client. */
  public static final class Session {
    final Map<String, Object> user;
    final long createdAt;
    volatile long lastSeen;

    /** Per-session key used to encrypt question content in transit (see {@link PayloadCrypto}). */
    final byte[] payloadKey;

    Session(Map<String, Object> user, long now, byte[] payloadKey) {
      this.user = user;
      this.createdAt = now;
      this.lastSeen = now;
      this.payloadKey = payloadKey;
    }

    public Map<String, Object> user() {
      return user;
    }

    public byte[] payloadKey() {
      return payloadKey;
    }

    public long userId() {
      return ((Number) user.get("id")).longValue();
    }
  }

  private final SecureRandom random = new SecureRandom();
  private final Map<String, Session> sessions = new ConcurrentHashMap<>();

  /**
   * Session ids that were ended because the same student signed in elsewhere, so the old device can
   * be told why.
   */
  private final Map<String, Boolean> replaced = new ConcurrentHashMap<>();

  private final Duration idleTimeout;
  private final Duration absoluteTimeout;
  private final boolean secureCookie;
  private final String sameSite;
  private final boolean allowBearer;

  public SessionManager(
      @Value("${app.session.idle-minutes:480}") long idleMinutes,
      @Value("${app.session.max-hours:24}") long maxHours,
      @Value("${app.cookie-secure:false}") boolean secureCookie,
      @Value("${app.cookie-samesite:Lax}") String sameSite,
      @Value("${app.allow-bearer:false}") boolean allowBearer) {
    this.idleTimeout = Duration.ofMinutes(idleMinutes);
    this.absoluteTimeout = Duration.ofHours(maxHours);
    this.secureCookie = secureCookie;
    this.sameSite = sameSite;
    this.allowBearer = allowBearer;
  }

  /**
   * True when command-line tools may authenticate with an Authorization header (development only;
   * browsers always use the cookie).
   */
  public boolean bearerAllowed() {
    return allowBearer;
  }

  public String create(Map<String, Object> user) {
    byte[] raw = new byte[32];
    random.nextBytes(raw);
    String id = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    byte[] key = new byte[32];
    random.nextBytes(key);
    sessions.put(fingerprint(id), new Session(user, System.currentTimeMillis(), key));
    return id;
  }

  /**
   * The live session for this id, extending its idle timer; empty when unknown, idle too long or
   * past its absolute lifetime.
   */
  public Optional<Session> resolve(String id) {
    return lookup(id, true);
  }

  Optional<Session> peek(String id) {
    return lookup(id, false);
  }

  private Optional<Session> lookup(String id, boolean touch) {
    if (id == null || id.isBlank() || id.length() > 128) return Optional.empty();
    String h = fingerprint(id);
    Session s = sessions.get(h);
    if (s == null) return Optional.empty();
    long now = System.currentTimeMillis();
    if (expired(s, now)) {
      sessions.remove(h, s);
      return Optional.empty();
    }
    if (touch) s.lastSeen = now;
    return Optional.of(s);
  }

  private boolean expired(Session session, long now) {
    return now - session.lastSeen > idleTimeout.toMillis()
        || now - session.createdAt > absoluteTimeout.toMillis();
  }

  @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 300_000)
  void removeExpired() {
    long now = System.currentTimeMillis();
    sessions.values().removeIf(session -> expired(session, now));
  }

  public boolean wasReplaced(String id) {
    return id != null && replaced.containsKey(fingerprint(id));
  }

  public void end(String id) {
    if (id != null) sessions.remove(fingerprint(id));
  }

  /**
   * Ends every session of a user. With {@code remember}, the old devices are told the account was
   * opened elsewhere.
   */
  public void endAll(long userId, boolean remember) {
    if (replaced.size() > 5000) replaced.clear();
    sessions
        .entrySet()
        .removeIf(
            e -> {
              boolean same = e.getValue().userId() == userId;
              if (same && remember) replaced.put(e.getKey(), true);
              return same;
            });
  }

  /** Keeps live sessions in step with profile edits. */
  public void patchProfile(long userId, String name, String language) {
    sessions
        .values()
        .forEach(
            s -> {
              if (s.userId() == userId) {
                s.user.put("name", name);
                s.user.put("language", language);
              }
            });
  }

  /** Reads the session id from the cookie, or (development only) from a Bearer header. */
  public String tokenFrom(HttpServletRequest req, String authorizationHeader) {
    if (req != null && req.getCookies() != null) {
      for (Cookie c : req.getCookies()) if (COOKIE.equals(c.getName())) return c.getValue();
    }
    if (allowBearer && authorizationHeader != null && authorizationHeader.startsWith("Bearer "))
      return authorizationHeader.substring(7);
    return "";
  }

  public ResponseCookie issueCookie(String id) {
    return ResponseCookie.from(COOKIE, id)
        .httpOnly(true)
        .secure(secureCookie)
        .sameSite(sameSite)
        .path("/")
        .maxAge(absoluteTimeout)
        .build();
  }

  public ResponseCookie clearCookie() {
    return ResponseCookie.from(COOKIE, "")
        .httpOnly(true)
        .secure(secureCookie)
        .sameSite(sameSite)
        .path("/")
        .maxAge(0)
        .build();
  }

  static String fingerprint(String id) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8)));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }
}
