package dev.satacademy.demo;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Turns every page of a book into pictures once, on the server, so that phones only have to show
 * pictures and never open the PDF. A single background worker runs poppler (a separate program, so
 * a huge or broken PDF cannot take the API down). Until a book is ready, or if poppler is missing,
 * the reader opens the PDF itself as before.
 *
 * <p>Only large books are prepared: they are the ones that crash phones, while pictures of a small
 * text book can take many times the space of the PDF itself.
 */
@Component
public class BookPages {
  private static final Logger log = LoggerFactory.getLogger(BookPages.class);

  /** Picture widths in pixels: "s" for phones, "l" for larger screens and zooming. */
  static final Map<String, Integer> SIZES = Map.of("s", 1200, "l", 1600);

  private static final String INFO = "info.txt";
  private static final int BATCH = 10;
  private static final Pattern PAGE_COUNT = Pattern.compile("(?m)^Pages:\\s+(\\d+)");
  private static final Pattern RENDERED = Pattern.compile("p-0*(\\d+)\\.jpg");

  /** Height divided by width of every page, in order. */
  record Info(List<Double> ratios) {}

  private final JdbcTemplate db;
  private final String pdftoppm;
  private final String pdfinfo;
  private final long spareBytes;
  private final long minBookBytes;
  private final ExecutorService worker =
      Executors.newSingleThreadExecutor(
          r -> {
            var t = new Thread(r, "book-pages");
            t.setDaemon(true);
            return t;
          });

  public BookPages(
      JdbcTemplate db,
      @Value("${app.books.pdftoppm:pdftoppm}") String pdftoppm,
      @Value("${app.books.pdfinfo:pdfinfo}") String pdfinfo,
      @Value("${app.books.min-free-mb:500}") long minFreeMb,
      @Value("${app.books.pages-min-mb:20}") long minBookMb) {
    this.db = db;
    this.pdftoppm = pdftoppm;
    this.pdfinfo = pdfinfo;
    this.spareBytes = minFreeMb * 1024 * 1024;
    this.minBookBytes = minBookMb * 1024 * 1024;
  }

  /** Prepares books uploaded before this existed, and any that a restart interrupted. */
  @EventListener(ApplicationReadyEvent.class)
  void resume() {
    if (!available()) {
      log.warn("poppler is not available: books are opened as PDF files in the browser");
      return;
    }
    for (Long id : db.queryForList("select id from books order by id", Long.class)) enqueue(id);
  }

  public void enqueue(long id) {
    worker.submit(
        () -> {
          try {
            render(id);
          } catch (Exception e) {
            log.warn("Could not prepare the pages of book {}: {}", id, e.toString());
          }
        });
  }

  private static Path folder(String storedName) {
    return Uploads.DIR.resolve("books").resolve("pages").resolve(storedName);
  }

  /** The page shapes of a finished book, or empty while it is still being prepared. */
  Optional<Info> info(String storedName) {
    Path file = folder(storedName).resolve(INFO);
    if (!Files.isRegularFile(file)) return Optional.empty();
    try {
      return Optional.of(
          new Info(Files.readAllLines(file).stream().map(Double::parseDouble).toList()));
    } catch (IOException | NumberFormatException e) {
      return Optional.empty();
    }
  }

  static Path picture(String storedName, String size, int page) {
    return folder(storedName).resolve(size).resolve(page + ".jpg");
  }

  void delete(String storedName) throws IOException {
    Path dir = folder(storedName);
    if (!Files.exists(dir)) return;
    try (var walk = Files.walk(dir)) {
      for (Path p : walk.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(p);
    }
  }

  private boolean available() {
    try {
      // No shell is involved and the program comes from server configuration, not from users.
      // nosemgrep
      var probe = new ProcessBuilder(pdftoppm, "-v");
      var p = probe.redirectErrorStream(true).start();
      p.getInputStream().readAllBytes();
      return p.waitFor(10, TimeUnit.SECONDS) && p.exitValue() == 0;
    } catch (Exception e) {
      return false;
    }
  }

  void render(long id) throws IOException, InterruptedException {
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty() || !available()) return;
    String stored = rows.get(0).get("stored_name").toString();
    Path pdf = Uploads.DIR.resolve("books").resolve(stored);
    if (!Files.isRegularFile(pdf)) return;
    try {
      cover(pdf);
    } catch (IOException e) {
      log.warn("Could not draw the cover of book {}: {}", id, e.toString());
    }
    if (Files.size(pdf) < minBookBytes || info(stored).isPresent()) return;
    Path dir = folder(stored);
    Path work = dir.resolve("work");
    Files.createDirectories(work);
    int total = pageCount(pdf, work);
    for (var size : SIZES.entrySet()) Files.createDirectories(dir.resolve(size.getKey()));
    for (int from = 1; from <= total; from += BATCH) {
      int to = Math.min(total, from + BATCH - 1);
      for (var size : SIZES.entrySet()) {
        if (missing(stored, size.getKey(), from, to)) {
          if (Files.getFileStore(dir).getUsableSpace() < spareBytes) {
            log.warn("Not enough free space to prepare the pages of book {}", id);
            return;
          }
          renderBatch(pdf, work, dir.resolve(size.getKey()), size.getValue(), from, to);
        }
      }
      // Deleted while converting: leave nothing behind.
      if (!Files.isRegularFile(pdf)) {
        delete(stored);
        return;
      }
    }
    var ratios = new ArrayList<String>();
    for (int n = 1; n <= total; n++) ratios.add(String.valueOf(ratio(picture(stored, "s", n))));
    Files.write(work.resolve(INFO), ratios);
    Files.move(work.resolve(INFO), dir.resolve(INFO), StandardCopyOption.ATOMIC_MOVE);
    db.update("update books set page_count=? where id=?", total, id);
    log.info("Pages of book {} are ready: {}", id, total);
  }

  /** Page 1 as the cover picture, next to the PDF. A cover that is already there is kept. */
  private void cover(Path pdf) throws IOException, InterruptedException {
    Path target = pdf.resolveSibling(pdf.getFileName() + ".jpg");
    if (Files.exists(target)) return;
    Path work = Files.createTempDirectory(pdf.getParent(), "cover-");
    try {
      run(
          List.of(
              pdftoppm,
              "-jpeg",
              "-jpegopt",
              "quality=80,optimize=y",
              "-cropbox",
              "-singlefile",
              "-f",
              "1",
              "-scale-to-x",
              "480",
              "-scale-to-y",
              "-1",
              pdf.toString(),
              work.resolve("cover").toString()),
          work.resolve("log.txt"));
      // Not if the book was deleted while the picture was being drawn.
      if (Files.isRegularFile(pdf))
        Files.move(work.resolve("cover.jpg"), target, StandardCopyOption.ATOMIC_MOVE);
    } finally {
      try (var files = Files.list(work)) {
        for (Path file : files.toList()) Files.delete(file);
      }
      Files.delete(work);
    }
  }

  private static boolean missing(String stored, String size, int from, int to) {
    for (int n = from; n <= to; n++)
      if (!Files.isRegularFile(picture(stored, size, n))) return true;
    return false;
  }

  private void renderBatch(Path pdf, Path work, Path target, int width, int from, int to)
      throws IOException, InterruptedException {
    run(
        List.of(
            pdftoppm,
            "-jpeg",
            "-jpegopt",
            "quality=65,optimize=y",
            "-cropbox",
            "-scale-to-x",
            String.valueOf(width),
            "-scale-to-y",
            "-1",
            "-f",
            String.valueOf(from),
            "-l",
            String.valueOf(to),
            pdf.toString(),
            work.resolve("p").toString()),
        work.resolve("log.txt"));
    try (var files = Files.list(work)) {
      for (Path file : files.toList()) {
        var m = RENDERED.matcher(file.getFileName().toString());
        if (m.matches())
          Files.move(
              file,
              target.resolve(Integer.parseInt(m.group(1)) + ".jpg"),
              StandardCopyOption.ATOMIC_MOVE);
      }
    }
  }

  private int pageCount(Path pdf, Path work) throws IOException, InterruptedException {
    Path out = work.resolve("info-log.txt");
    run(List.of(pdfinfo, pdf.toString()), out);
    var m = PAGE_COUNT.matcher(Files.readString(out, java.nio.charset.StandardCharsets.ISO_8859_1));
    if (!m.find()) throw new IOException("pdfinfo gave no page count");
    return Integer.parseInt(m.group(1));
  }

  private static double ratio(Path jpeg) throws IOException {
    try (var in = ImageIO.createImageInputStream(jpeg.toFile())) {
      var readers = ImageIO.getImageReaders(in);
      if (!readers.hasNext()) throw new IOException("not a picture: " + jpeg.getFileName());
      var reader = readers.next();
      try {
        reader.setInput(in);
        return (double) reader.getHeight(0) / reader.getWidth(0);
      } finally {
        reader.dispose();
      }
    }
  }

  private void run(List<String> command, Path trace) throws IOException, InterruptedException {
    // The arguments are an array (no shell): server configuration plus file names this server
    // generated itself (random UUIDs and page numbers), never text from a request.
    // nosemgrep
    var builder = new ProcessBuilder(command);
    var p = builder.redirectErrorStream(true).redirectOutput(trace.toFile()).start();
    if (!p.waitFor(15, TimeUnit.MINUTES)) {
      p.destroyForcibly();
      throw new IOException("poppler took too long");
    }
    if (p.exitValue() != 0) throw new IOException("poppler failed with code " + p.exitValue());
  }
}
