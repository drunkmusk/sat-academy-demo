package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.math.*;
import java.nio.file.*;
import java.sql.Date;
import java.time.LocalDate;
import java.util.*;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/**
 * Fills an empty database with the demo school: accounts, students, chats, original sample question
 * banks and practice tests (see {@link DemoContentSeeder}).
 */
@Configuration
@ConditionalOnProperty(name = "app.demo-seed.enabled", havingValue = "true", matchIfMissing = true)
public class DemoSeed {
  private final JdbcTemplate db;
  private final ObjectMapper json;
  private final Qb2Store store;
  private final AccountRegistry registry;
  private final DemoContentSeeder content;

  @org.springframework.beans.factory.annotation.Value("${app.review-password:}")
  private String reviewPassword;

  @org.springframework.beans.factory.annotation.Value("${app.review-admin-password:}")
  private String reviewAdminPassword;

  public DemoSeed(
      JdbcTemplate db,
      ObjectMapper json,
      Qb2Store store,
      AccountRegistry registry,
      DemoContentSeeder content) {
    this.db = db;
    this.json = json;
    this.store = store;
    this.registry = registry;
    this.content = content;
  }

  private String seedPw(String fallback, boolean admin) {
    String p = admin && !reviewAdminPassword.isBlank() ? reviewAdminPassword : reviewPassword;
    return p.isBlank() ? fallback : p;
  }

  @Bean
  CommandLineRunner seed(JdbcTemplate db) {
    return args -> {
      Integer existing = db.queryForObject("select count(*) from users", Integer.class);
      if (existing != null && existing > 0)
        return; // a persistent database already has its people: seed only an empty one
      registry.addUser(
          "admin@demo.test", seedPw("Admin123!", true), "Alex Morgan", "ADMIN,TEACHER", "EN");
      registry.addUser(
          "teacher@demo.test", seedPw("Teacher123!", false), "Sam Rivera", "TEACHER", "HY");
      long lilit =
          addStudent(
              "lilit@student.test",
              seedPw("Student123!", false),
              "Lilit Harutyunyan",
              "SAT Math · Tue/Thu",
              9);
      long aram =
          addStudent(
              "aram@student.test",
              seedPw("Student123!", false),
              "Aram Petrosyan",
              "SAT Math · Saturday",
              10);
      long mane =
          addStudent(
              "mane@student.test",
              seedPw("Student123!", false),
              "Mane Grigoryan",
              "Admissions · 1:1",
              3);
      long david =
          addStudent(
              "david@student.test",
              seedPw("Student123!", false),
              "David Sargsyan",
              "SAT Math · Tue/Thu",
              6);
      db.update("update students set schedule=? where id=?", "TTh 15:00", lilit);
      db.update("update students set schedule=? where id=?", "Sa 12:00", aram);
      db.update("update students set schedule=? where id=?", "W 17:00", mane);
      db.update("update students set schedule=? where id=?", "TTh 15:00", david);
      db.update(
          "update students set phone=?,emergency_name=?,emergency_phone=?,lesson_price=? where id=?",
          "+1 555 010 0105",
          "Ani Harutyunyan",
          "+1 555 010 0106",
          55000,
          lilit);
      db.update(
          "update students set phone=?,emergency_name=?,emergency_phone=?,lesson_price=? where id=?",
          "+1 555 010 0107",
          "Vahan Petrosyan",
          "+1 555 010 0108",
          60000,
          aram);
      db.update(
          "update students set phone=?,emergency_name=?,emergency_phone=?,lesson_price=? where id=?",
          "+1 555 010 0109",
          "Nare Grigoryan",
          "+1 555 010 0110",
          50000,
          mane);
      db.update(
          "update students set status='PASSIVE',end_date=?,final_score=?,phone=?,emergency_name=?,emergency_phone=?,lesson_price=?,archive_notes=?,group_name='Unassigned' where id=?",
          Date.valueOf(LocalDate.now().minusDays(20)),
          "86 / 100",
          "+1 555 010 0111",
          "Lusine Sargsyan",
          "+1 555 010 0112",
          55000,
          "Completed the initial SAT preparation programme and moved abroad.",
          david);
      db.update(
          "insert into payments(student_id,paid_on,amount,currency,comment) values(?,?,?,?,?)",
          lilit,
          Date.valueOf(LocalDate.now().minusDays(12)),
          55000,
          "AMD",
          "Paid for the next 10-lesson cycle");
      db.update(
          "insert into payments(student_id,paid_on,amount,currency,comment) values(?,?,?,?,?)",
          aram,
          Date.valueOf(LocalDate.now().minusDays(16)),
          60000,
          "AMD",
          "Bank transfer - SAT Saturday group");
      db.update(
          "insert into messages(conversation,sender,body) values(?,?,?)",
          "Lilit Harutyunyan",
          "Alex Morgan",
          "I’ve attached the next practice set. Focus on advanced algebra.");
      db.update(
          "insert into messages(conversation,sender,body) values(?,?,?)",
          "Lilit Harutyunyan",
          "Lilit Harutyunyan",
          "Finished! Questions 14 and 18 were difficult, so I added notes.");
      db.update(
          "insert into messages(conversation,sender,body) values(?,?,?)",
          "SAT Math · Group A",
          "David Sargsyan",
          "Thank you! See you at the lesson.");
      db.update(
          "insert into tuition_groups(name,schedule,room,teacher) values(?,?,?,?)",
          "SAT Math · Group A",
          "Tuesday & Thursday · 15:00",
          "Room 2",
          "Alex Morgan");
      db.update(
          "insert into tuition_groups(name,schedule,room,teacher) values(?,?,?,?)",
          "SAT Math · Saturday",
          "Saturday · 12:00",
          "Room 1",
          "Alex Morgan");
      db.update(
          "insert into tuition_groups(name,schedule,room,teacher) values(?,?,?,?)",
          "Admissions · 1:1",
          "Wednesday · 17:00",
          "Room 3",
          "Alex Morgan");
      long lilitChat = registry.addChat("Lilit Harutyunyan", "PRIVATE", "Alex Morgan");
      registry.addMember(lilitChat, "Lilit Harutyunyan");
      registry.addMember(lilitChat, "Alex Morgan");
      long aramChat = registry.addChat("Aram Petrosyan", "PRIVATE", "Alex Morgan");
      registry.addMember(aramChat, "Aram Petrosyan");
      registry.addMember(aramChat, "Alex Morgan");
      long maneChat = registry.addChat("Mane Grigoryan", "PRIVATE", "Alex Morgan");
      registry.addMember(maneChat, "Mane Grigoryan");
      registry.addMember(maneChat, "Alex Morgan");
      long groupAChat = registry.addChat("SAT Math · Group A", "GROUP", "Alex Morgan");
      registry.addMember(groupAChat, "Alex Morgan");
      registry.addMember(groupAChat, "Lilit Harutyunyan");
      long saturdayChat = registry.addChat("SAT Math · Saturday", "GROUP", "Alex Morgan");
      registry.addMember(saturdayChat, "Alex Morgan");
      registry.addMember(saturdayChat, "Aram Petrosyan");
      long admissionsChat = registry.addChat("Admissions · 1:1", "GROUP", "Alex Morgan");
      registry.addMember(admissionsChat, "Alex Morgan");
      registry.addMember(admissionsChat, "Mane Grigoryan");
      db.update(
          "insert into notifications(recipient,body,notification_type,target_id,target_ref) values(?,?,?,?,?)",
          "Alex Morgan",
          "Lilit submitted Practice Set 08.pdf",
          "SUBMISSION",
          lilit,
          "Lilit Harutyunyan");
      db.update(
          "insert into notifications(recipient,body,notification_type,target_id) values(?,?,?,?)",
          "Alex Morgan",
          "Aram reached 10 participations",
          "PAYMENT_THRESHOLD",
          aram);
      db.update(
          "insert into assignments(title,student_name,due_on,details,created_by) values(?,?,?,?,?)",
          "Practice Set 08",
          "Lilit Harutyunyan",
          Date.valueOf(LocalDate.now().plusDays(1)),
          "Complete advanced algebra questions 1–20.",
          "Alex Morgan");
      for (String[] book : DEMO_BOOKS)
        seedBook(book[0], book[1], book[2], java.util.Arrays.copyOfRange(book, 3, book.length));
      seedTestBank();
      // David is the inactive student: he cannot sign in, but his history stays visible to staff.
      db.update(
          "update users set status='INACTIVE',deactivated_at=current_timestamp where email=?",
          "david@student.test");
    };
  }

  private void seedTestBank() throws IOException {
    content.seed();
  }

  /**
   * Keeps the demo books in place on every start. A host without a persistent volume loses the
   * files on redeploy, and a database seeded before the books existed has no rows for them: add the
   * row when it is missing and put back the file when it is gone. Only runs on a demo database.
   */
  @Bean
  CommandLineRunner restoreDemoBooks(JdbcTemplate db) {
    return args -> {
      Integer demo =
          db.queryForObject(
              "select count(*) from users where email=?", Integer.class, "admin@demo.test");
      if (demo == null || demo == 0) return;
      Path dir = Uploads.DIR.resolve("books");
      for (String[] book : DEMO_BOOKS) {
        var rows = db.queryForList("select stored_name from books where original_name=?", book[0]);
        if (rows.isEmpty()) {
          seedBook(book[0], book[1], book[2], java.util.Arrays.copyOfRange(book, 3, book.length));
          continue;
        }
        Path target = dir.resolve(rows.get(0).get("stored_name").toString());
        if (Files.exists(target)) continue;
        try (var in = getClass().getResourceAsStream("/demo-content/books/" + book[0])) {
          if (in == null) continue;
          Files.createDirectories(dir);
          Files.copy(in, target);
        }
      }
    };
  }

  private static final String[][] DEMO_BOOKS = {
    {
      "algebra-practice-pack.pdf",
      "Algebra Practice Pack",
      "Key ideas, worked patterns and habits for SAT algebra.",
      "lilit@student.test",
      "aram@student.test",
      "david@student.test"
    },
    {
      "study-planning-guide.pdf",
      "Study Planning Guide",
      "A calm eight-week plan for your digital SAT preparation.",
      "lilit@student.test",
      "david@student.test"
    }
  };

  /** Copies a bundled demo PDF into the uploads folder, adds it as a book and shares it. */
  private void seedBook(String resource, String title, String description, String... emails)
      throws IOException {
    Path dir = Uploads.DIR.resolve("books");
    Files.createDirectories(dir);
    String stored = java.util.UUID.randomUUID() + ".pdf";
    try (var in = getClass().getResourceAsStream("/demo-content/books/" + resource)) {
      if (in == null) return;
      Files.copy(in, dir.resolve(stored));
    }
    db.update(
        "insert into books(title,description,original_name,stored_name,size_bytes,uploaded_by) values(?,?,?,?,?,?)",
        title,
        description,
        resource,
        stored,
        Files.size(dir.resolve(stored)),
        "Alex Morgan");
    Long book = db.queryForObject("select max(id) from books", Long.class);
    Long admin =
        db.queryForObject("select id from users where email=?", Long.class, "admin@demo.test");
    for (String email : emails) {
      Long user = db.queryForObject("select id from users where email=?", Long.class, email);
      db.update(
          "insert into book_shares(book_id,user_id,shared_by) values(?,?,?)", book, user, admin);
    }
  }

  private long addStudent(String email, String password, String name, String group, int count) {
    registry.addUser(email, password, name, "STUDENT", "EN");
    Long uid = db.queryForObject("select id from users where email=?", Long.class, email);
    db.update(
        "insert into students(user_id,teacher_name,group_name,target_count) values(?,?,?,10)",
        uid,
        "Alex Morgan",
        group);
    Long sid = db.queryForObject("select id from students where user_id=?", Long.class, uid);
    for (int i = count; i > 0; i--)
      db.update(
          "insert into attendance(student_id,attended_on,status) values(?,?,?)",
          sid,
          Date.valueOf(LocalDate.now().minusDays(i * 2L)),
          "PRESENT");
    return sid;
  }
}
