package dev.satacademy.demo;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The question-bank defender: decides whether a request looks like a person studying or like a
 * program harvesting content.
 *
 * <p>Three layers, cheapest first: 1. Known AI crawlers and automation tools are refused by their
 * User-Agent. This stops honest bots and lazy scripts, but a User-Agent can be faked, so it is
 * never the only protection. 2. Reading pace. A student cannot read 40 questions a minute; a script
 * can. Too fast, or a steady machine-like rhythm, is a strike. 3. Volume. Opening hundreds of
 * different questions in an hour is a strike. Three strikes in a day end every session of that
 * account for a cool-down and write a row to the security audit log, which admins can read. Admins
 * are never blocked (they import and review banks) but their reads are still counted in the log.
 */
@Component
public class AntiScrape {
  private static final Logger log = LoggerFactory.getLogger(AntiScrape.class);

  /** Request paths that deliver question or exam content (the thing worth stealing). */
  static final Pattern CONTENT_READ =
      Pattern.compile(
          "^/api/(tests/questions/(\\d+)/(content|rationale|asset/.*)|tests/\\d+/questions|qb/questions/(\\d+)|pt/attempts/(\\d+))$");

  private static final Pattern AUTOMATION_AGENT =
      Pattern.compile(
          "(?i)(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|claude-user|anthropic-ai|ccbot|bytespider|perplexity|google-extended|amazonbot|applebot-extended|cohere|diffbot|omgili|meta-externalagent|facebookbot|petalbot|scrapy|python-requests|python-urllib|aiohttp|httpx|go-http-client|okhttp|libwww|curl/|wget/|httpie|postman|insomnia|headlesschrome|phantomjs|selenium|puppeteer|playwright|node-fetch|axios|undici|java/|jsoup|colly|mechanize)");

  private static final long MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000, BURST_MS = 150;

  private final JdbcTemplate db;
  private final SessionManager sessions;
  private final int perMinute, distinctPerHour;
  private final long lockMillis;
  private final Map<Long, Reader> readers = new ConcurrentHashMap<>();
  private final Map<Long, Long> lockedUntil = new ConcurrentHashMap<>();

  public AntiScrape(
      JdbcTemplate db,
      SessionManager sessions,
      @Value("${app.antiscrape.per-minute:40}") int perMinute,
      @Value("${app.antiscrape.distinct-per-hour:300}") int distinctPerHour,
      @Value("${app.antiscrape.lock-minutes:15}") int lockMinutes) {
    this.db = db;
    this.sessions = sessions;
    this.perMinute = perMinute;
    this.distinctPerHour = distinctPerHour;
    this.lockMillis = lockMinutes * MINUTE;
  }

  /** Per-user reading history. */
  private static final class Reader {
    final Deque<Long> times = new ArrayDeque<>();
    final Deque<Hit> recent = new ArrayDeque<>();
    final Deque<Long> strikes = new ArrayDeque<>();
  }

  private record Hit(String path, long at) {}

  public static boolean isAutomation(String userAgent) {
    return userAgent == null || userAgent.isBlank() || AUTOMATION_AGENT.matcher(userAgent).find();
  }

  public enum Verdict {
    OK,
    SLOW_DOWN,
    LOCKED
  }

  public boolean isLocked(long userId) {
    Long until = lockedUntil.get(userId);
    if (until == null) return false;
    if (until < System.currentTimeMillis()) {
      lockedUntil.remove(userId);
      return false;
    }
    return true;
  }

  /**
   * Called for every content read by a signed-in user. {@code admin} accounts are observed but
   * never refused.
   */
  public Verdict onContentRead(
      long userId, boolean admin, boolean teacher, String path, String ip) {
    if (isLocked(userId) && !admin) return Verdict.LOCKED;
    long now = System.currentTimeMillis();
    Reader r = readers.computeIfAbsent(userId, k -> new Reader());
    int factor = admin ? 20 : teacher ? 3 : 1;
    boolean strike = false;
    String why = "";
    synchronized (r) {
      r.times.addLast(now);
      r.recent.addLast(new Hit(path, now));
      while (!r.times.isEmpty() && now - r.times.peekFirst() > HOUR) r.times.pollFirst();
      while (!r.recent.isEmpty() && now - r.recent.peekFirst().at() > HOUR) r.recent.pollFirst();
      long lastMinute = r.times.stream().filter(t -> now - t <= MINUTE).count();
      Set<String> distinct = new HashSet<>();
      for (Hit h : r.recent) distinct.add(h.path());
      if (lastMinute > (long) perMinute * factor) {
        strike = true;
        why = lastMinute + " content reads in a minute";
      } else if (distinct.size() > distinctPerHour * factor) {
        strike = true;
        why = distinct.size() + " different items in an hour";
      } else if (r.times.size() >= 15 && !admin) {
        // The app opens a question together with the one before and after it (prefetch), so reads
        // that arrive within BURST_MS of each other are one page view, not several fast readers.
        double mean = meanViewGap(r.times);
        if (mean < 400) {
          strike = true;
          why = "machine-like pace (" + (long) mean + " ms between page views)";
        }
      }
      if (!strike) return Verdict.OK;
      r.strikes.addLast(now);
      while (!r.strikes.isEmpty() && now - r.strikes.peekFirst() > DAY) r.strikes.pollFirst();
      if (r.strikes.size() >= 3 && !admin) {
        r.strikes.clear();
        r.times.clear();
        r.recent.clear();
        lockedUntil.put(userId, now + lockMillis);
        sessions.endAll(userId, false);
        record(userId, "SCRAPING_LOCK", why, ip);
        return Verdict.LOCKED;
      }
    }
    record(userId, "SCRAPING_STRIKE", why + " [" + path + "]", ip);
    return admin ? Verdict.OK : Verdict.SLOW_DOWN;
  }

  /**
   * Average gap in milliseconds over the last 15 page views, or infinity with fewer than 15. Reads
   * closer together than BURST_MS belong to one page view (the app prefetches the neighbouring
   * questions with every page).
   */
  static double meanViewGap(Iterable<Long> times) {
    var views = new ArrayList<Long>();
    for (long t : times)
      if (views.isEmpty() || t - views.get(views.size() - 1) >= BURST_MS) views.add(t);
    if (views.size() < 15) return Double.POSITIVE_INFINITY;
    return (views.get(views.size() - 1) - views.get(views.size() - 15)) / 14.0;
  }

  public void record(Long userId, String kind, String detail, String ip) {
    log.atWarn()
        .addKeyValue("event", "security_event")
        .addKeyValue("kind", kind)
        .log("API security event");
    try {
      db.update(
          "insert into security_events(user_id,kind,detail,ip) values(?,?,?,?)",
          userId,
          kind,
          detail == null ? null : detail.substring(0, Math.min(detail.length(), 480)),
          ip);
    } catch (RuntimeException e) {
      log.atError()
          .addKeyValue("event", "security_event_write_failed")
          .addKeyValue("exception", e.getClass().getSimpleName())
          .log("Could not write security event");
    }
  }
}
