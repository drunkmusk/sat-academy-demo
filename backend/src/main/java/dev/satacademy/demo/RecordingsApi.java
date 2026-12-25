package dev.satacademy.demo;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/**
 * Class recordings: staff upload videos and share them with chosen students, who watch them in the
 * app and resume where they stopped. The video is streamed in pieces, so it starts at once and can
 * be skipped through.
 */
@RestController
@RequestMapping("/api")
public class RecordingsApi {
  private static final Map<String, String> TYPES =
      Map.of(
          "mp4", "video/mp4",
          "m4v", "video/mp4",
          "mov", "video/quicktime",
          "webm", "video/webm");
  private final JdbcTemplate db;
  private final AuthService auth;
  private final RecordingOptimizer optimizer;
  private final AccessApi access;

  public RecordingsApi(
      JdbcTemplate db, AuthService auth, RecordingOptimizer optimizer, AccessApi access) {
    this.db = db;
    this.auth = auth;
    this.optimizer = optimizer;
    this.access = access;
  }

  private static long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private static boolean isAdmin(Map<String, Object> u) {
    return ((List<?>) u.get("roles")).contains("ADMIN");
  }

  /** Staff open everything; a student needs a share or an approved request. */
  boolean visible(Map<String, Object> user, long id) {
    return access.has(user, "RECORDING", id);
  }

  @GetMapping("/recordings")
  List<Map<String, Object>> list(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    return db.query(
        "select r.*,p.position_seconds,p.updated_at progress_at from recordings r "
            + "left join recording_progress p on p.recording_id=r.id and p.user_id=? "
            + "order by r.uploaded_at desc,r.id desc",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          m.put("id", rs.getLong("id"));
          m.put("title", rs.getString("title"));
          m.put("description", Objects.toString(rs.getString("description"), ""));
          m.put("fileName", rs.getString("original_name"));
          m.put("sizeBytes", rs.getLong("size_bytes"));
          m.put("uploadedBy", rs.getString("uploaded_by"));
          m.put("uploadedAt", rs.getTimestamp("uploaded_at").toInstant().toString());
          m.put("position", rs.getObject("position_seconds"));
          String status = access.status(user, "RECORDING", rs.getLong("id"));
          m.put("access", status);
          // A locked recording shows only its title; no progress, cover or size details.
          boolean open = status.equals("APPROVED");
          m.put("hasPoster", open && Files.exists(RecordingOptimizer.posterPath(rs.getLong("id"))));
          if (!open) {
            m.put("position", null);
            m.put("description", "");
          }
          return m;
        },
        uid(user));
  }

  @PostMapping(value = "/recordings", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Map<String, Object> upload(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestPart("file") MultipartFile file,
      @RequestParam("title") String title,
      @RequestParam(value = "description", required = false) String description)
      throws IOException {
    var user = auth.require(authz);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only admins and teachers can upload recordings");
    if (title == null || title.isBlank() || title.length() > 300)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the recording a title");
    String original =
        Path.of(Objects.requireNonNullElse(file.getOriginalFilename(), "recording.mp4"))
            .getFileName()
            .toString();
    String ext =
        original.contains(".")
            ? original.substring(original.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)
            : "";
    String type = TYPES.get(ext);
    if (type == null)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Upload an MP4, MOV, M4V or WebM video");
    byte[] head = new byte[12];
    try (var in = file.getInputStream()) {
      int n = in.readNBytes(head, 0, 12);
      boolean iso = n >= 12 && head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p';
      boolean webm =
          n >= 4
              && (head[0] & 0xFF) == 0x1A
              && (head[1] & 0xFF) == 0x45
              && (head[2] & 0xFF) == 0xDF
              && (head[3] & 0xFF) == 0xA3;
      if (!(ext.equals("webm") ? webm : iso))
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST, "This file is not a valid " + ext.toUpperCase(Locale.ROOT));
    }
    Path dir = Uploads.DIR.resolve("recordings");
    Files.createDirectories(dir);
    String stored = UUID.randomUUID() + "." + ext;
    BooksApi.save(file, dir, stored);
    db.update(
        "insert into recordings(title,description,original_name,stored_name,content_type,size_bytes,uploaded_by) values(?,?,?,?,?,?,?)",
        title.trim(),
        description == null ? "" : description.trim(),
        original,
        stored,
        type,
        file.getSize(),
        user.get("name"));
    long id = db.queryForObject("select max(id) from recordings", Long.class);
    optimizer.enqueue(id);
    return Map.of("id", id, "saved", true);
  }

  /**
   * Streams the video; the browser asks for pieces (byte ranges) as the person watches or skips.
   */
  @GetMapping("/recordings/{id}/file")
  ResponseEntity<org.springframework.core.io.Resource> file(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var viewer = auth.require(authz);
    if (!visible(viewer, id))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "This recording has not been shared with you");
    var rows = db.queryForList("select stored_name,content_type from recordings where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Path f = Uploads.DIR.resolve("recordings").resolve(rows.get(0).get("stored_name").toString());
    if (!Files.exists(f)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType(rows.get(0).get("content_type").toString()))
        .header(HttpHeaders.ACCEPT_RANGES, "bytes")
        .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
        .header("X-Content-Type-Options", "nosniff")
        .cacheControl(CacheControl.noStore())
        .body(new org.springframework.core.io.FileSystemResource(f));
  }

  @GetMapping("/recordings/{id}/poster")
  ResponseEntity<org.springframework.core.io.Resource> poster(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var viewer = auth.require(authz);
    if (!visible(viewer, id)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    Path f = RecordingOptimizer.posterPath(id);
    if (!Files.exists(f)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_JPEG)
        .header("X-Content-Type-Options", "nosniff")
        .cacheControl(CacheControl.maxAge(java.time.Duration.ofHours(1)).cachePrivate())
        .body(new org.springframework.core.io.FileSystemResource(f));
  }

  /** Only admins rename recordings. */
  @PutMapping("/recordings/{id}")
  Map<String, Object> update(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    if (!isAdmin(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can rename recordings");
    Integer n = db.queryForObject("select count(*) from recordings where id=?", Integer.class, id);
    if (n == null || n == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    if (in.containsKey("title")) {
      String t = Objects.toString(in.get("title"), "").trim();
      if (t.isEmpty() || t.length() > 300)
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Give the recording a title");
      db.update("update recordings set title=? where id=?", t, id);
    }
    if (in.containsKey("description"))
      db.update(
          "update recordings set description=? where id=?",
          Objects.toString(in.get("description"), "").trim(),
          id);
    return Map.of("saved", true);
  }

  @PutMapping("/recordings/{id}/progress")
  Map<String, Object> progress(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(authz);
    if (!visible(user, id)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    int pos = in.get("position") instanceof Number p ? Math.max(0, p.intValue()) : 0;
    JdbcUpsert.write(
        db,
        "recording_progress(user_id,recording_id,position_seconds)",
        "user_id,recording_id",
        "?,?,?",
        uid(user),
        id,
        pos);
    return Map.of("saved", true);
  }

  @DeleteMapping("/recordings/{id}")
  Map<String, Object> delete(
      @RequestHeader(value = "Authorization", required = false) String authz, @PathVariable long id)
      throws IOException {
    var user = auth.require(authz);
    if (!((List<?>) user.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can delete recordings");
    var rows = db.queryForList("select stored_name from recordings where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    db.update("delete from recording_progress where recording_id=?", id);
    db.update("delete from recording_shares where recording_id=?", id);
    db.update("delete from access_grants where kind='RECORDING' and ref_id=?", id);
    db.update("delete from recordings where id=?", id);
    Files.deleteIfExists(
        Uploads.DIR.resolve("recordings").resolve(rows.get(0).get("stored_name").toString()));
    Files.deleteIfExists(RecordingOptimizer.posterPath(id));
    return Map.of("deleted", true);
  }
}
