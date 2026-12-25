package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/** The PDF library: upload, covers, reading progress. */
@RestController
@RequestMapping("/api")
public class BooksApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  private final BookPages pages;

  public BooksApi(JdbcTemplate db, AuthService auth, BookPages pages) {
    this.db = db;
    this.auth = auth;
    this.pages = pages;
  }

  /** Students only see books shared with them; staff see the whole library. */
  boolean bookVisible(Map<String, Object> user, long bookId) {
    if (!auth.isStudent(user)) return true;
    long uid = ((Number) user.get("id")).longValue();
    Integer n =
        db.queryForObject(
            "select count(*) from book_shares where book_id=? and user_id=?",
            Integer.class,
            bookId,
            uid);
    if (n != null && n > 0) return true;
    Integer viaFolder =
        db.queryForObject(
            "select count(*) from books b join book_folder_shares f on f.folder_id=b.folder_id where b.id=? and f.user_id=?",
            Integer.class,
            bookId,
            uid);
    return viaFolder != null && viaFolder > 0;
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
    m.put("folderId", rs.getObject("folder_id"));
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
                ? "where (exists(select 1 from book_shares sh where sh.book_id=b.id and sh.user_id=?) "
                    + "or exists(select 1 from book_folder_shares fs where fs.folder_id=b.folder_id and fs.user_id=?)) "
                : "")
            + "order by b.uploaded_at desc,b.id desc",
        (rs, n) -> bookRow(rs),
        auth.isStudent(user) ? new Object[] {userId, userId, userId} : new Object[] {userId});
  }

  private static boolean isAdmin(Map<String, Object> user) {
    return ((List<?>) user.get("roles")).contains("ADMIN");
  }

  /**
   * Rename a book and/or move it into a folder. Admins only: a folder can open books to students.
   */
  @PutMapping("/books/{id}")
  Map<String, Object> updateBook(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    if (auth.isStudent(user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    if (in.containsKey("folderId") && !isAdmin(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can move books");
    Integer exists = db.queryForObject("select count(*) from books where id=?", Integer.class, id);
    if (exists == null || exists == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    if (in.containsKey("title") || in.containsKey("description")) {
      if (!isAdmin(user))
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can rename books");
      if (in.containsKey("title")) {
        String t = Objects.toString(in.get("title"), "").trim();
        if (t.isEmpty() || t.length() > 300)
          throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the book a title");
        db.update("update books set title=? where id=?", t, id);
      }
      if (in.containsKey("description"))
        db.update(
            "update books set description=? where id=?",
            Objects.toString(in.get("description"), "").trim(),
            id);
    }
    if (in.containsKey("folderId")) {
      Long folder = in.get("folderId") instanceof Number n ? n.longValue() : null;
      if (folder != null) requireFolder(folder);
      db.update("update books set folder_id=? where id=?", folder, id);
    }
    return Map.of("saved", true);
  }

  // ---------------------------------------------------------------- folders
  private void requireFolder(long id) {
    Integer n =
        db.queryForObject("select count(*) from book_folders where id=?", Integer.class, id);
    if (n == null || n == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Folder not found");
  }

  /**
   * Staff see every folder; a student sees the folders shared with them or holding a book shared
   * with them.
   */
  @GetMapping("/book-folders")
  List<Map<String, Object>> folders(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    String sql =
        "select f.id,f.name,(select count(*) from books b where b.folder_id=f.id) books from book_folders f ";
    RowMapper<Map<String, Object>> row =
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          m.put("id", rs.getLong("id"));
          m.put("name", rs.getString("name"));
          m.put("books", rs.getInt("books"));
          return m;
        };
    if (!auth.isStudent(user)) return db.query(sql + "order by lower(f.name),f.id", row);
    return db.query(
        sql
            + "where exists(select 1 from book_folder_shares fs where fs.folder_id=f.id and fs.user_id=?) "
            + "or exists(select 1 from books b join book_shares sh on sh.book_id=b.id where b.folder_id=f.id and sh.user_id=?) "
            + "order by lower(f.name),f.id",
        row,
        userId,
        userId);
  }

  @PostMapping("/book-folders")
  Map<String, Object> createFolder(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    if (auth.isStudent(user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    String name = Objects.toString(in.get("name"), "").trim();
    if (name.isEmpty() || name.length() > 200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the folder a name");
    db.update("insert into book_folders(name,created_by) values(?,?)", name, user.get("name"));
    return Map.of("id", db.queryForObject("select max(id) from book_folders", Long.class));
  }

  @PutMapping("/book-folders/{id}")
  Map<String, Object> renameFolder(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    if (!isAdmin(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can rename folders");
    requireFolder(id);
    String name = Objects.toString(in.get("name"), "").trim();
    if (name.isEmpty() || name.length() > 200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the folder a name");
    db.update("update book_folders set name=? where id=?", name, id);
    return Map.of("saved", true);
  }

  /** Deleting a folder never deletes books: they go back to the main library. */
  @DeleteMapping("/book-folders/{id}")
  Map<String, Object> deleteFolder(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var user = auth.require(authz);
    if (!isAdmin(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can delete folders");
    requireFolder(id);
    db.update("update books set folder_id=null where folder_id=?", id);
    db.update("delete from book_folder_shares where folder_id=?", id);
    db.update("delete from book_folders where id=?", id);
    return Map.of("deleted", true);
  }

  @PostMapping(value = "/books", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Map<String, Object> uploadBook(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestPart("file") MultipartFile file,
      @RequestParam("title") String title,
      @RequestParam(value = "description", required = false) String description,
      @RequestParam(value = "folderId", required = false) Long folderId)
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
    if (folderId != null) requireFolder(folderId);
    Path dir = Uploads.DIR.resolve("books");
    Files.createDirectories(dir);
    String stored = UUID.randomUUID() + ".pdf";
    save(file, dir, stored);
    String original =
        Path.of(Objects.requireNonNullElse(file.getOriginalFilename(), "book.pdf"))
            .getFileName()
            .toString();
    db.update(
        "insert into books(title,description,original_name,stored_name,size_bytes,uploaded_by,folder_id) values(?,?,?,?,?,?,?)",
        title.trim(),
        description == null ? "" : description.trim(),
        original,
        stored,
        file.getSize(),
        user.get("name"),
        folderId);
    Long id = db.queryForObject("select max(id) from books", Long.class);
    pages.enqueue(id);
    return Map.of("id", id, "saved", true);
  }

  /** Kept free so the database dumps, covers and chat files can still be written. */
  private static final long SPARE_BYTES = 10L * 1024 * 1024;

  /**
   * Writes the PDF to the uploads disk. There is no limit on how many books or how large, so a full
   * disk is the one real limit: say so plainly, and never leave a half-written file taking up
   * space.
   */
  static void save(MultipartFile file, Path dir, String stored) throws IOException {
    long free = Files.getFileStore(dir).getUsableSpace();
    if (free < file.getSize() + SPARE_BYTES) throw storageFull(file.getSize(), free);
    Path target = dir.resolve(stored);
    try {
      file.transferTo(target.toAbsolutePath());
    } catch (IOException e) {
      Files.deleteIfExists(target);
      long left = Files.getFileStore(dir).getUsableSpace();
      if (left < file.getSize() + SPARE_BYTES) throw storageFull(file.getSize(), left);
      throw e;
    }
  }

  private static ResponseStatusException storageFull(long needed, long free) {
    return new ResponseStatusException(
        HttpStatus.INSUFFICIENT_STORAGE,
        "The storage disk is full: this file needs "
            + (needed / 1_000_000 + 1)
            + " MB and "
            + free / 1_000_000
            + " MB is free. Delete an unused book or ask for more storage.");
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
    // The file name may be Armenian or Russian: encode it (RFC 5987) so the server does not drop
    // the header.
    String disposition =
        org.springframework.http.ContentDisposition.inline()
            .filename(
                rows.get(0).get("original_name").toString().replaceAll("[\\r\\n]", " "),
                java.nio.charset.StandardCharsets.UTF_8)
            .build()
            .toString();
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_PDF)
        .header(HttpHeaders.CONTENT_DISPOSITION, disposition)
        .header(HttpHeaders.ACCEPT_RANGES, "bytes")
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
    if (!isAdmin(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can delete books");
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    db.update("delete from book_progress where book_id=?", id);
    db.update("delete from book_annotations where book_id=?", id);
    db.update("delete from book_shares where book_id=?", id);
    db.update("delete from books where id=?", id);
    pages.delete(rows.get(0).get("stored_name").toString());
    Files.deleteIfExists(
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString()));
    Files.deleteIfExists(
        Uploads.DIR.resolve("books").resolve(rows.get(0).get("stored_name").toString() + ".jpg"));
    return Map.of("deleted", true);
  }

  // ---------------------------------------------------------------- page pictures
  /** Whether this book's pages have been prepared as pictures, and their shapes. */
  @GetMapping("/books/{id}/pages")
  Map<String, Object> bookPages(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var info = pages.info(readableBook(authz, id));
    if (info.isEmpty()) return Map.of("ready", false);
    return Map.of("ready", true, "ratios", info.get().ratios());
  }

  @GetMapping("/books/{id}/pages/{page}")
  ResponseEntity<org.springframework.core.io.Resource> bookPage(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @PathVariable int page,
      @RequestParam(value = "size", defaultValue = "s") String size) {
    String stored = readableBook(authz, id);
    if (!BookPages.SIZES.containsKey(size)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Path file = BookPages.picture(stored, size, page);
    if (!Files.isRegularFile(file)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    // A page never changes, so the reader's own device may keep it; shared caches may not.
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_JPEG)
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate())
        .body(new org.springframework.core.io.FileSystemResource(file));
  }

  /** The stored file name of a book the signed-in person may read; refuses otherwise. */
  private String readableBook(String authz, long id) {
    var viewer = auth.require(authz);
    if (!bookVisible(viewer, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This book has not been shared with you");
    var rows = db.queryForList("select stored_name from books where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return rows.get(0).get("stored_name").toString();
  }

  // ---------------------------------------------------------------- private annotations
  /** Everything the signed-in person has drawn or written on this book, by page number. */
  @GetMapping("/books/{id}/annotations")
  Map<String, Object> annotations(
      @RequestHeader(value = "Authorization", required = false) String authz, @PathVariable long id)
      throws IOException {
    var user = auth.require(authz);
    if (!bookVisible(user, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This book has not been shared with you");
    var out = new LinkedHashMap<String, Object>();
    var mapper = new ObjectMapper();
    for (var r :
        db.queryForList(
            "select page,data from book_annotations where user_id=? and book_id=? order by page",
            ((Number) user.get("id")).longValue(),
            id)) {
      try {
        out.put(String.valueOf(r.get("PAGE")), mapper.readTree(String.valueOf(r.get("DATA"))));
      } catch (Exception ignored) {
        // a damaged page is skipped rather than blocking the book
      }
    }
    return out;
  }

  /** Replaces the person's marks on one page. An empty list removes them. */
  @PutMapping("/books/{id}/annotations/{page}")
  Map<String, Object> saveAnnotations(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @PathVariable int page,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var user = auth.require(authz);
    if (!bookVisible(user, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This book has not been shared with you");
    if (page < 1 || page > 20000)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown page");
    Object items = in.get("items");
    if (!(items instanceof List<?> list))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Send the list of marks");
    long uid = ((Number) user.get("id")).longValue();
    if (list.isEmpty()) {
      db.update(
          "delete from book_annotations where user_id=? and book_id=? and page=?", uid, id, page);
      return Map.of("saved", true, "count", 0);
    }
    if (list.size() > 3000)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Too many marks on one page");
    String json = new ObjectMapper().writeValueAsString(list);
    if (json.length() > 600_000)
      throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Too much on one page");
    JdbcUpsert.write(
        db,
        "book_annotations(user_id,book_id,page,data)",
        "user_id,book_id,page",
        "?,?,?,?",
        uid,
        id,
        page,
        json);
    return Map.of("saved", true, "count", list.size());
  }
}
