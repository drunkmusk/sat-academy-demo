package dev.satacademy.demo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;

/**
 * The record of who did what: sign-ins, password changes, payments, access decisions, imports,
 * deletions. Written to logs/audit.json (kept a year) with the request id, user id and address of
 * the request that caused it.
 */
@Component
public class AuditLog {
  private static final Logger audit = LoggerFactory.getLogger("audit");

  /** Records one action. {@code detail} must not contain passwords, tokens or card numbers. */
  public void record(String action, String detail) {
    MDC.put("action", action);
    try {
      audit
          .atInfo()
          .addKeyValue("event", "audit_action")
          .addKeyValue("action", action)
          .log("{}", detail == null ? "" : detail);
    } finally {
      MDC.remove("action");
    }
  }

  /**
   * Records an action for a user that is not the current request's user (for example a failed
   * sign-in).
   */
  public void recordFor(Long userId, String action, String detail) {
    String previous = MDC.get("userId");
    if (userId != null) MDC.put("userId", String.valueOf(userId));
    try {
      record(action, detail);
    } finally {
      if (previous == null) MDC.remove("userId");
      else MDC.put("userId", previous);
    }
  }
}
