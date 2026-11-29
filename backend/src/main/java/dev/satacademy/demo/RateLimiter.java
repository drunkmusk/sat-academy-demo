package dev.satacademy.demo;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Fixed-window request counter. Cheap, thread-safe and good enough to stop floods and password
 * guessing from one address.
 */
final class RateLimiter {
  private record Window(long startedAt, AtomicInteger count) {}

  private final Map<String, Window> windows = new ConcurrentHashMap<>();
  private final int limit;
  private final long windowMillis;

  RateLimiter(int limit, long windowMillis) {
    this.limit = limit;
    this.windowMillis = windowMillis;
  }

  /**
   * Counts one request for {@code key}; false when the key has used up its allowance for the
   * current window.
   */
  boolean tryAcquire(String key) {
    long now = System.currentTimeMillis();
    if (windows.size() > 50_000) windows.values().removeIf(w -> now - w.startedAt > windowMillis);
    Window w =
        windows.compute(
            key,
            (k, old) ->
                old == null || now - old.startedAt > windowMillis
                    ? new Window(now, new AtomicInteger())
                    : old);
    return w.count.incrementAndGet() <= limit;
  }

  /** Seconds until the key's window resets, for the Retry-After header. */
  long retryAfterSeconds(String key) {
    Window w = windows.get(key);
    return w == null
        ? 1
        : Math.max(1, (windowMillis - (System.currentTimeMillis() - w.startedAt)) / 1000);
  }
}
