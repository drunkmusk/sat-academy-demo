package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.math.*;
import java.nio.file.*;
import java.sql.Date;
import java.time.LocalDate;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * The staff workspace: dashboard data, messages, attendance, payments, groups, students,
 * assignments, notifications.
 */
@RestController
@RequestMapping("/api")
public class WorkspaceApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final AccountRegistry registry;

  @org.springframework.beans.factory.annotation.Value("${app.features.tests-only:false}")
  private boolean testsOnly;

  public WorkspaceApi(JdbcTemplate db, AuthService auth, AccountRegistry registry) {
    this.db = db;
    this.auth = auth;
    this.registry = registry;
  }

  private int activeAttendanceCount(long studentId) {
    Integer count =
        db.queryForObject(
            "select count(*) from attendance a where a.student_id=? and a.status='PRESENT' and a.attended_on > coalesce((select max(p.paid_on) from payments p where p.student_id=?),date '1900-01-01')",
            Integer.class,
            studentId,
            studentId);
    return Objects.requireNonNullElse(count, 0);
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

  @PostMapping("/messages")
  Map<String, Object> message(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    String conversation = input.get("conversation").toString();
    boolean student = ((List<?>) user.get("roles")).contains("STUDENT");
    if (student) {
      Integer member =
          db.queryForObject(
              "select count(*) from chat_members cm join chats c on c.id=cm.chat_id where c.name=? and cm.member_name=?",
              Integer.class,
              conversation,
              user.get("name"));
      if (member == null || member == 0)
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not a member of this chat");
    }
    Object fileId = input.get("fileId");
    db.update(
        "insert into messages(conversation,sender,body,file_id) values(?,?,?,?)",
        conversation,
        user.get("name"),
        Objects.toString(input.get("body"), ""),
        fileId == null ? null : ((Number) fileId).longValue());
    if (student && fileId != null) {
      String fileName =
          db.queryForObject(
              "select original_name from files where id=?",
              String.class,
              ((Number) fileId).longValue());
      Long studentId =
          db.queryForObject(
              "select s.id from students s join users u on u.id=s.user_id where u.name=?",
              Long.class,
              user.get("name"));
      var teachers =
          db.queryForList(
              "select distinct cm.member_name from chat_members cm join chats c on c.id=cm.chat_id join users u on u.name=cm.member_name where c.name=? and u.roles like '%TEACHER%'",
              String.class, conversation);
      for (String teacher : teachers)
        db.update(
            "insert into notifications(recipient,body,notification_type,target_id,target_ref) values(?,?,?,?,?)",
            teacher,
            user.get("name") + " submitted " + fileName,
            "SUBMISSION",
            studentId,
            conversation);
    }
    return Map.of("saved", true);
  }

  @PostMapping("/chats")
  Map<String, Object> createChat(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    if (((List<?>) user.get("roles")).contains("STUDENT"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Students cannot create chats");
    String name = Objects.toString(input.get("name"), "").trim();
    if (name.isBlank())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Chat name is required");
    long chatId = registry.addChat(name, "GROUP", user.get("name").toString());
    registry.addMember(chatId, user.get("name").toString());
    if (input.get("memberIds") instanceof List<?> ids)
      for (Object memberId : ids) {
        String memberName =
            db.queryForObject(
                "select u.name from students s join users u on u.id=s.user_id where s.id=?",
                String.class,
                ((Number) memberId).longValue());
        registry.addMember(chatId, memberName);
      }
    return Map.of("saved", true, "id", chatId);
  }

  @DeleteMapping("/chats/{id}")
  Map<String, Object> deleteChat(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    var user = auth.require(authz);
    if (((List<?>) user.get("roles")).contains("STUDENT"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Students cannot delete chats");
    String type = db.queryForObject("select chat_type from chats where id=?", String.class, id);
    if (!"GROUP".equals(type))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Default student chats cannot be deleted");
    String name = db.queryForObject("select name from chats where id=?", String.class, id);
    db.update("delete from messages where conversation=?", name);
    db.update("delete from chat_members where chat_id=?", id);
    db.update("delete from chats where id=?", id);
    return Map.of("deleted", true);
  }

  @PostMapping("/attendance")
  Map<String, Object> attendance(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    auth.requireStaff(authz);
    long studentId = ((Number) input.get("studentId")).longValue();
    int before = activeAttendanceCount(studentId);
    Date attendedOn =
        Date.valueOf(input.getOrDefault("date", LocalDate.now().toString()).toString());
    String status = input.get("status").toString().toUpperCase();
    Integer existing =
        db.queryForObject(
            "select count(*) from attendance where student_id=? and attended_on=?",
            Integer.class,
            studentId,
            attendedOn);
    if (existing != null && existing > 0)
      db.update(
          "update attendance set status=? where student_id=? and attended_on=?",
          status,
          studentId,
          attendedOn);
    else
      db.update(
          "insert into attendance(student_id,attended_on,status) values(?,?,?)",
          studentId,
          attendedOn,
          status);
    int after = activeAttendanceCount(studentId),
        target =
            Objects.requireNonNullElse(
                db.queryForObject(
                    "select target_count from students where id=?", Integer.class, studentId),
                10);
    if (before < target && after >= target) {
      var info =
          db.queryForMap(
              "select u.name student,s.teacher_name teacher from students s join users u on u.id=s.user_id where s.id=?",
              studentId);
      db.update(
          "insert into notifications(recipient,body,notification_type,target_id) values(?,?,?,?)",
          info.get("teacher"),
          info.get("student") + " reached " + target + " participations",
          "PAYMENT_THRESHOLD",
          studentId);
    }
    return Map.of("saved", true);
  }

  @PostMapping("/payments")
  Map<String, Object> payment(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    auth.requireStaff(authz);
    if (input.get("amount") == null || input.get("amount").toString().isBlank())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment amount is required");
    db.update(
        "insert into payments(student_id,paid_on,amount,currency,comment) values(?,?,?,?,?)",
        ((Number) input.get("studentId")).longValue(),
        Date.valueOf(input.get("date").toString()),
        new java.math.BigDecimal(input.get("amount").toString()),
        Objects.toString(input.getOrDefault("currency", "AMD")),
        Objects.toString(input.getOrDefault("comment", "")));
    return Map.of("saved", true);
  }

  @PostMapping("/groups")
  Map<String, Object> saveGroup(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    auth.requireStaff(authz);
    Object id = input.get("id");
    String oldName = null;
    if (id == null)
      db.update(
          "insert into tuition_groups(name,schedule,room,teacher) values(?,?,?,?)",
          input.get("name"),
          input.get("schedule"),
          input.get("room"),
          input.get("teacher"));
    else {
      oldName =
          db.queryForObject(
              "select name from tuition_groups where id=?",
              String.class,
              ((Number) id).longValue());
      db.update(
          "update tuition_groups set name=?,schedule=?,room=? where id=?",
          input.get("name"),
          input.get("schedule"),
          input.get("room"),
          ((Number) id).longValue());
    }
    if (input.get("memberIds") instanceof List<?> ids) {
      if (oldName != null)
        db.update("update students set group_name='Unassigned' where group_name=?", oldName);
      for (Object memberId : ids)
        db.update(
            "update students set group_name=? where id=?",
            input.get("name"),
            ((Number) memberId).longValue());
    }
    return Map.of("saved", true);
  }

  @DeleteMapping("/groups/{id}")
  Map<String, Object> deleteGroup(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id) {
    auth.requireStaff(authz);
    db.update("delete from tuition_groups where id=?", id);
    return Map.of("deleted", true);
  }

  @PutMapping("/students/{id}")
  Map<String, Object> updateStudent(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    if (((List<?>) user.get("roles")).contains("STUDENT"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers can edit student reports");
    db.update(
        "update students set final_score=?,phone=?,emergency_name=?,emergency_phone=?,lesson_price=?,archive_notes=?,schedule=? where id=?",
        input.get("finalScore"),
        input.get("phone"),
        input.get("emergencyName"),
        input.get("emergencyPhone"),
        input.get("price"),
        input.get("archiveNotes"),
        input.get("schedule"),
        id);
    return Map.of("saved", true);
  }

  @PutMapping("/schedule/{kind}/{id}")
  Map<String, Object> updateSchedule(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable String kind,
      @PathVariable long id,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    if (((List<?>) user.get("roles")).contains("STUDENT"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers can reschedule lessons");
    String schedule = Objects.toString(input.get("schedule"), "");
    if ("student".equals(kind))
      db.update("update students set schedule=? where id=?", schedule, id);
    else if ("group".equals(kind))
      db.update("update tuition_groups set schedule=? where id=?", schedule, id);
    else throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown schedule type");
    return Map.of("saved", true);
  }

  @Transactional
  @PostMapping("/students/{id}/archive")
  Map<String, Object> archiveStudent(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long id,
      @RequestBody Map<String, Object> input) {
    var user = auth.require(authz);
    if (!((List<?>) user.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only an admin can archive a student");
    if (!"CONFIRM".equals(input.get("confirmation")))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Type CONFIRM to archive");
    String studentName =
        db.queryForObject(
            "select u.name from students s join users u on u.id=s.user_id where s.id=?",
            String.class,
            id);
    var privateChats =
        db.queryForList(
            "select distinct c.id from chats c join chat_members cm on cm.chat_id=c.id where c.chat_type='PRIVATE' and cm.member_name=?",
            Long.class,
            studentName);
    for (Long chatId : privateChats) {
      String chatName =
          db.queryForObject("select name from chats where id=?", String.class, chatId);
      db.update("delete from messages where conversation=?", chatName);
      db.update("delete from chat_members where chat_id=?", chatId);
      db.update("delete from chats where id=?", chatId);
    }
    db.update("delete from chat_members where member_name=?", studentName);
    db.update(
        "update students set status='PASSIVE',end_date=?,final_score=?,phone=?,emergency_name=?,emergency_phone=?,lesson_price=?,archive_notes=?,group_name='Unassigned' where id=?",
        Date.valueOf(input.get("endDate").toString()),
        input.get("finalScore"),
        input.get("phone"),
        input.get("emergencyName"),
        input.get("emergencyPhone"),
        input.get("price"),
        input.get("archiveNotes"),
        id);
    return Map.of("archived", true, "privateChatDeleted", !privateChats.isEmpty());
  }

  @PostMapping("/assignments")
  Map<String, Object> assignment(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @RequestBody Map<String, Object> input) {
    var user = auth.requireStaff(authz);
    Object due = input.get("due"), fileId = input.get("fileId");
    db.update(
        "insert into assignments(title,student_name,group_name,due_on,details,file_id,created_by) values(?,?,?,?,?,?,?)",
        input.get("title"),
        input.get("student"),
        input.get("group"),
        due == null || due.toString().isBlank() ? null : Date.valueOf(due.toString()),
        input.get("details"),
        fileId == null || fileId.toString().isBlank() ? null : ((Number) fileId).longValue(),
        user.get("name"));
    return Map.of("saved", true);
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
