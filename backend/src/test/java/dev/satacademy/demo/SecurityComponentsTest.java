package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SecurityComponentsTest {

  @Test
  void rateLimiterAllowsUpToTheLimitThenRefuses() {
    var limiter = new RateLimiter(3, 60_000);
    assertTrue(limiter.tryAcquire("a"));
    assertTrue(limiter.tryAcquire("a"));
    assertTrue(limiter.tryAcquire("a"));
    assertFalse(limiter.tryAcquire("a"));
    assertTrue(limiter.tryAcquire("b"), "another caller has its own allowance");
  }

  @Test
  void knownCrawlersAndToolsAreRecognised() {
    for (String agent :
        new String[] {
          "GPTBot/1.1",
          "Mozilla/5.0 (compatible; ClaudeBot/1.0)",
          "curl/8.7.1",
          "python-requests/2.31",
          "Mozilla/5.0 HeadlessChrome/120",
          "Scrapy/2.11"
        }) assertTrue(AntiScrape.isAutomation(agent), agent);
    assertTrue(AntiScrape.isAutomation(null));
    assertTrue(AntiScrape.isAutomation(" "));
    assertFalse(
        AntiScrape.isAutomation(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"));
  }

  @Test
  void contentPathsAreTheOnesWeProtect() {
    assertTrue(AntiScrape.CONTENT_READ.matcher("/api/qb/questions/12").matches());
    assertTrue(AntiScrape.CONTENT_READ.matcher("/api/tests/questions/7/rationale").matches());
    assertFalse(AntiScrape.CONTENT_READ.matcher("/api/qb/banks").matches());
  }

  @Test
  void sessionsExpireAndCanBeEndedRemotely() {
    var sessions = new SessionManager(480, 24, false, "Lax", false);
    Map<String, Object> user =
        new LinkedHashMap<>(
            Map.of("id", 5L, "name", "Test", "roles", java.util.List.of("STUDENT")));
    String id = sessions.create(user);
    assertTrue(sessions.resolve(id).isPresent());
    assertFalse(sessions.resolve("not-a-real-id").isPresent());
    sessions.endAll(5L, true);
    assertFalse(
        sessions.resolve(id).isPresent(), "ending all sessions signs the device out immediately");
    assertTrue(sessions.wasReplaced(id), "the old device can be told why");
  }

  @Test
  void sessionsPastTheIdleLimitAreRefused() {
    var sessions =
        new SessionManager(0, 24, false, "Lax", false); // zero idle minutes: expires at once
    String id =
        sessions.create(new LinkedHashMap<>(Map.of("id", 1L, "roles", java.util.List.of("ADMIN"))));
    try {
      Thread.sleep(5);
    } catch (InterruptedException ignored) {
    }
    assertFalse(sessions.resolve(id).isPresent());
  }

  @Test
  void sessionCookieIsHttpOnlyAndNeverReadableByScripts() {
    String cookie = new SessionManager(480, 24, true, "Lax", false).issueCookie("abc").toString();
    assertTrue(cookie.contains("HttpOnly"));
    assertTrue(cookie.contains("Secure"));
    assertTrue(cookie.contains("SameSite=Lax"));
    assertEquals("sid=abc", cookie.substring(0, 7));
  }

  @Test
  void prefetchBurstsAreOnePageViewForTheSteadyPaceCheck() {
    // 15 page views one second apart, each opening three questions within 20 ms: a normal student.
    var calm = new java.util.ArrayList<Long>();
    for (int v = 0; v < 15; v++) for (int k = 0; k < 3; k++) calm.add(v * 1000L + k * 10L);
    assertTrue(AntiScrape.meanViewGap(calm) >= 1000);
    // 15 page views 200 ms apart: tapping Next faster than anyone reads still counts as a script.
    var fast = new java.util.ArrayList<Long>();
    for (int v = 0; v < 15; v++) fast.add(v * 200L);
    assertTrue(AntiScrape.meanViewGap(fast) < 400);
    // Too few views to judge.
    assertTrue(Double.isInfinite(AntiScrape.meanViewGap(java.util.List.of(0L, 10L, 20L))));
  }
}
