package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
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
  void onlyFileReadsGetTheMediaAllowance() {
    assertTrue(ApiGuard.MEDIA.matcher("/api/books/3/file").matches());
    assertTrue(ApiGuard.MEDIA.matcher("/api/books/3/pages/41").matches());
    assertTrue(ApiGuard.MEDIA.matcher("/api/recordings/3/poster").matches());
    assertTrue(ApiGuard.MEDIA.matcher("/api/tests/questions/7/asset/problem-m").matches());
    assertFalse(ApiGuard.MEDIA.matcher("/api/books").matches());
    assertFalse(ApiGuard.MEDIA.matcher("/api/books/3/progress").matches());
    assertFalse(ApiGuard.MEDIA.matcher("/api/tests/questions/7/content").matches());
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

  private static AntiScrape guard(String mode) {
    // The database is only used to write the audit row, which tolerates failure.
    return new AntiScrape(null, 150, 1000, 5, 5, mode);
  }

  @Test
  void imagesAndExplanationsOfAnOpenedQuestionDoNotCountAsSpeed() {
    var g = guard("enforce");
    // A student on image-heavy questions: each page opens with 6 images and an explanation.
    for (int q = 1; q <= 60; q++) {
      assertEquals(
          AntiScrape.Verdict.OK, g.onContentRead(7, false, false, "/api/qb/questions/" + q, "ip"));
      for (String asset : new String[] {"problem", "explanation", "A", "B", "C", "D"})
        assertEquals(
            AntiScrape.Verdict.OK,
            g.onContentRead(
                7, false, false, "/api/tests/questions/" + q + "/asset/" + asset, "ip"));
      assertEquals(
          AntiScrape.Verdict.OK,
          g.onContentRead(7, false, false, "/api/tests/questions/" + q + "/rationale", "ip"));
    }
    assertFalse(g.isLocked(7));
  }

  @Test
  void aBulkReaderIsSlowedThenPausedButNeverLoggedOut() {
    var g = guard("enforce");
    boolean slowed = false, locked = false;
    for (int q = 1; q <= 400 && !locked; q++) {
      var v = g.onContentRead(8, false, false, "/api/qb/questions/" + q, "ip");
      slowed |= v == AntiScrape.Verdict.SLOW_DOWN;
      locked = v == AntiScrape.Verdict.LOCKED;
    }
    assertTrue(slowed);
    assertTrue(locked);
    assertTrue(g.isLocked(8));
    // Admins are never refused.
    for (int q = 1; q <= 400; q++)
      assertNotEquals(
          AntiScrape.Verdict.LOCKED,
          g.onContentRead(9, true, false, "/api/qb/questions/" + q, "ip"));
  }

  @Test
  void observeAndOffModesNeverRefuseAnyone() {
    for (String mode : new String[] {"observe", "off"}) {
      var g = guard(mode);
      for (int q = 1; q <= 400; q++)
        assertEquals(
            AntiScrape.Verdict.OK,
            g.onContentRead(5, false, false, "/api/qb/questions/" + q, "ip"));
      assertFalse(g.isLocked(5));
    }
  }

  @Test
  void aQuestionCountsOnceHoweverManyImagesItHas() {
    assertEquals("q12", AntiScrape.keyOf("/api/qb/questions/12"));
    assertEquals("q12", AntiScrape.keyOf("/api/tests/questions/12/content"));
    assertEquals("q12", AntiScrape.keyOf("/api/tests/questions/12/asset/explanation"));
    assertTrue(AntiScrape.isPageRead("/api/qb/questions/12"));
    assertFalse(AntiScrape.isPageRead("/api/tests/questions/12/asset/explanation"));
    assertFalse(AntiScrape.isPageRead("/api/tests/questions/12/rationale"));
  }

  @Test
  void anAdminCanLiftAPauseAndTheAccountReadsAgain() {
    var g = guard("enforce");
    for (int q = 1; q <= 400; q++)
      g.onContentRead(11, false, false, "/api/qb/questions/" + q, "ip");
    assertTrue(g.isLocked(11));
    assertTrue(g.paused().containsKey(11L));
    assertTrue(g.unlock(11));
    assertFalse(g.isLocked(11));
    assertFalse(g.paused().containsKey(11L));
    assertEquals(
        AntiScrape.Verdict.OK, g.onContentRead(11, false, false, "/api/qb/questions/1", "ip"));
    assertFalse(g.unlock(11)); // nothing left to lift
  }
}
