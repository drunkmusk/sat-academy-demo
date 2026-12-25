package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** What the app loads at start-up, and marking notifications as read. */
@RestController
@RequestMapping("/api")
public class WorkspaceApi {
  private final JdbcTemplate db;
  private final AuthService auth;

  @org.springframework.beans.factory.annotation.Value("${app.features.tests-only:false}")
  private boolean testsOnly;

  public WorkspaceApi(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  @GetMapping("/bootstrap")
  Map<String, Object> bootstrap(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    if (testsOnly || !StaffScope.admin(user)) return scopedBootstrap(user);
    var students =
        db.query(
            "select s.*,u.name,u.email,(select count(*) from attendance a where a.student_id=s.id and a.status='PRESENT' and a.attended_on > coalesce((select max(p.paid_on) from payments p where p.student_id=s.id),date '1900-01-01')) active_count from students s join users u on u.id=s.user_id order by u.name",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              m.put("id", rs.getLong("id"));
              m.put("name", rs.getString("name"));
              m.put("email", rs.getString("email"));
              m.put("group", rs.getString("group_name"));
              m.put("teacher", rs.getString("teacher_name"));
              m.put("schedule", rs.getString("schedule"));
              m.put("price", rs.getBigDecimal("lesson_price"));
              m.put("count", rs.getInt("active_count"));
              m.put("target", rs.getInt("target_count"));
              m.put("status", rs.getString("status"));
              m.put("startDate", Objects.toString(rs.getDate("start_date"), null));
              m.put("endDate", Objects.toString(rs.getDate("end_date"), null));
              m.put("finalScore", rs.getString("final_score"));
              m.put("phone", rs.getString("phone"));
              m.put("emergencyName", rs.getString("emergency_name"));
              m.put("emergencyPhone", rs.getString("emergency_phone"));
              m.put("archiveNotes", rs.getString("archive_notes"));
              return m;
            });
    var chats =
        db.query(
            "select * from chats order by chat_type,name",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              m.put("id", rs.getLong("id"));
              m.put("name", rs.getString("name"));
              m.put("type", rs.getString("chat_type"));
              m.put("createdBy", rs.getString("created_by"));
              m.put(
                  "members",
                  db.queryForList(
                      "select member_name from chat_members where chat_id=? order by member_name",
                      String.class,
                      rs.getLong("id")));
              return m;
            });
    var messages =
        db.query(
            "select m.*,f.original_name file_name from messages m left join files f on f.id=m.file_id order by m.sent_at",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              m.put("id", rs.getLong("id"));
              m.put("conversation", rs.getString("conversation"));
              m.put("sender", rs.getString("sender"));
              m.put("body", Objects.toString(rs.getString("body"), ""));
              m.put("fileId", rs.getObject("file_id"));
              m.put("fileName", rs.getString("file_name"));
              m.put("sentAt", rs.getTimestamp("sent_at").toInstant().toString());
              return m;
            });
    var groups =
        db.query(
            "select * from tuition_groups order by name",
            (rs, n) ->
                Map.of(
                    "id",
                    rs.getLong("id"),
                    "name",
                    rs.getString("name"),
                    "schedule",
                    rs.getString("schedule"),
                    "room",
                    rs.getString("room"),
                    "teacher",
                    rs.getString("teacher")));
    var notifications =
        db.query(
            "select * from notifications where recipient=? order by created_at desc",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              m.put("id", rs.getLong("id"));
              m.put("body", rs.getString("body"));
              m.put("type", rs.getString("notification_type"));
              m.put("targetId", rs.getObject("target_id"));
              m.put("targetRef", rs.getString("target_ref"));
              m.put("read", rs.getBoolean("read_flag"));
              m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
              return m;
            },
            user.get("name"));
    var assignments =
        db.query(
            "select a.*,f.original_name file_name from assignments a left join files f on f.id=a.file_id order by a.created_at desc",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              m.put("id", rs.getLong("id"));
              m.put("title", rs.getString("title"));
              m.put("student", rs.getString("student_name"));
              m.put("group", rs.getString("group_name"));
              m.put("due", rs.getDate("due_on") == null ? null : rs.getDate("due_on").toString());
              m.put("details", rs.getString("details"));
              m.put("fileId", rs.getObject("file_id"));
              m.put("fileName", rs.getString("file_name"));
              return m;
            });
    var files =
        db.query(
            "select * from files order by uploaded_at desc",
            (rs, n) ->
                Map.of(
                    "id",
                    rs.getLong("id"),
                    "name",
                    rs.getString("original_name"),
                    "contentType",
                    Objects.toString(rs.getString("content_type"), "application/octet-stream"),
                    "size",
                    rs.getLong("size_bytes"),
                    "uploader",
                    rs.getString("uploader"),
                    "uploadedAt",
                    rs.getTimestamp("uploaded_at").toInstant().toString()));
    var attendance =
        db.query(
            "select a.id,a.student_id,a.attended_on,a.status from attendance a order by a.attended_on desc",
            (rs, n) ->
                Map.of(
                    "id",
                    rs.getLong("id"),
                    "studentId",
                    rs.getLong("student_id"),
                    "date",
                    rs.getDate("attended_on").toString(),
                    "status",
                    rs.getString("status")));
    var payments =
        db.query(
            "select * from payments order by paid_on desc,id desc",
            (rs, n) ->
                Map.of(
                    "id",
                    rs.getLong("id"),
                    "studentId",
                    rs.getLong("student_id"),
                    "date",
                    rs.getDate("paid_on").toString(),
                    "amount",
                    rs.getBigDecimal("amount"),
                    "currency",
                    rs.getString("currency"),
                    "comment",
                    Objects.toString(rs.getString("comment"), "")));
    long
        due =
            students.stream()
                .filter(
                    s ->
                        "ACTIVE".equals(s.get("status"))
                            && ((Number) s.get("count")).intValue() >= 9)
                .count(),
        active = students.stream().filter(s -> "ACTIVE".equals(s.get("status"))).count();
    var result = new LinkedHashMap<String, Object>();
    result.put("user", user);
    result.put("students", students);
    result.put("chats", chats);
    result.put("messages", messages);
    result.put("groups", groups);
    result.put("notifications", notifications);
    result.put("assignments", assignments);
    result.put("files", files);
    result.put("attendance", attendance);
    result.put("payments", payments);
    result.put(
        "stats", Map.of("activeStudents", active, "unreadMessages", 0, "paymentDueSoon", due));
    return result;
  }

  private Map<String, Object> scopedBootstrap(Map<String, Object> user) {
    var result = new LinkedHashMap<String, Object>();
    result.put("user", user);
    for (String key :
        List.of(
            "students",
            "chats",
            "messages",
            "groups",
            "notifications",
            "assignments",
            "files",
            "attendance",
            "payments")) {
      result.put(key, List.of());
    }
    result.put("stats", Map.of("activeStudents", 0, "unreadMessages", 0, "paymentDueSoon", 0));
    result.put("testsOnly", testsOnly);
    return result;
  }

  @PostMapping("/notifications/read")
  Map<String, Object> readNotifications(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    db.update("update notifications set read_flag=true where recipient=?", user.get("name"));
    return Map.of("saved", true);
  }

  @PostMapping("/notifications/{id}/read")
  Map<String, Object> readNotification(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var user = auth.require(authz);
    db.update(
        "update notifications set read_flag=true where id=? and recipient=?", id, user.get("name"));
    return Map.of("saved", true);
  }
}
