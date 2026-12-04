package dev.satacademy.demo;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Lets a phone, tablet or browser register to receive push notifications. */
@RestController
@RequestMapping("/api/notify")
public class PushApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final WebPush push;
  private final PushNotifier notifier;

  public PushApi(JdbcTemplate db, AuthService auth, WebPush push, PushNotifier notifier) {
    this.db = db;
    this.auth = auth;
    this.push = push;
    this.notifier = notifier;
  }

  private static long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  /** The key the browser needs to subscribe, and how many devices this person already has. */
  @GetMapping("/push-key")
  Map<String, Object> key(@RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    Integer n =
        db.queryForObject(
            "select count(*) from push_subscriptions where user_id=?", Integer.class, uid(u));
    return Map.of("publicKey", push.publicKey(), "devices", n == null ? 0 : n);
  }

  @PostMapping("/push-subscribe")
  Map<String, Object> subscribe(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestHeader(value = "User-Agent", required = false) String agent,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    String endpoint = String.valueOf(in.get("endpoint"));
    String p256dh = "", authKey = "";
    if (in.get("keys") instanceof Map<?, ?> k) {
      p256dh = String.valueOf(k.get("p256dh"));
      authKey = String.valueOf(k.get("auth"));
    }
    if (!push.acceptableEndpoint(endpoint) || p256dh.length() < 60 || authKey.length() < 10)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "This device cannot receive notifications");
    // One device belongs to one person: signing in as someone else on the same browser moves it.
    db.update("delete from push_subscriptions where endpoint=?", endpoint);
    db.update(
        "insert into push_subscriptions(user_id,endpoint,p256dh,auth,user_agent) values(?,?,?,?,?)",
        uid(u),
        endpoint,
        p256dh,
        authKey,
        agent == null ? "" : agent.substring(0, Math.min(agent.length(), 300)));
    return Map.of("ok", true);
  }

  @PostMapping("/push-unsubscribe")
  Map<String, Object> unsubscribe(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    db.update(
        "delete from push_subscriptions where endpoint=? and user_id=?",
        String.valueOf(in.get("endpoint")),
        uid(u));
    return Map.of("ok", true);
  }

  /** Sends a test notification to all of this person's devices. */
  @PostMapping("/push-test")
  Map<String, Object> test(@RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    int sent =
        notifier.sendTo(
            uid(u),
            "Sample Prep Demo",
            "Notifications are on for this device.",
            "/",
            "test",
            "high");
    return Map.of("sent", sent);
  }
}
