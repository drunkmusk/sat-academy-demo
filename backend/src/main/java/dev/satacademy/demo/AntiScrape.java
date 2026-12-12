package dev.satacademy.demo;

import java.util.ArrayDeque;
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
 * The question-bank defender: decides whether a signed-in account is harvesting content in bulk.
 *
 * <p>It is a safety net, not a gate: it must never trouble a student who is simply studying, so its
 * limits are far above anything a person does. Layers, cheapest first:
 *
 * <ol>
 *   <li>Known AI crawlers and automation tools are refused by their User-Agent. A User-Agent can be
 *       faked, so this is never the only protection.
 *   <li>Speed: more than {@code per-minute} question pages opened in a minute. Images and
 *       explanations of an opened question do not count, so image-heavy questions and review
 *       screens are safe.
 *   <li>Volume: more than {@code distinct-per-hour} different questions touched in an hour,
 *       counting pages, images and explanations by question.
 * </ol>
 *
 * A strike pauses the next request briefly. Several strikes in a day pause the account for a few
 * minutes. Sessions are never ended. Everything is written to the audit log, which admins can read.
 * Admins and teachers have higher limits. {@code app.antiscrape.mode} is {@code enforce} (default),
 * {@code observe} (only log, never refuse) or {@code off}.
 */
@Component
public class AntiScrape {
  private static final Logger log = LoggerFactory.getLogger(AntiScrape.class);

  /** Request paths that deliver question or exam content (the thing worth stealing). */
  static final Pattern CONTENT_READ =
      Pattern.compile(
          "^/api/(tests/questions/(\\d+)/(content|rationale|asset/.*)|tests/\\d+/questions|qb/questions/(\\d+)|pt/attempts/(\\d+))$");

  /** Images and explanations that belong to a question that was already opened. */
  private static final Pattern EXTRA =
      Pattern.compile("^/api/tests/questions/\\d+/(rationale|asset/.*)$");

  private static final Pattern QUESTION_ID =
      Pattern.compile("^/api/(?:tests/questions|qb/questions)/(\\d+)");

  private static final Pattern AUTOMATION_AGENT =
      Pattern.compile(
          "(?i)(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|claude-user|anthropic-ai|ccbot|bytespider|perplexity|google-extended|amazonbot|applebot-extended|cohere|diffbot|omgili|meta-externalagent|facebookbot|petalbot|scrapy|python-requests|python-urllib|aiohttp|httpx|go-http-client|okhttp|libwww|curl/|wget/|httpie|postman|insomnia|headlesschrome|phantomjs|selenium|puppeteer|playwright|node-fetch|axios|undici|java/|jsoup|colly|mechanize)");

  private static final long MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000;

  private final JdbcTemplate db;
  private final int perMinute, distinctPerHour, strikesToLock;
  private final String mode;
  private final long lockMillis;
  private final Map<Long, Reader> readers = new ConcurrentHashMap<>();
  private final Map<Long, Long> lockedUntil = new ConcurrentHashMap<>();

  public AntiScrape(
      JdbcTemplate db,
      @Value("${app.antiscrape.per-minute:150}") int perMinute,
      @Value("${app.antiscrape.distinct-per-hour:1000}") int distinctPerHour,
      @Value("${app.antiscrape.lock-minutes:5}") int lockMinutes,
      @Value("${app.antiscrape.strikes-to-lock:5}") int strikesToLock,
      @Value("${app.antiscrape.mode:enforce}") String mode) {
    this.db = db;
    this.perMinute = perMinute;
    this.distinctPerHour = distinctPerHour;
    this.lockMillis = lockMinutes * MINUTE;
    this.strikesToLock = strikesToLock;
    this.mode = mode == null ? "enforce" : mode.trim().toLowerCase();
  }

  /** Per-user reading history. */
  private static final class Reader {
    final Deque<Long> times = new ArrayDeque<>();
    final Deque<Hit> recent = new ArrayDeque<>();
    final Deque<Long> strikes = new ArrayDeque<>();
    long lastLogged;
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

  /** Accounts that are paused right now, with the milliseconds left. Expired pauses are dropped. */
  public Map<Long, Long> paused() {
    long now = System.currentTimeMillis();
    lockedUntil.entrySet().removeIf(e -> e.getValue() < now);
    var out = new java.util.LinkedHashMap<Long, Long>();
    lockedUntil.forEach((id, until) -> out.put(id, until - now));
    return out;
  }

  /** Lifts a pause and forgets the account's strikes. Returns whether it was paused. */
  public boolean unlock(long userId) {
    boolean wasLocked = lockedUntil.remove(userId) != null;
    Reader r = readers.get(userId);
    if (r != null)
      synchronized (r) {
        r.strikes.clear();
        r.times.clear();
        r.recent.clear();
        r.lastLogged = 0;
      }
    return wasLocked;
  }

  /**
   * The question (or attempt) a content path belongs to, so one question counts once however many
   * images it has.
   */
  static String keyOf(String path) {
    var m = QUESTION_ID.matcher(path);
    return m.find() ? "q" + m.group(1) : path;
  }

  /**
   * True for the opening of a question page; false for the images and explanation of one already
   * opened.
   */
  static boolean isPageRead(String path) {
    return !EXTRA.matcher(path).matches();
  }

  /**
   * Called for every content read by a signed-in user. {@code admin} accounts are observed but
   * never refused.
   */
  public Verdict onContentRead(
      long userId, boolean admin, boolean teacher, String path, String ip) {
    if ("off".equals(mode)) return Verdict.OK;
    boolean enforce = !"observe".equals(mode);
    if (enforce && isLocked(userId) && !admin) return Verdict.LOCKED;
    long now = System.currentTimeMillis();
    Reader r = readers.computeIfAbsent(userId, k -> new Reader());
    int factor = admin ? 20 : teacher ? 3 : 1;
    boolean strike = false;
    String why = "";
    synchronized (r) {
      if (isPageRead(path)) r.times.addLast(now);
      r.recent.addLast(new Hit(keyOf(path), now));
      while (!r.times.isEmpty() && now - r.times.peekFirst() > HOUR) r.times.pollFirst();
      while (!r.recent.isEmpty() && now - r.recent.peekFirst().at() > HOUR) r.recent.pollFirst();
      long lastMinute = r.times.stream().filter(t -> now - t <= MINUTE).count();
      Set<String> distinct = new HashSet<>();
      for (Hit h : r.recent) distinct.add(h.path());
      if (lastMinute > (long) perMinute * factor) {
        strike = true;
        why = lastMinute + " question pages in a minute";
      } else if (distinct.size() > distinctPerHour * factor) {
        strike = true;
        why = distinct.size() + " different questions in an hour";
      }
      if (!strike) return Verdict.OK;
      r.strikes.addLast(now);
      while (!r.strikes.isEmpty() && now - r.strikes.peekFirst() > DAY) r.strikes.pollFirst();
      if (enforce && r.strikes.size() >= strikesToLock && !admin) {
        r.strikes.clear();
        r.times.clear();
        r.recent.clear();
        lockedUntil.put(userId, now + lockMillis);
        record(userId, "SCRAPING_LOCK", why, ip);
        return Verdict.LOCKED;
      }
    }
    boolean log;
    synchronized (r) {
      // One audit row a minute is enough: a fast reader would otherwise write one per request.
      log = now - r.lastLogged >= MINUTE;
      if (log) r.lastLogged = now;
    }
    if (log)
      record(userId, enforce ? "SCRAPING_STRIKE" : "SCRAPING_WATCH", why + " [" + path + "]", ip);
    return admin || !enforce ? Verdict.OK : Verdict.SLOW_DOWN;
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
