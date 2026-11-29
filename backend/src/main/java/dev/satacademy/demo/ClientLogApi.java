package dev.satacademy.demo;

import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Counts authenticated browser failures without collecting page content or exception text. */
@RestController
@RequestMapping("/api/log")
public class ClientLogApi {
  private static final Logger client = LoggerFactory.getLogger("client");
  private static final Set<String> EVENTS =
      Set.of("script_error", "unhandled_rejection", "api_offline", "content_decode_failed");

  private final AuthService auth;

  public ClientLogApi(AuthService auth) {
    this.auth = auth;
  }

  @PostMapping("/client")
  Map<String, Object> report(
      @RequestHeader(value = "Authorization", required = false) String authorization,
      @RequestBody Map<String, String> input) {
    auth.require(authorization);
    String event = input.get("event");
    if (event == null || !EVENTS.contains(event))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown browser event");
    client.atWarn().addKeyValue("event", event).log("Browser reported a problem");
    return Map.of("logged", true);
  }
}
