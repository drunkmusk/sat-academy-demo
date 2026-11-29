package dev.satacademy.demo;

import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Overview analytics for teachers (their own students) and admins (everyone, or one teacher). */
@RestController
@RequestMapping("/api/an")
public class AnalyticsApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final StaffScope scope;
  private final DemoData demo;

  public AnalyticsApi(JdbcTemplate db, AuthService auth, StaffScope scope, DemoData demo) {
    this.db = db;
    this.auth = auth;
    this.scope = scope;
    this.demo = demo;
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private Double rate(long present, long late, long absent) {
    long d = present + late + absent;
    return d == 0 ? null : Math.round((present + late) * 1000.0 / d) / 10.0;
  }

  private Map<String, Object> cp(Object cur, Object prev) {
    var m = new LinkedHashMap<String, Object>();
    m.put("cur", cur);
    m.put("prev", prev);
    return m;
  }

  @GetMapping("/overview")
  Map<String, Object> overview(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "days", defaultValue = "30") int daysIn,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = auth.require(a);
    if (!StaffScope.staff(u))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers and admins can see the overview");
    demo.ensure();
    int days = daysIn <= 7 ? 7 : daysIn <= 30 ? 30 : 90;
    boolean admin = StaffScope.admin(u);
    var stu = scope.students(u, admin ? teacherId : null);
    var ids = new ArrayList<Long>();
    var names = new HashMap<Long, String>();
    for (var s : stu) {
      ids.add(lng(s.get("ID")));
      names.put(lng(s.get("ID")), s.get("NAME").toString());
    }
    String in = StaffScope.in(ids);
    LocalDate today = LocalDate.now();
    LocalDateTime now = LocalDateTime.now();
    Timestamp start = Timestamp.valueOf(today.minusDays(days - 1).atStartOfDay()),
        prevStart = Timestamp.valueOf(today.minusDays(2L * days - 1).atStartOfDay()),
        end = Timestamp.valueOf(now.plusMinutes(1));
    var out = new LinkedHashMap<String, Object>();
    out.put("days", days);
    out.put("generatedAt", System.currentTimeMillis());
    // ---- KPIs
    var kpi = new LinkedHashMap<String, Object>();
    kpi.put("students", ids.size());
    kpi.put(
        "newStudents",
        stu.stream().filter(s -> ms(s.get("CREATED_AT")) >= start.getTime()).count());
    if (admin)
      kpi.put(
          "invited",
          db.queryForObject(
              "select count(*) from users where roles='STUDENT' and activated=false",
              Integer.class));
    String qa =
        "select count(*) n,count(distinct user_id) u,sum(case when correct and attempt_no=1 then 1 else 0 end) fc,sum(case when attempt_no=1 then 1 else 0 end) f from qb_attempts where user_id in ("
            + in
            + ") and created_at>=? and created_at<?";
    var c = db.queryForList(qa, start, end).get(0);
    var p = db.queryForList(qa, prevStart, start).get(0);
    kpi.put("questions", cp(lng(c.get("N")), lng(p.get("N"))));
    kpi.put("practicing", cp(lng(c.get("U")), lng(p.get("U"))));
    kpi.put(
        "accuracy",
        cp(
            lng(c.get("F")) == 0
                ? null
                : Math.round(lng(c.get("FC")) * 1000.0 / lng(c.get("F"))) / 10.0,
            lng(p.get("F")) == 0
                ? null
                : Math.round(lng(p.get("FC")) * 1000.0 / lng(p.get("F"))) / 10.0));
    String pt =
        "select count(*) from pt_attempts where user_id in ("
            + in
            + ") and status='COMPLETED' and finished_at>=? and finished_at<?";
    kpi.put(
        "tests",
        cp(
            db.queryForObject(pt, Integer.class, start, end),
            db.queryForObject(pt, Integer.class, prevStart, start)));
    kpi.put(
        "practicedWeek",
        db.queryForObject(
            "select count(distinct user_id) from qb_attempts where user_id in ("
                + in
                + ") and created_at>=?",
            Integer.class,
            Timestamp.valueOf(today.minusDays(6).atStartOfDay())));
    // ---- attendance
    java.sql.Date sd = java.sql.Date.valueOf(today.minusDays(days - 1)),
        psd = java.sql.Date.valueOf(today.minusDays(2L * days - 1)),
        td = java.sql.Date.valueOf(today.plusDays(1));
    Map<String, Long> ac = attCounts(in, sd, td), ap = attCounts(in, psd, sd);
    kpi.put(
        "attendance",
        cp(
            rate(ac.get("PRESENT"), ac.get("LATE"), ac.get("ABSENT")),
            rate(ap.get("PRESENT"), ap.get("LATE"), ap.get("ABSENT"))));
    out.put("kpi", kpi);
    var att = new LinkedHashMap<String, Object>();
    att.putAll(ac);
    att.put("rate", rate(ac.get("PRESENT"), ac.get("LATE"), ac.get("ABSENT")));
    var weeks = new ArrayList<Map<String, Object>>();
    LocalDate mon = today.with(DayOfWeek.MONDAY);
    for (int w = 7; w >= 0; w--) {
      LocalDate ws = mon.minusWeeks(w);
      var wc = attCounts(in, java.sql.Date.valueOf(ws), java.sql.Date.valueOf(ws.plusDays(7)));
      var m = new LinkedHashMap<String, Object>();
      m.put("start", ws.toString());
      m.putAll(wc);
      m.put("rate", rate(wc.get("PRESENT"), wc.get("LATE"), wc.get("ABSENT")));
      weeks.add(m);
    }
    att.put("weeks", weeks);
    out.put("attendance", att);
    // ---- activity series (per day, or per week for 90 days)
    var perDay = new HashMap<LocalDate, long[]>();
    for (var r :
        db.queryForList(
            "select cast(created_at as date) d,count(*) n,count(distinct user_id) u from qb_attempts where user_id in ("
                + in
                + ") and created_at>=? and created_at<? group by cast(created_at as date)",
            start,
            end))
      perDay.put(
          ((java.sql.Date) r.get("D")).toLocalDate(),
          new long[] {lng(r.get("N")), lng(r.get("U"))});
    var series = new ArrayList<Map<String, Object>>();
    if (days <= 30) {
      for (int i = days - 1; i >= 0; i--) {
        LocalDate d = today.minusDays(i);
        long[] v = perDay.getOrDefault(d, new long[2]);
        series.add(Map.of("date", d.toString(), "questions", v[0], "students", v[1]));
      }
    } else {
      LocalDate ws = today.minusDays(days - 1).with(DayOfWeek.MONDAY);
      for (; !ws.isAfter(today); ws = ws.plusWeeks(1)) {
        long q = 0, s = 0;
        for (int i = 0; i < 7; i++) {
          long[] v = perDay.getOrDefault(ws.plusDays(i), new long[2]);
          q += v[0];
          s = Math.max(s, v[1]);
        }
        series.add(Map.of("date", ws.toString(), "questions", q, "students", s));
      }
    }
    var act = new LinkedHashMap<String, Object>();
    act.put("bucket", days <= 30 ? "day" : "week");
    act.put("series", series);
    out.put("activity", act);
    // ---- skills and difficulty (first-try accuracy)
    var skills = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select q.skill sk,count(*) n,sum(case when a.correct then 1 else 0 end) c,count(distinct a.user_id) u from qb_attempts a join test_questions q on q.id=a.question_id where a.attempt_no=1 and a.user_id in ("
                + in
                + ") and a.created_at>=? and a.created_at<? group by q.skill having count(*)>=4",
            start,
            end)) {
      long n = lng(r.get("N")), cc = lng(r.get("C"));
      skills.add(
          Map.of(
              "skill",
              r.get("SK"),
              "attempts",
              n,
              "students",
              lng(r.get("U")),
              "accuracy",
              Math.round(cc * 1000.0 / n) / 10.0));
    }
    skills.sort(Comparator.comparingDouble(m -> (Double) m.get("accuracy")));
    out.put("skills", skills);
    var diff = new ArrayList<Map<String, Object>>();
    for (String dn : List.of("Easy", "Medium", "Hard")) {
      var r =
          db.queryForList(
                  "select count(*) n,sum(case when a.correct then 1 else 0 end) c from qb_attempts a join test_questions q on q.id=a.question_id where a.attempt_no=1 and a.user_id in ("
                      + in
                      + ") and q.difficulty=? and a.created_at>=? and a.created_at<?",
                  dn,
                  start,
                  end)
              .get(0);
      long n = lng(r.get("N"));
      diff.add(
          Map.of(
              "level",
              dn,
              "attempts",
              n,
              "accuracy",
              n == 0 ? -1.0 : Math.round(lng(r.get("C")) * 1000.0 / n) / 10.0));
    }
    out.put("difficulty", diff);
    // ---- scores
    var byStu = new LinkedHashMap<Long, List<int[]>>();
    var dates = new HashMap<Long, List<LocalDate>>();
    for (var r :
        db.queryForList(
            "select student_id,taken_on,total_score from student_scores where student_id in ("
                + in
                + ") order by student_id,taken_on,id")) {
      long sid = lng(r.get("STUDENT_ID"));
      byStu
          .computeIfAbsent(sid, k -> new ArrayList<>())
          .add(new int[] {(int) lng(r.get("TOTAL_SCORE"))});
      dates
          .computeIfAbsent(sid, k -> new ArrayList<>())
          .add(((java.sql.Date) r.get("TAKEN_ON")).toLocalDate());
    }
    var latest = new ArrayList<Integer>();
    var improvers = new ArrayList<Map<String, Object>>();
    double sumDelta = 0;
    int deltaN = 0;
    var drops = new HashSet<Long>();
    var dropAmt = new HashMap<Long, Integer>();
    for (var e : byStu.entrySet()) {
      var l = e.getValue();
      int last = l.get(l.size() - 1)[0];
      latest.add(last);
      if (l.size() >= 2) {
        int d = last - l.get(0)[0];
        sumDelta += d;
        deltaN++;
        if (d > 0)
          improvers.add(
              Map.of(
                  "id",
                  e.getKey(),
                  "name",
                  names.getOrDefault(e.getKey(), "?"),
                  "from",
                  l.get(0)[0],
                  "to",
                  last,
                  "delta",
                  d));
        int prev = l.get(l.size() - 2)[0];
        if (last <= prev - 30) {
          drops.add(e.getKey());
          dropAmt.put(e.getKey(), prev - last);
        }
      }
    }
    improvers.sort((x, y) -> Integer.compare((Integer) y.get("delta"), (Integer) x.get("delta")));
    var sc = new LinkedHashMap<String, Object>();
    sc.put("withScore", latest.size());
    sc.put("total", ids.size());
    sc.put(
        "average",
        latest.isEmpty() ? null : Math.round(latest.stream().mapToInt(i -> i).average().orElse(0)));
    sc.put("avgImprovement", deltaN == 0 ? null : Math.round(sumDelta / deltaN));
    sc.put("improvers", improvers.subList(0, Math.min(4, improvers.size())));
    var buckets = new ArrayList<Map<String, Object>>();
    if (!latest.isEmpty()) {
      int mn = latest.stream().min(Integer::compare).get() / 100 * 100,
          mx = (latest.stream().max(Integer::compare).get() / 100 + 1) * 100;
      for (int b = mn; b < mx; b += 100) {
        final int lo = b;
        buckets.add(
            Map.of(
                "from",
                lo,
                "to",
                lo + 100,
                "count",
                latest.stream().filter(v -> v >= lo && v < lo + 100).count()));
      }
    }
    sc.put("buckets", buckets);
    out.put("scores", sc);
    // ---- attention queue
    var lastPractice = new HashMap<Long, Long>();
    for (var r :
        db.queryForList(
            "select user_id,max(created_at) t from qb_attempts where user_id in ("
                + in
                + ") group by user_id")) lastPractice.put(lng(r.get("USER_ID")), ms(r.get("T")));
    var att30 = new HashMap<Long, long[]>();
    for (var r :
        db.queryForList(
            "select student_id,status,count(*) n from att_records where student_id in ("
                + in
                + ") and att_day>=? and att_day<? group by student_id,status",
            java.sql.Date.valueOf(today.minusDays(29)),
            td)) {
      var v = att30.computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new long[4]);
      String st = r.get("STATUS").toString();
      long n = lng(r.get("N"));
      if (st.equals("PRESENT")) v[0] += n;
      else if (st.equals("LATE")) v[1] += n;
      else if (st.equals("ABSENT")) v[2] += n;
    }
    var queue = new ArrayList<Map<String, Object>>();
    for (var s : stu) {
      long id = lng(s.get("ID"));
      var reasons = new ArrayList<Map<String, String>>();
      int sev = 0;
      Long lp = lastPractice.get(id);
      long accountAge =
          ChronoUnit.DAYS.between(
              Instant.ofEpochMilli(ms(s.get("CREATED_AT")))
                  .atZone(ZoneId.systemDefault())
                  .toLocalDate(),
              today);
      if (lp == null) {
        if (accountAge >= 3) {
          reasons.add(Map.of("kind", "practice", "text", "Has not started practicing"));
          sev += 3;
        }
      } else {
        long idle =
            ChronoUnit.DAYS.between(
                Instant.ofEpochMilli(lp).atZone(ZoneId.systemDefault()).toLocalDate(), today);
        if (idle >= 14) {
          reasons.add(Map.of("kind", "practice", "text", "No practice for " + idle + " days"));
          sev += 3;
        } else if (idle >= 7) {
          reasons.add(Map.of("kind", "practice", "text", "No practice for " + idle + " days"));
          sev += 2;
        }
      }
      long[] v = att30.get(id);
      if (v != null) {
        Double r = rate(v[0], v[1], v[2]);
        if (r != null && v[0] + v[1] + v[2] >= 3 && r < 75) {
          reasons.add(
              Map.of("kind", "attendance", "text", "Attendance " + Math.round(r) + "% (30 days)"));
          sev += 2;
        }
      }
      if (drops.contains(id)) {
        reasons.add(Map.of("kind", "score", "text", "Score down " + dropAmt.get(id) + " points"));
        sev += 2;
      }
      if (!reasons.isEmpty()) {
        var m = new LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("name", s.get("NAME"));
        m.put("lastPractice", lp == null ? 0 : lp);
        m.put("reasons", reasons);
        m.put("severity", sev);
        queue.add(m);
      }
    }
    queue.sort(
        (x, y) -> {
          int c2 = Integer.compare((Integer) y.get("severity"), (Integer) x.get("severity"));
          return c2 != 0 ? c2 : x.get("name").toString().compareTo(y.get("name").toString());
        });
    out.put("attention", queue.subList(0, Math.min(8, queue.size())));
    out.put("attentionTotal", queue.size());
    // ---- most active this week
    var top = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select user_id,count(*) n from qb_attempts where user_id in ("
                + in
                + ") and created_at>=? group by user_id order by n desc limit 5",
            Timestamp.valueOf(today.minusDays(6).atStartOfDay())))
      top.add(
          Map.of(
              "id",
              lng(r.get("USER_ID")),
              "name",
              names.getOrDefault(lng(r.get("USER_ID")), "?"),
              "questions",
              lng(r.get("N"))));
    out.put("topActive", top);
    // ---- recent results
    var recent = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select student_id,total_score,kind,created_at from student_scores where student_id in ("
                + in
                + ") order by created_at desc limit 6")) {
      var m = new LinkedHashMap<String, Object>();
      m.put("type", "score");
      m.put("id", lng(r.get("STUDENT_ID")));
      m.put("name", names.getOrDefault(lng(r.get("STUDENT_ID")), "?"));
      m.put("detail", r.get("TOTAL_SCORE") + " · " + kindLabel(r.get("KIND").toString()));
      m.put("at", ms(r.get("CREATED_AT")));
      recent.add(m);
    }
    for (var r :
        db.queryForList(
            "select a.user_id,t.name tn,a.finished_at from pt_attempts a join pt_tests t on t.id=a.test_id where a.user_id in ("
                + in
                + ") and a.status='COMPLETED' order by a.finished_at desc limit 6")) {
      var m = new LinkedHashMap<String, Object>();
      m.put("type", "test");
      m.put("id", lng(r.get("USER_ID")));
      m.put("name", names.getOrDefault(lng(r.get("USER_ID")), "?"));
      m.put("detail", "Finished " + r.get("TN"));
      m.put("at", ms(r.get("FINISHED_AT")));
      recent.add(m);
    }
    recent.sort((x, y) -> Long.compare((Long) y.get("at"), (Long) x.get("at")));
    out.put("recent", recent.subList(0, Math.min(8, recent.size())));
    if (admin)
      out.put(
          "teachers",
          db
              .queryForList(
                  "select id,name from users where roles like '%TEACHER%' and status='ACTIVE' order by name")
              .stream()
              .map(r -> Map.of("id", r.get("ID"), "name", r.get("NAME")))
              .toList());
    return out;
  }

  private String kindLabel(String k) {
    return switch (k) {
      case "OFFICIAL" -> "Official SAT";
      case "DIAGNOSTIC" -> "Diagnostic";
      case "OTHER" -> "Other";
      default -> "Practice test";
    };
  }

  private Map<String, Long> attCounts(String in, java.sql.Date from, java.sql.Date to) {
    var m = new LinkedHashMap<String, Long>();
    for (String s : List.of("PRESENT", "LATE", "ABSENT", "EXCUSED")) m.put(s, 0L);
    for (var r :
        db.queryForList(
            "select status,count(*) n from att_records where student_id in ("
                + in
                + ") and att_day>=? and att_day<? group by status",
            from,
            to)) m.put(r.get("STATUS").toString(), lng(r.get("N")));
    return m;
  }
}
