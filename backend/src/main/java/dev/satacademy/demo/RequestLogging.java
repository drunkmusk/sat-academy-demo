package dev.satacademy.demo;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

/**
 * Request metrics use controller route templates. Bodies, URLs with IDs, and client headers stay
 * out.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class RequestLogging extends OncePerRequestFilter {
  private static final Logger access = LoggerFactory.getLogger("access");
  private static final Set<String> SAFE = Set.of("GET", "HEAD", "OPTIONS");
  private static final Set<String> CHATTY =
      Set.of(
          "/api/chat/updates",
          "/api/chat/unread",
          "/api/chat/rooms",
          "/api/chat/rooms/{id}/messages",
          "/api/auth/session",
          "/api/pt/attempts/{id}/answers",
          "/api/log/client");
  private static final long SLOW_MS = 800;

  private final SessionManager sessions;
  private final AuditLog audit;

  public RequestLogging(SessionManager sessions, AuditLog audit) {
    this.sessions = sessions;
    this.audit = audit;
  }

  @Override
  protected boolean shouldNotFilter(HttpServletRequest req) {
    return !req.getRequestURI().startsWith("/api/");
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    long started = System.nanoTime();
    String id = UUID.randomUUID().toString();
    MDC.put("requestId", id);
    res.setHeader("X-Request-Id", id);
    try {
      chain.doFilter(req, res);
    } finally {
      try {
        record(req, res.getStatus(), (System.nanoTime() - started) / 1_000_000L);
      } finally {
        MDC.remove("requestId");
      }
    }
  }

  private void record(HttpServletRequest req, int status, long durationMs) {
    Object matched = req.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
    String route =
        matched == null || matched.toString().equals("/**")
            ? "/api/{unmatched}"
            : matched.toString();
    // Keep every slow request and server error. Sample only successful, high-frequency routes.
    boolean sample =
        !CHATTY.contains(route)
            || java.util.concurrent.ThreadLocalRandom.current().nextInt(20) == 0;
    if (status >= 400 || durationMs >= SLOW_MS || sample) {
      var entry =
          status >= 500
              ? access.atError()
              : status == 429 || durationMs >= SLOW_MS ? access.atWarn() : access.atInfo();
      entry
          .addKeyValue("event", "api_request")
          .addKeyValue("route", route)
          .addKeyValue("method", req.getMethod())
          .addKeyValue("status", status)
          .addKeyValue("duration_ms", durationMs)
          .addKeyValue(
              "sample_rate",
              status < 400 && durationMs < SLOW_MS && CHATTY.contains(route) ? 0.05 : 1)
          .log("API request");
    }
    if (status < 400 && !SAFE.contains(req.getMethod()) && !CHATTY.contains(route)) {
      var session = sessions.peek(sessions.tokenFrom(req, req.getHeader("Authorization")));
      session.ifPresent(
          actor -> audit.recordFor(actor.userId(), "CHANGE", req.getMethod() + " " + route));
    }
  }
}
