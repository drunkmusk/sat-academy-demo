package dev.satacademy.demo;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Shrinks class recordings after they are uploaded. Students watch the original file straight away;
 * a single background worker then re-encodes it (H.264, at most 720p, AAC, index at the front so it
 * starts at once) and swaps the stored file for the lighter copy. If ffmpeg is missing or fails,
 * the original keeps being served, so a recording is never lost or unplayable because of this step.
 */
@Component
public class RecordingOptimizer {
  private static final Logger log = LoggerFactory.getLogger(RecordingOptimizer.class);
  static final String SUFFIX = ".web.mp4";
  private static final long SPARE_BYTES = 10L * 1024 * 1024;

  private final JdbcTemplate db;
  private final String ffmpeg;
  private final int maxHeight;
  private final int crf;
  private final int hoursLimit;
  private final ExecutorService worker =
      Executors.newSingleThreadExecutor(
          r -> {
            var t = new Thread(r, "recording-optimizer");
            t.setDaemon(true);
            return t;
          });

  public RecordingOptimizer(
      JdbcTemplate db,
      @Value("${app.recordings.ffmpeg:ffmpeg}") String ffmpeg,
      @Value("${app.recordings.max-height:720}") int maxHeight,
      @Value("${app.recordings.crf:22}") int crf,
      @Value("${app.recordings.max-hours:4}") int hoursLimit) {
    this.db = db;
    this.ffmpeg = ffmpeg;
    this.maxHeight = maxHeight;
    this.crf = crf;
    this.hoursLimit = hoursLimit;
  }

  /** After a restart, pick up recordings that were uploaded but not yet shrunk. */
  @EventListener(ApplicationReadyEvent.class)
  void resume() {
    if (!available()) {
      log.warn("ffmpeg is not available: recordings are served exactly as uploaded");
      return;
    }
    for (Long id : db.queryForList("select id from recordings order by id", Long.class))
      enqueue(id);
  }

  public void enqueue(long id) {
    worker.submit(
        () -> {
          try {
            poster(id);
            optimize(id);
          } catch (Exception e) {
            log.warn("Could not optimise recording {}: {}", id, e.toString());
          }
        });
  }

  private boolean available() {
    try {
      // No shell is involved and the program comes from server configuration, not from users.
      // nosemgrep
      var probe = new ProcessBuilder(ffmpeg, "-version");
      var p = probe.redirectErrorStream(true).start();
      p.getInputStream().readAllBytes();
      return p.waitFor(10, TimeUnit.SECONDS) && p.exitValue() == 0;
    } catch (Exception e) {
      return false;
    }
  }

  static Path posterPath(long id) {
    return Uploads.DIR.resolve("recordings").resolve("poster-" + id + ".jpg");
  }

  /** A representative frame from the first minute, shown as the video's cover in the list. */
  void poster(long id) throws IOException, InterruptedException {
    Path out = posterPath(id);
    if (Files.exists(out)) return;
    var rows = db.queryForList("select stored_name from recordings where id=?", id);
    if (rows.isEmpty()) return;
    Path src = out.resolveSibling(rows.get(0).get("stored_name").toString());
    if (!Files.isRegularFile(src)) return;
    Path part = out.resolveSibling("poster-" + id + ".part.jpg");
    Path trace = out.resolveSibling("poster-" + id + ".log");
    try {
      for (String seek : new String[] {"3", "0"}) {
        Files.deleteIfExists(part);
        run(
            List.of(
                ffmpeg,
                "-nostdin",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-ss",
                seek,
                "-t",
                "60",
                "-i",
                src.toString(),
                "-vf",
                "thumbnail=240,scale=640:-2",
                "-frames:v",
                "1",
                "-q:v",
                "4",
                part.toString()),
            trace);
        if (Files.isRegularFile(part) && Files.size(part) > 0) {
          Files.move(part, out, StandardCopyOption.ATOMIC_MOVE);
          return;
        }
      }
      log.warn("No cover frame for recording {}", id);
    } finally {
      Files.deleteIfExists(part);
      Files.deleteIfExists(trace);
    }
  }

  void optimize(long id) throws IOException, InterruptedException {
    var rows = db.queryForList("select stored_name,size_bytes from recordings where id=?", id);
    if (rows.isEmpty()) return;
    String stored = rows.get(0).get("stored_name").toString();
    if (stored.endsWith(SUFFIX)) return;
    Path dir = Uploads.DIR.resolve("recordings");
    Path src = dir.resolve(stored);
    if (!Files.isRegularFile(src)) return;
    long before = Files.size(src);
    if (Files.getFileStore(dir).getUsableSpace() < before + SPARE_BYTES) {
      log.warn("Not enough free space to optimise recording {}", id);
      return;
    }
    String name = UUID.randomUUID() + SUFFIX;
    Path out = dir.resolve(name);
    Path part = dir.resolve(name + ".part");
    Path trace = dir.resolve(name + ".log");
    try {
      boolean ok = run(encode(src, part), trace);
      // A file that does not shrink is only re-packed (no quality change) so it still starts fast.
      if (!ok || Files.size(part) >= before) {
        Files.deleteIfExists(part);
        ok = run(remux(src, part), trace);
      }
      if (!ok) {
        log.warn("ffmpeg failed for recording {}: {}", id, tail(trace));
        return;
      }
      Files.move(part, out, StandardCopyOption.ATOMIC_MOVE);
      long after = Files.size(out);
      int changed =
          db.update(
              "update recordings set stored_name=?,content_type=?,size_bytes=? where id=? and stored_name=?",
              name,
              "video/mp4",
              after,
              id,
              stored);
      if (changed == 0) {
        Files.deleteIfExists(out); // deleted or replaced while converting
        return;
      }
      Files.deleteIfExists(src);
      log.info("Recording {} optimised: {} MB -> {} MB", id, before / 1_000_000, after / 1_000_000);
    } finally {
      Files.deleteIfExists(part);
      Files.deleteIfExists(trace);
    }
  }

  List<String> encode(Path src, Path out) {
    return List.of(
        ffmpeg,
        "-nostdin",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        src.toString(),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-vf",
        "scale=-2:min(" + maxHeight + "\\,ih)",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        String.valueOf(crf),
        "-maxrate",
        "3M",
        "-bufsize",
        "6M",
        "-profile:v",
        "high",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-ac",
        "2",
        "-threads",
        "2",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        out.toString());
  }

  List<String> remux(Path src, Path out) {
    return List.of(
        ffmpeg,
        "-nostdin",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        src.toString(),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "-f",
        "mp4",
        out.toString());
  }

  private boolean run(List<String> cmd, Path trace) throws IOException, InterruptedException {
    // The arguments are an array (no shell): server configuration plus file names this server
    // generated itself (random UUIDs and recording ids), never text from a request.
    // nosemgrep
    var builder = new ProcessBuilder(cmd);
    var p = builder.redirectErrorStream(true).redirectOutput(trace.toFile()).start();
    if (!p.waitFor(hoursLimit, TimeUnit.HOURS)) {
      p.destroyForcibly();
      return false;
    }
    return p.exitValue() == 0;
  }

  private static String tail(Path trace) {
    try {
      String s = Files.readString(trace);
      return s.length() > 500 ? s.substring(s.length() - 500) : s;
    } catch (IOException e) {
      return "";
    }
  }
}
