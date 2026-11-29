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

/** Uploads and downloads of files shared in chats and assignments. */
@RestController
@RequestMapping("/api")
public class FilesApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  @org.springframework.beans.factory.annotation.Value("${app.public-mode:false}")
  private boolean publicMode;

  public FilesApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  /**
   * File types people may upload, and the type we serve them as. The browser's claimed type is
   * never trusted.
   */
  private static final Map<String, String> UPLOAD_TYPES =
      Map.ofEntries(
          Map.entry("pdf", "application/pdf"),
          Map.entry("png", "image/png"),
          Map.entry("jpg", "image/jpeg"),
          Map.entry("jpeg", "image/jpeg"),
          Map.entry("gif", "image/gif"),
          Map.entry("webp", "image/webp"),
          Map.entry("txt", "text/plain"),
          Map.entry("csv", "text/csv"),
          Map.entry("doc", "application/msword"),
          Map.entry(
              "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
          Map.entry("xls", "application/vnd.ms-excel"),
          Map.entry("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
          Map.entry("ppt", "application/vnd.ms-powerpoint"),
          Map.entry(
              "pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"));

  static String allowedUploadType(String extension) {
    return UPLOAD_TYPES.get(extension);
  }

  static boolean safeInline(String type, Path path) throws IOException {
    if (type == null || (!type.startsWith("image/") && !type.equals("application/pdf")))
      return false;
    byte[] bytes;
    try (var input = Files.newInputStream(path)) {
      bytes = input.readNBytes(16);
    }
    String head = new String(bytes, java.nio.charset.StandardCharsets.ISO_8859_1);
    return switch (type) {
      case "application/pdf" -> head.startsWith("%PDF-");
      case "image/png" -> head.startsWith("\u0089PNG\r\n\u001a\n");
      case "image/jpeg" ->
          bytes.length >= 3
              && bytes[0] == (byte) 0xff
              && bytes[1] == (byte) 0xd8
              && bytes[2] == (byte) 0xff;
      case "image/gif" -> head.startsWith("GIF87a") || head.startsWith("GIF89a");
      case "image/webp" ->
          head.startsWith("RIFF") && head.length() >= 12 && head.substring(8, 12).equals("WEBP");
      default -> false;
    };
  }

  private static final long MAX_UPLOAD_BYTES = 25L * 1024 * 1024;

  @PostMapping(value = "/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  Map<String, Object> upload(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestPart("file") MultipartFile file)
      throws IOException {
    var user = auth.require(authz);
    String original =
        Path.of(Objects.requireNonNullElse(file.getOriginalFilename(), "file"))
            .getFileName()
            .toString();
    String ext =
        original.contains(".")
            ? original.substring(original.lastIndexOf('.') + 1).toLowerCase()
            : "";
    String type = UPLOAD_TYPES.get(ext);
    if (type == null)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST,
          "This file type is not allowed. Use PDF, an image, or an Office document.");
    if (file.getSize() > MAX_UPLOAD_BYTES)
      throw new ResponseStatusException(
          HttpStatus.PAYLOAD_TOO_LARGE, "The file is larger than 25 MB.");
    String stored = UUID.randomUUID() + "." + ext; // the stored name never comes from the user
    Files.copy(file.getInputStream(), Uploads.DIR.resolve(stored));
    long id =
        JdbcInserts.id(
            db,
            "insert into files(original_name,stored_name,content_type,size_bytes,uploader) values(?,?,?,?,?)",
            original,
            stored,
            type,
            file.getSize(),
            user.get("name"));
    return Map.of("id", id, "name", original, "size", file.getSize(), "stored", true);
  }

  /**
   * Staff may open any file. A student may open files they uploaded, assignment material, and files
   * sent in chats they belong to.
   */
  private boolean canOpenFile(Map<String, Object> user, long fileId) {
    if (!auth.isStudent(user)) return true;
    Integer n =
        db.queryForObject(
            "select count(*) from files f where f.id=? and (f.uploader=? or exists(select 1 from assignments a where a.file_id=f.id) or exists(select 1 from messages m join chats c on c.name=m.conversation join chat_members cm on cm.chat_id=c.id where m.file_id=f.id and cm.member_name=?))",
            Integer.class,
            fileId,
            user.get("name"),
            user.get("name"));
    return n != null && n > 0;
  }

  @GetMapping("/files/{id}")
  ResponseEntity<byte[]> download(
      @RequestHeader(value = "Authorization", required = false) String authz, @PathVariable long id)
      throws IOException {
    if (publicMode) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var user = auth.require(authz);
    var rows =
        db.query(
            "select original_name,stored_name,content_type from files where id=?",
            (rs, n) ->
                Map.of(
                    "name",
                    rs.getString("original_name"),
                    "stored",
                    rs.getString("stored_name"),
                    "type",
                    Objects.toString(rs.getString("content_type"), "application/octet-stream")),
            id);
    if (rows.isEmpty() || !canOpenFile(user, id))
      throw new ResponseStatusException(
          HttpStatus.NOT_FOUND); // same answer for "missing" and "not yours"
    var f = rows.get(0);
    Path path = Uploads.DIR.resolve(f.get("stored")).normalize();
    if (!path.startsWith(Uploads.DIR) || !Files.isRegularFile(path))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    boolean inline = safeInline(f.get("type"), path);
    var disposition =
        (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
            .filename(f.get("name"), java.nio.charset.StandardCharsets.UTF_8)
            .build();
    return ResponseEntity.ok()
        .contentType(
            inline ? MediaType.parseMediaType(f.get("type")) : MediaType.APPLICATION_OCTET_STREAM)
        .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
        .body(Files.readAllBytes(path));
  }
}
