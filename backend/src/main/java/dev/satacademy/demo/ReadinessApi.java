package dev.satacademy.demo;

import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class ReadinessApi {
  private final JdbcTemplate db;
  private final String revision;
  private final AtomicBoolean started = new AtomicBoolean();

  ReadinessApi(JdbcTemplate db) {
    this.db = db;
    var resource = new org.springframework.core.io.ClassPathResource("release-sha.txt");
    if (resource.exists()) {
      try (var input = resource.getInputStream()) {
        String value =
            new String(input.readNBytes(64), java.nio.charset.StandardCharsets.UTF_8).strip();
        revision = value.matches("[a-f0-9]{40}") ? value : "local";
      } catch (java.io.IOException e) {
        throw new IllegalStateException("Unable to read release revision", e);
      }
    } else revision = "local";
  }

  @EventListener(ApplicationReadyEvent.class)
  void ready() {
    started.set(true);
  }

  @GetMapping("/health/ready")
  Map<String, String> health() {
    if (started.get()) {
      try {
        if (Integer.valueOf(1).equals(db.queryForObject("select 1", Integer.class))) {
          return Map.of("status", "ready", "revision", revision);
        }
      } catch (org.springframework.dao.DataAccessException ignored) {
        // The readiness response deliberately avoids database details.
      }
    }
    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Starting or unavailable");
  }
}
