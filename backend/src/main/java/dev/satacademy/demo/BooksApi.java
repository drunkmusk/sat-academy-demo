package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/** The PDF library: upload, covers, reading progress. */
@RestController
@RequestMapping("/api")
public class BooksApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  public BooksApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  /** Students only see books shared with them; staff see the whole library. */
  boolean bookVisible(Map<String, Object> user, long bookId) {
    if (!auth.isStudent(user)) return true;
    Integer n =
        db.queryForObject(
            "select count(*) from book_shares where book_id=? and user_id=?",
            Integer.class,
            bookId,
            ((Number) user.get("id")).longValue());
    return n != null && n > 0;
  }

  // ---------------------------------------------------------------- books (PDF library)
  private Map<String, Object> bookRow(java.sql.ResultSet rs) throws java.sql.SQLException {
    var m = new LinkedHashMap<String, Object>();
    m.put("id", rs.getLong("id"));
    m.put("title", rs.getString("title"));
    m.put("description", Objects.toString(rs.getString("description"), ""));
    m.put("fileName", rs.getString("original_name"));
    m.put("sizeBytes", rs.getLong("size_bytes"));
    m.put("pageCount", rs.getObject("page_count"));
    m.put("uploadedBy", rs.getString("uploaded_by"));
    m.put("uploadedAt", rs.getTimestamp("uploaded_at").toInstant().toString());
    m.put("lastPage", rs.getObject("last_page"));
    m.put(
        "lastReadAt",
        rs.getTimestamp("progress_at") == null
            ? null
            : rs.getTimestamp("progress_at").toInstant().toString());
    return m;
  }

  @GetMapping("/books")
  List<Map<String, Object>> books(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    return db.query(
        "select b.*,p.last_page,p.updated_at progress_at from books b left join book_progress p on p.book_id=b.id and p.user_id=? "
            + (auth.isStudent(user)
                ? "where exists(select 1 from book_shares sh where sh.book_id=b.id and sh.user_id=?) "
                : "")
            + "order by b.uploaded_at desc,b.id desc",
        (rs, n) -> bookRow(rs),
        auth.isStudent(user) ? new Object[] {userId, userId} : new Object[] {userId});
  }

  @PostMapping(value = "/books", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Map<String, Object> uploadBook(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestPart("file") MultipartFile file,
      @RequestParam("title") String title,
      @RequestParam(value = "description", required = false) String description)
      throws IOException {
    var user = auth.require(authz);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only admins and teachers can upload books");
    if (title == null || title.isBlank())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title is required");
    // Streamed to disk (never held in memory), so any size works; only the start of the file is
    // checked.
    byte[] head = new byte[5];
    try (var in = file.getInputStream()) {
      if (in.readNBytes(head, 0, 5) < 5
          || !new String(head, java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-"))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only PDF files can be uploaded");
    }
    Path dir = Uploads.DIR.resolve("books");
    Files.createDirectories(dir);
    String stored = UUID.randomUUID() + ".pdf";
    file.transferTo(dir.resolve(stored));
    String original =
        Path.of(Objects.requireNonNullElse(file.getOriginalFilename(), "book.pdf"))
            .getFileName()
            .toString();
    db.update(
        "insert into books(title,description,original_name,stored_name,size_bytes,uploaded_by) values(?,?,?,?,?,?)",
        title.trim(),
        description == null ? "" : description.trim(),
        original,
        stored,
        file.getSize(),
        user.get("name"));
    Long id = db.queryForObject("select max(id) from books", Long.class);
    return Map.of("id", id, "saved", true);
  }

  @GetMapping("/books/{id}/file")
  ResponseEntity<org.springframework.core.io.Resource> bookFile(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestParam(value = "download", defaultValue = "false") boolean download)
      throws IOException {
    var viewer = auth.require(authz);
    if (download)
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Books can be read here but not downloaded");
    if (!bookVisible(viewer, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This book has not been shared with you");
    var rows = db.queryForList("select original_name,stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    String name = rows.get(0).get("original_name").toString().replace("\"", "");
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_PDF)
        .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + name + "\"")
        .cacheControl(CacheControl.noCache())
        .body(
            new org.springframework.core.io.FileSystemResource(
                Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString())));
  }

  /**
   * Cover picture of a book (first PDF page, drawn by the browser). Stored next to the PDF; staff
   * add it, anyone who can open the book can see it.
   */
  @GetMapping("/books/{id}/cover")
  ResponseEntity<byte[]> bookCover(
      @RequestHeader(value = "Authorization", required = false) String authz, @PathVariable long id)
      throws IOException {
    var viewer = auth.require(authz);
    if (!bookVisible(viewer, id)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Path f =
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString() + ".jpg");
    if (!Files.exists(f)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_JPEG)
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(12)).cachePrivate())
        .body(Files.readAllBytes(f));
  }

  @PutMapping(value = "/books/{id}/cover", consumes = MediaType.IMAGE_JPEG_VALUE)
  Map<String, Object> saveCover(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody byte[] jpg)
      throws IOException {
    var user = auth.require(authz);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only admins and teachers can change covers");
    if (jpg.length < 4
        || jpg.length > 800_000
        || (jpg[0] & 0xFF) != 0xFF
        || (jpg[1] & 0xFF) != 0xD8)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "The cover must be a JPEG under 800 KB");
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Files.write(
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString() + ".jpg"),
        jpg);
    return Map.of("saved", true);
  }

  @PutMapping("/books/{id}/progress")
  Map<String, Object> saveBookProgress(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    if (!bookVisible(user, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This book has not been shared with you");
    Integer exists = db.queryForObject("select count(*) from books where id=?", Integer.class, id);
    if (exists == null || exists == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    int page = input.get("page") instanceof Number n ? Math.max(1, n.intValue()) : 1;
    if (input.get("pageCount") instanceof Number pc && pc.intValue() > 0) {
      db.update("update books set page_count=? where id=?", pc.intValue(), id);
      page = Math.min(page, pc.intValue());
    }
    var now = new java.sql.Timestamp(System.currentTimeMillis());
    Integer has =
        db.queryForObject(
            "select count(*) from book_progress where user_id=? and book_id=?",
            Integer.class,
            userId,
            id);
    if (has != null && has > 0)
      db.update(
          "update book_progress set last_page=?,updated_at=? where user_id=? and book_id=?",
          page,
          now,
          userId,
          id);
    else
      db.update(
          "insert into book_progress(user_id,book_id,last_page,updated_at) values(?,?,?,?)",
          userId,
          id,
          page,
          now);
    return Map.of("saved", true, "page", page);
  }

  @DeleteMapping("/books/{id}")
  Map<String, Object> deleteBook(
      @RequestHeader(value = "Authorization", required = false) String authz, @PathVariable long id)
      throws IOException {
    var user = auth.require(authz);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only admins and teachers can delete books");
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    db.update("delete from book_progress where book_id=?", id);
    db.update("delete from book_shares where book_id=?", id);
    db.update("delete from books where id=?", id);
    Files.deleteIfExists(
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString()));
    Files.deleteIfExists(
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString() + ".jpg"));
    return Map.of("deleted", true);
  }
}
