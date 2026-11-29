package dev.satacademy.demo;

import java.sql.Timestamp;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Email fallback: when a chat message reached the server but the recipient has not seen it for N
 * minutes (whether or not their app was open) (default 30), they get one email per chat summarising
 * what they missed. Another email is sent only when newer unseen messages are themselves older than
 * N minutes. Runs every minute.
 */
@Component
public class ChatNotifier {
  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ChatNotifier.class);

  @Value("${app.features.tests-only:false}")
  private boolean testsOnly;

  private final JdbcTemplate db;
  private final AccountsApi accounts;
  private final NotificationPrefs prefs;

  @Value("${app.chat.email-delay-minutes:30}")
  private int delayMinutes;

  public ChatNotifier(JdbcTemplate db, AccountsApi accounts, NotificationPrefs prefs) {
    this.db = db;
    this.accounts = accounts;
    this.prefs = prefs;
  }

  @Scheduled(fixedDelayString = "${app.chat.email-check-ms:60000}", initialDelay = 30000)
  public void emailUnseen() {
    if (testsOnly) return;
    try {
      run();
    } catch (Exception e) {
      log.atError()
          .addKeyValue("event", "chat_email_job_failed")
          .addKeyValue("exception", e.getClass().getSimpleName())
          .log("Chat email job failed");
    }
  }

  synchronized void run() {
    Timestamp cutoff = new Timestamp(System.currentTimeMillis() - delayMinutes * 60_000L);
    var members =
        db.queryForList(
            "select m.room_id,m.user_id,m.last_read_id,m.last_delivered_id,u.name,u.email,r.kind,r.title from room_members m join users u on u.id=m.user_id and u.status='ACTIVE' and u.activated=true join rooms r on r.id=m.room_id where m.has_left=false");
    for (var m : members) {
      long room = ((Number) m.get("ROOM_ID")).longValue(),
          user = ((Number) m.get("USER_ID")).longValue(),
          read = ((Number) m.get("LAST_READ_ID")).longValue();
      List<Map<String, Object>> unseen =
          db.queryForList(
              "select x.id,x.body,x.kind,x.sender_id,s.name sender from room_messages x join users s on s.id=x.sender_id where x.room_id=? and x.sender_id<>? and x.deleted=false and x.id>? and x.sent_at<=? order by x.id",
              room,
              user,
              read,
              cutoff);
      var off = prefs.disabled(user, "EMAIL");
      if (!off.isEmpty())
        unseen =
            new ArrayList<>(
                unseen.stream()
                    .filter(x -> !off.contains(NotificationPrefs.typeOf(x.get("KIND").toString())))
                    .toList());
      if (unseen.isEmpty()) continue;
      long maxId = ((Number) unseen.get(unseen.size() - 1).get("ID")).longValue();
      var log =
          db.queryForList(
              "select last_message_id from msg_email_log where room_id=? and user_id=?",
              room,
              user);
      if (!log.isEmpty() && ((Number) log.get(0).get("LAST_MESSAGE_ID")).longValue() >= maxId)
        continue;
      accounts.mail(
          m.get("EMAIL").toString(),
          "Unread academy message",
          "Open " + accounts.publicUrl() + " and go to Messages to read your new messages.");
      JdbcUpsert.write(
          db,
          "msg_email_log(room_id,user_id,last_message_id,sent_at)",
          "room_id,user_id",
          "?,?,?,current_timestamp",
          room,
          user,
          maxId);
    }
  }
}
