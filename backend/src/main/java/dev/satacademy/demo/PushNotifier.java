package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Sends a push notification to a person's phones and tablets for each new chat message, assignment,
 * "marked done" and practice-test result (all of these travel as chat messages) when:
 *
 * <ul>
 *   <li>they have switched push on for that kind of event (Account, Notifications), and
 *   <li>they are not looking at the app right now (the open app already shows a pop-up); the app
 *       reports presence while it is open.
 * </ul>
 *
 * Runs every few seconds and remembers how far it got, so nothing is sent twice and old messages
 * are never pushed when the server starts.
 */
@Component
public class PushNotifier {
  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(PushNotifier.class);

  @Value("${app.features.tests-only:false}")
  private boolean testsOnly;

  private final JdbcTemplate db;
  private final NotificationPrefs prefs;
  private final WebPush push;
  private final ObjectMapper json = new ObjectMapper();

  /** Someone who used the app in the last this-many seconds sees the in-app pop-up instead. */
  @Value("${app.push.active-seconds:12}")
  private int activeSeconds;

  public PushNotifier(JdbcTemplate db, NotificationPrefs prefs, WebPush push) {
    this.db = db;
    this.prefs = prefs;
    this.push = push;
  }

  @Scheduled(fixedDelayString = "${app.push.check-ms:3000}", initialDelay = 15000)
  public void tick() {
    if (testsOnly) return;
    try {
      run();
    } catch (Exception e) {
      log.atError()
          .addKeyValue("event", "push_job_failed")
          .addKeyValue("exception", e.getClass().getSimpleName())
          .log("Push job failed");
    }
  }

  synchronized void run() {
    var st = db.queryForList("select v from push_state where k='last_message_id'");
    if (st.isEmpty()) {
      Long max = db.queryForObject("select coalesce(max(id),0) from room_messages", Long.class);
      JdbcUpsert.write(db, "push_state(k,v)", "k", "'last_message_id',?", String.valueOf(max));
      return;
    }
    long mark = Long.parseLong(st.get(0).get("V").toString());
    var rows =
        db.queryForList(
            "select x.id,x.room_id,x.sender_id,x.kind,x.body,x.attach_name,x.deleted,s.name sender,r.kind room_kind,r.title from room_messages x join users s on s.id=x.sender_id join rooms r on r.id=x.room_id where x.id>? order by x.id limit 100",
            mark);
    if (rows.isEmpty()) return;
    long newMark = mark;
    for (var x : rows) {
      newMark = ((Number) x.get("ID")).longValue();
      if (Boolean.TRUE.equals(x.get("DELETED"))) continue;
      long room = ((Number) x.get("ROOM_ID")).longValue(),
          sender = ((Number) x.get("SENDER_ID")).longValue();
      String kind = String.valueOf(x.get("KIND")), type = NotificationPrefs.typeOf(kind);
      String title = "SAT Academy";
      String body = "You have a new notification.";
      var members =
          db.queryForList(
              "select m.user_id, u.last_active_at from room_members m join users u on u.id=m.user_id and u.status='ACTIVE' and u.activated=true where m.room_id=? and m.user_id<>? and m.has_left=false and exists (select 1 from push_subscriptions p where p.user_id=m.user_id)",
              room,
              sender);
      for (var m : members) {
        long user = ((Number) m.get("USER_ID")).longValue();
        if (!prefs.wants(user, type, "PUSH")) continue;
        var seen = m.get("LAST_ACTIVE_AT");
        if (seen instanceof java.sql.Timestamp t
            && System.currentTimeMillis() - t.getTime() < activeSeconds * 1000L) continue;
        sendTo(user, title, body, "/?room=" + room, "room-" + room, "normal");
      }
    }
    JdbcUpsert.write(db, "push_state(k,v)", "k", "'last_message_id',?", String.valueOf(newMark));
  }

  /** Sends one notification to every device of a person; returns how many accepted it. */
  public int sendTo(
      long userId, String title, String body, String url, String tag, String urgency) {
    int ok = 0;
    String payload;
    try {
      payload =
          json.writeValueAsString(Map.of("title", title, "body", body, "url", url, "tag", tag));
    } catch (Exception e) {
      return 0;
    }
    for (var s :
        db.queryForList(
            "select id,endpoint,p256dh,auth from push_subscriptions where user_id=?", userId)) {
      long id = ((Number) s.get("ID")).longValue();
      try {
        var r =
            push.send(
                s.get("ENDPOINT").toString(),
                s.get("P256DH").toString(),
                s.get("AUTH").toString(),
                payload,
                3600,
                urgency);
        if (r.gone()) db.update("delete from push_subscriptions where id=?", id);
        else if (r.status() >= 200 && r.status() < 300) ok++;
        else
          log.atWarn()
              .addKeyValue("event", "push_rejected")
              .addKeyValue("status", r.status())
              .log("Push provider declined notification");
      } catch (Exception e) {
        log.atWarn()
            .addKeyValue("event", "push_failed")
            .addKeyValue("exception", e.getClass().getSimpleName())
            .log("Push request failed");
      }
    }
    return ok;
  }
}
