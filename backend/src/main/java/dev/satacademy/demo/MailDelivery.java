package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** One delivery worker for the single API instance. The provider deduplicates retried requests. */
@Component
@ConditionalOnProperty(name = "app.mail.test-mode", havingValue = "false")
final class MailDelivery {
  private static final Logger log = LoggerFactory.getLogger(MailDelivery.class);
  private static final URI RESEND = URI.create("https://api.resend.com/emails");
  private static final int MAX_ATTEMPTS = 5;

  private final JdbcTemplate db;
  private final ObjectMapper json;
  private final String key;
  private final String from;
  private final HttpClient http =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

  MailDelivery(
      JdbcTemplate db,
      ObjectMapper json,
      @Value("${app.mail.resend-key:}") String key,
      @Value("${app.mail.from:}") String from) {
    if (key.isBlank() || from.isBlank())
      throw new IllegalArgumentException(
          "Email delivery requires a provider key and verified sender");
    this.db = db;
    this.json = json;
    this.key = key;
    this.from = from;
  }

  private record Pending(
      long id, String deliveryId, String to, String subject, String body, int attempts) {}

  @Scheduled(fixedDelay = 3000, initialDelay = 10000)
  void deliver() {
    int expired =
        db.update(
            "update outbox set status='EXPIRED',to_email='',subject='',body='' where status='QUEUED' and (created_at<? or delivery_id is null)",
            Timestamp.from(Instant.now().minus(Duration.ofMinutes(10))));
    if (expired > 0)
      log.atWarn()
          .addKeyValue("event", "mail_expired")
          .addKeyValue("count", expired)
          .log("Mail expired before delivery");
    var pending =
        db.query(
            "select id,delivery_id,to_email,subject,body,attempts from outbox where status='QUEUED' and (next_attempt_at is null or next_attempt_at<=current_timestamp) order by id limit 5",
            (rs, ignored) ->
                new Pending(
                    rs.getLong("id"),
                    rs.getString("delivery_id"),
                    rs.getString("to_email"),
                    rs.getString("subject"),
                    rs.getString("body"),
                    rs.getInt("attempts")));
    for (Pending message : pending) {
      try {
        send(message);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return;
      }
    }
  }

  private void send(Pending message) throws InterruptedException {
    int status = 0;
    try {
      var request =
          HttpRequest.newBuilder(RESEND)
              .timeout(Duration.ofSeconds(8))
              .header("Authorization", "Bearer " + key)
              .header("Content-Type", "application/json")
              .header("Idempotency-Key", message.deliveryId())
              .POST(
                  HttpRequest.BodyPublishers.ofString(
                      json.writeValueAsString(
                          Map.of(
                              "from",
                              from,
                              "to",
                              message.to(),
                              "subject",
                              message.subject(),
                              "text",
                              message.body()))))
              .build();
      status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
    } catch (IOException ignored) {
      // Retry transport errors with the same idempotency key. Never log provider bodies or
      // addresses.
    }
    if (status >= 200 && status < 300) {
      finish(message.id(), "ACCEPTED");
      log.atInfo().addKeyValue("event", "mail_accepted").log("Email accepted by provider");
    } else if (message.attempts() + 1 < MAX_ATTEMPTS
        && (status == 0 || status == 408 || status == 429 || status >= 500)) {
      db.update(
          "update outbox set attempts=attempts+1,next_attempt_at=? where id=?",
          Timestamp.from(Instant.now().plusSeconds(15L << message.attempts())),
          message.id());
      log.atWarn()
          .addKeyValue("event", "mail_retry")
          .addKeyValue("status", status)
          .log("Email will be retried");
    } else {
      finish(message.id(), "FAILED");
      log.atError()
          .addKeyValue("event", "mail_failed")
          .addKeyValue("status", status)
          .log("Email delivery failed");
    }
  }

  private void finish(long id, String status) {
    db.update("update outbox set status=?,to_email='',subject='',body='' where id=?", status, id);
  }
}
