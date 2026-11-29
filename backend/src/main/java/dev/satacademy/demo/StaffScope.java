package dev.satacademy.demo;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Which students a staff member can see: a teacher sees their own, an admin sees everyone
 * (optionally narrowed to one teacher).
 */
@Component
public class StaffScope {
  private final JdbcTemplate db;
  private final AccountsApi accounts;

  public StaffScope(JdbcTemplate db, AccountsApi accounts) {
    this.db = db;
    this.accounts = accounts;
  }

  static long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  static boolean admin(Map<String, Object> u) {
    return ((List<?>) u.get("roles")).contains("ADMIN");
  }

  static boolean staff(Map<String, Object> u) {
    return admin(u) || ((List<?>) u.get("roles")).contains("TEACHER");
  }

  /** Active, activated students (id, name, email, created_at). */
  public List<Map<String, Object>> students(Map<String, Object> user, Long teacherId) {
    accounts.ensureSeed();
    if (admin(user)) {
      if (teacherId == null)
        return db.queryForList(
            "select id,name,email,created_at from users where roles='STUDENT' and status='ACTIVE' and activated=true order by name");
      return db.queryForList(
          "select u.id,u.name,u.email,u.created_at from users u where u.roles='STUDENT' and u.status='ACTIVE' and u.activated=true and exists(select 1 from teacher_students t where t.teacher_id=? and t.student_id=u.id) order by u.name",
          teacherId);
    }
    return db.queryForList(
        "select u.id,u.name,u.email,u.created_at from users u where u.roles='STUDENT' and u.status='ACTIVE' and u.activated=true and exists(select 1 from teacher_students t where t.teacher_id=? and t.student_id=u.id) order by u.name",
        uid(user));
  }

  /**
   * Every student linked to the person, including inactive ones, so money already received is never
   * lost from the totals.
   */
  public List<Map<String, Object>> allStudents(Map<String, Object> user, Long teacherId) {
    accounts.ensureSeed();
    boolean admin = admin(user);
    if (admin && teacherId == null)
      return db.queryForList(
          "select id,name,status from users where roles='STUDENT' order by name");
    long t = admin ? teacherId : uid(user);
    return db.queryForList(
        "select u.id,u.name,u.status from users u where u.roles='STUDENT' and exists(select 1 from teacher_students s where s.teacher_id=? and s.student_id=u.id) order by u.name",
        t);
  }

  public static String in(Collection<Long> ids) {
    return ids.isEmpty()
        ? "-1"
        : ids.stream().map(String::valueOf).collect(java.util.stream.Collectors.joining(","));
  }
}
