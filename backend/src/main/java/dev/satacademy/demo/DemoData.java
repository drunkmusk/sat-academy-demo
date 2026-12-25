package dev.satacademy.demo;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Realistic practice, score and attendance history for the four demo students, so dashboards have
 * something to show. Off unless app.demo-data=true.
 */
@Component
public class DemoData {
  private final JdbcTemplate db;
  private final AccountsApi accounts;

  @Value("${app.demo-data:false}")
  private boolean enabled;

  private boolean done;
  private final CardVault vault;

  public DemoData(JdbcTemplate db, AccountsApi accounts, CardVault vault) {
    this.db = db;
    this.accounts = accounts;
    this.vault = vault;
  }

  public synchronized void ensure() {
    if (done || !enabled) return;
    accounts.ensureSeed();
    done = true;
    var qs = db.queryForList("select id,difficulty from test_questions");
    if (qs.isEmpty()) return;
    var rnd = new Random(42);
    LocalDate today = Academy.today();
    Map<String, double[]> prof =
        new LinkedHashMap<>(); // email -> {activity probability, accuracy, silent recent days}
    prof.put("lilit@student.test", new double[] {.85, .76, 0});
    prof.put("david@student.test", new double[] {.55, .62, 0});
    prof.put("aram@student.test", new double[] {.3, .5, 10});
    prof.put("mane@student.test", new double[] {0, 0, 0});
    for (var e : prof.entrySet()) {
      var u = db.queryForList("select id from users where email=?", e.getKey());
      if (u.isEmpty()) continue;
      long id = ((Number) u.get(0).get("ID")).longValue();
      double[] p = e.getValue();
      Integer have =
          db.queryForObject("select count(*) from qb_attempts where user_id=?", Integer.class, id);
      if (have != null && have > 0) continue;
      for (int d = 44; d >= 0; d--) {
        if (d < p[2] || rnd.nextDouble() >= p[0]) continue;
        int n = 3 + rnd.nextInt(10);
        for (int i = 0; i < n; i++) {
          var q = qs.get(rnd.nextInt(qs.size()));
          String diff = String.valueOf(q.get("DIFFICULTY"));
          double acc = p[1] + ("Easy".equals(diff) ? .12 : "Hard".equals(diff) ? -.15 : 0);
          boolean ok = rnd.nextDouble() < acc;
          Timestamp ts =
              Timestamp.valueOf(today.minusDays(d).atTime(15 + rnd.nextInt(7), rnd.nextInt(60)));
          long qid = ((Number) q.get("ID")).longValue();
          Integer dup =
              db.queryForObject(
                  "select count(*) from qb_attempts where user_id=? and question_id=?",
                  Integer.class,
                  id,
                  qid);
          if (dup != null && dup > 0) continue;
          db.update(
              "insert into qb_attempts(user_id,question_id,attempt_no,answer,correct,created_at) values(?,?,1,'A',?,?)",
              id,
              qid,
              ok,
              ts);
          if (!ok && rnd.nextDouble() < .6)
            db.update(
                "insert into qb_attempts(user_id,question_id,attempt_no,answer,correct,created_at) values(?,?,2,'B',?,?)",
                id,
                qid,
                rnd.nextDouble() < .7,
                Timestamp.valueOf(ts.toLocalDateTime().plusMinutes(2)));
        }
      }
    }
    var admin = db.queryForList("select id from users where email='admin@demo.test'");
    Long by = admin.isEmpty() ? null : ((Number) admin.get(0).get("ID")).longValue();
    score("aram@student.test", by, new Object[][] {{50, "DIAGNOSTIC", 480}, {20, "PRACTICE", 520}});
    score(
        "david@student.test",
        by,
        new Object[][] {{75, "DIAGNOSTIC", 600}, {42, "PRACTICE", 640}, {12, "PRACTICE", 600}});
    // parent contacts, billing and a few payments
    Object[][] fam = {
      {"lilit@student.test", "Naira Harutyunyan", "+1 555 010 0101"},
      {"aram@student.test", "Hakob Petrosyan", "+1 555 010 0102"},
      {"david@student.test", "Lusine Sargsyan", "+1 555 010 0103"},
      {"mane@student.test", "Armen Grigoryan", "+1 555 010 0104"}
    };
    for (var f : fam) {
      var u = db.queryForList("select id from users where email=?", f[0]);
      if (u.isEmpty()) continue;
      long id = ((Number) u.get(0).get("ID")).longValue();
      db.update(
          "update users set guardian_name=?,guardian_phone=? where id=? and (guardian_phone is null or guardian_phone='')",
          f[1],
          f[2],
          id);
      JdbcUpsert.write(
          db,
          "student_billing(student_id,package_size,price,currency,pay_contact)",
          "student_id",
          "?,10,6000,'AMD',?",
          id,
          "PARENT");
    }
    db.update(
        "update users set pay_card=?,pay_card_holder='ALEX MORGAN' where email='admin@demo.test' and (pay_card is null or pay_card='')",
        vault.encrypt("4111111111111111"));
    db.update(
        "update users set pay_card=?,pay_card_holder='SAM RIVERA' where email='teacher@demo.test' and (pay_card is null or pay_card='')",
        vault.encrypt("5555555555554444"));
    // attendance: Tuesday and Thursday lessons for the last 8 weeks (yesterday and earlier)
    Map<String, double[]> att = new LinkedHashMap<>();
    att.put("lilit@student.test", new double[] {.92, .06, .0, .02});
    att.put("david@student.test", new double[] {.8, .1, .05, .05});
    att.put("aram@student.test", new double[] {.55, .1, .25, .1});
    att.put("mane@student.test", new double[] {.7, .1, .1, .1});
    for (var e : att.entrySet()) {
      var u = db.queryForList("select id from users where email=?", e.getKey());
      if (u.isEmpty()) continue;
      long id = ((Number) u.get(0).get("ID")).longValue();
      for (int d = 168; d >= 1; d--) {
        LocalDate day = today.minusDays(d);
        int dow = day.getDayOfWeek().getValue();
        if (dow != 2 && dow != 4) continue;
        double x = rnd.nextDouble(), c = 0;
        double[] w = e.getValue();
        String st;
        if (x < (c += w[0] + w[1])) st = "PRESENT";
        else if (x < (c += w[2])) st = "ABSENT";
        else st = "EXCUSED";
        if (e.getKey().startsWith("aram") && d <= 24 && rnd.nextDouble() < .65) st = "ABSENT";
        JdbcUpsert.write(
            db,
            "att_records(student_id,att_day,status,marked_by)",
            "student_id,att_day",
            "?,?,?,?",
            id,
            java.sql.Date.valueOf(day),
            st,
            by);
      }
    }
    payments(by);
  }

  /**
   * Payments of 10 lessons each, made a day after each tenth lesson, leaving the student in the
   * wanted state today.
   */
  private void payments(Long by) {
    Object[][] target = {
      {"lilit@student.test", 8, "Cash"},
      {"david@student.test", 5, "Bank transfer"},
      {"aram@student.test", 6, "Cash"},
      {"mane@student.test", 15, "Bank transfer"}
    };
    for (var t : target) {
      var u = db.queryForList("select id from users where email=?", t[0]);
      if (u.isEmpty()) continue;
      long id = ((Number) u.get(0).get("ID")).longValue();
      // Seeded once: a restart must never add the same payments again.
      Integer recorded =
          db.queryForObject(
              "select count(*) from att_payments where student_id=?", Integer.class, id);
      if (recorded != null && recorded > 0) continue;
      var dates =
          db.queryForList(
              "select att_day from att_records where student_id=? and status in ('PRESENT','LATE') order by att_day",
              id);
      int n = dates.size();
      int paid = n - (Integer) t[1];
      if (paid <= 0) continue;
      for (int done = 0; done < paid; ) {
        int chunk = Math.min(10, paid - done);
        done += chunk;
        LocalDate d =
            ((java.sql.Date) dates.get(done - 1).get("ATT_DAY")).toLocalDate().plusDays(1);
        if (d.isAfter(Academy.today())) d = Academy.today();
        db.update(
            "insert into att_payments(student_id,paid_on,lessons,amount,currency,note,recorded_by) values(?,?,?,?,'AMD',?,?)",
            id,
            java.sql.Date.valueOf(d),
            chunk,
            chunk * 6000,
            t[2],
            by);
      }
    }
  }

  private void score(String email, Long by, Object[][] rows) {
    var u = db.queryForList("select id from users where email=?", email);
    if (u.isEmpty()) return;
    long id = ((Number) u.get(0).get("ID")).longValue();
    Integer n =
        db.queryForObject(
            "select count(*) from student_scores where student_id=?", Integer.class, id);
    if (n != null && n > 0) return;
    for (var r : rows) {
      LocalDate d = Academy.today().minusDays((Integer) r[0]);
      int t = (Integer) r[2];
      db.update(
          "insert into student_scores(student_id,taken_on,kind,math_score,rw_score,total_score,note,created_by,created_at) values(?,?,?,?,?,?,?,?,?)",
          id,
          java.sql.Date.valueOf(d),
          r[1],
          t,
          null,
          t,
          "Math only",
          by,
          Timestamp.valueOf(d.atTime(12, 0)));
    }
  }
}
