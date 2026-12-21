package dev.satacademy.demo;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * The front door of the API. Every request passes these checks before any controller code runs:
 * crawler refusal, flood control, cross-site-request-forgery protection and the question-reading
 * limits.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public class ApiGuard extends OncePerRequestFilter {
  private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

  /** Anything that takes a password, code or token: slow enough that guessing is pointless. */
  private static final Set<String> SENSITIVE =
      Set.of(
          "/api/auth/login",
          "/api/auth/google",
          "/api/trial/start",
          "/api/acc/password/forgot",
          "/api/acc/password/reset",
          "/api/acc/activate",
          "/api/acc/activate/check");

  private static final Set<String> LEGACY =
      Set.of(
          "messages",
          "chats",
          "attendance",
          "payments",
          "groups",
          "students",
          "schedule",
          "assignments",
          "files");
  private static final Set<String> OPTIONAL_MODULES =
      Set.of("books", "book-folders", "recordings", "chat", "hw", "att", "fin", "pay", "notify");

  /**
   * Files a page loads in many pieces (book and video ranges, covers, question images). A signed-in
   * reader gets a separate, larger allowance for them, so that scrolling a book never stops
   * halfway.
   */
  static final Pattern MEDIA =
      Pattern.compile(
          "^/api/(books/\\d+/(file|cover|pages/\\d+)|recordings/\\d+/(file|poster)|tests/questions/\\d+/asset/[a-zA-Z0-9-]+)$");

  private final RateLimiter media = new RateLimiter(3000, 60_000);
  private final SessionManager sessions;
  private final AntiScrape antiScrape;
  private final Set<String> allowedOrigins;
  private final boolean trustProxy;
  private final byte[] originSecret;
  private final boolean publicMode;
  private final boolean testsOnly;
  private final RateLimiter telemetry = new RateLimiter(10, 60_000);
  private final RateLimiter publicSecurityEvents = new RateLimiter(60, 60_000);

  /**
   * Per signed-in session (so a whole classroom behind one school address is not throttled
   * together) and per address (flood protection).
   */
  private final RateLimiter perSession;

  private final RateLimiter perAddress = new RateLimiter(3000, 60_000);
  private final RateLimiter sensitive = new RateLimiter(20, 60_000);
  private final RateLimiter cohortLogin = new RateLimiter(60, 60_000);

  public ApiGuard(
      SessionManager sessions,
      AntiScrape antiScrape,
      @Value("${app.allowed-origins:http://localhost:3000,http://127.0.0.1:3000}") String origins,
      @Value("${app.trust-proxy:false}") boolean trustProxy,
      @Value("${app.origin-secret:}") String originSecret,
      @Value("${app.public-mode:false}") boolean publicMode,
      @Value("${app.features.tests-only:false}") boolean testsOnly,
      @Value("${app.rate-limit.per-minute:600}") int perMinute) {
    this.sessions = sessions;
    this.antiScrape = antiScrape;
    this.allowedOrigins =
        Set.copyOf(
            Arrays.stream(origins.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList());
    this.trustProxy = trustProxy;
    this.originSecret = originSecret.getBytes(StandardCharsets.UTF_8);
    this.publicMode = publicMode;
    this.testsOnly = testsOnly;
    this.perSession = new RateLimiter(perMinute, 60_000);
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest req) {
    return !req.getRequestURI().startsWith("/api/");
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    String path = req.getRequestURI();
    if ((originSecret.length > 0
            && !MessageDigest.isEqual(
                originSecret,
                java.util.Objects.toString(req.getHeader("X-SAT-Origin-Key"), "")
                    .getBytes(StandardCharsets.UTF_8)))
        || path.indexOf(';') >= 0
        || path.indexOf('%') >= 0
        || disabled(path)) {
      deny(req, res, 404, "Not found", 0);
      return;
    }
    if ("OPTIONS".equals(req.getMethod())) {
      chain.doFilter(req, res);
      return;
    }
    String ip = clientIp(req), header = req.getHeader("Authorization");
    String token = sessions.tokenFrom(req, header);
    boolean toolRequest =
        sessions.bearerAllowed()
            && header != null
            && header.startsWith("Bearer "); // local import scripts only

    var session = sessions.peek(token);
    String who = session.isPresent() ? "session:" + SessionManager.fingerprint(token) : "ip:" + ip;
    boolean mediaRead =
        session.isPresent()
            && SAFE_METHODS.contains(req.getMethod())
            && MEDIA.matcher(path).matches();
    if (mediaRead
        ? !media.tryAcquire(who)
        : !perAddress.tryAcquire(ip) || !perSession.tryAcquire(who)) {
      deny(
          req,
          res,
          429,
          "Too many requests. Please slow down.",
          (mediaRead ? media : perSession).retryAfterSeconds(who));
      return;
    }
    if (!toolRequest && AntiScrape.isAutomation(req.getHeader("User-Agent"))) {
      if (publicSecurityEvents.tryAcquire("bot"))
        antiScrape.record(null, "BOT_BLOCKED", "Unrecognized client", ip);
      deny(req, res, 403, "Automated access is not allowed.", 0);
      return;
    }
    if (path.equals("/api/log/client") && !telemetry.tryAcquire(who)) {
      deny(req, res, 429, "Please wait before sending another report.", 60);
      return;
    }
    RateLimiter sensitivePolicy = path.equals("/api/auth/login") ? cohortLogin : sensitive;
    if (SENSITIVE.contains(path) && !sensitivePolicy.tryAcquire(ip + path)) {
      deny(
          req,
          res,
          429,
          "Too many attempts. Please wait a minute.",
          sensitive.retryAfterSeconds(ip + path));
      return;
    }

    // This endpoint accepts a separately scoped release credential, never browser session cookies.
    boolean contentJob = path.equals("/api/ops/content");
    if (!SAFE_METHODS.contains(req.getMethod())
        && !toolRequest
        && !contentJob
        && !sameSiteRequest(req)) {
      if (publicSecurityEvents.tryAcquire("csrf"))
        antiScrape.record(null, "CSRF_BLOCKED", "Request origin or CSRF marker was rejected", ip);
      deny(req, res, 403, "Request rejected.", 0);
      return;
    }

    if ("GET".equals(req.getMethod()) && AntiScrape.CONTENT_READ.matcher(path).matches()) {
      if (session.isPresent()) {
        var roles = (java.util.List<?>) session.get().user().get("roles");
        var verdict =
            antiScrape.onContentRead(
                session.get().userId(),
                roles.contains("ADMIN"),
                roles.contains("TEACHER"),
                path,
                ip);
        if (verdict == AntiScrape.Verdict.LOCKED) {
          deny(
              req,
              res,
              429,
              "Unusual activity detected. This account is paused for a few minutes.",
              900);
          return;
        }
        if (verdict == AntiScrape.Verdict.SLOW_DOWN) {
          deny(req, res, 429, "You are opening questions too fast. Please slow down.", 30);
          return;
        }
      }
    }
    chain.doFilter(req, res);
  }

  /**
   * A cross-site page cannot add our custom header (the browser would first ask us, and we only
   * allow our own origins).
   */
  private boolean sameSiteRequest(HttpServletRequest req) {
    if (!"SATAcademy".equals(req.getHeader("X-Requested-With"))) return false;
    String origin = req.getHeader("Origin");
    return origin == null ? !publicMode : allowedOrigins.contains(origin);
  }

  private String clientIp(HttpServletRequest req) {
    if (trustProxy && originSecret.length > 0) {
      String f = req.getHeader("X-SAT-Client-IP");
      if (f != null && !f.isBlank()) return f.split(",")[0].trim();
    }
    return req.getRemoteAddr();
  }

  private boolean disabled(String path) {
    String module = path.substring(5).split("/", 2)[0];
    if (publicMode && LEGACY.contains(module)) return true;
    if (!testsOnly) return false;
    return OPTIONAL_MODULES.contains(module)
        || path.startsWith("/api/acc/books/")
        || path.startsWith("/api/acc/conversations")
        || path.startsWith("/api/acc/student-groups")
        || path.endsWith("/card");
  }

  private void deny(
      HttpServletRequest req, HttpServletResponse res, int status, String message, long retryAfter)
      throws IOException {
    String origin = req.getHeader("Origin");
    if (origin != null && allowedOrigins.contains(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    res.setStatus(status);
    if (retryAfter > 0) res.setHeader("Retry-After", String.valueOf(retryAfter));
    res.setContentType("application/json");
    res.getWriter().write("{\"status\":" + status + ",\"message\":\"" + message + "\"}");
  }
}
