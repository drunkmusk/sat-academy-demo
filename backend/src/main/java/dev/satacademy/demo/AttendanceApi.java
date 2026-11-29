package dev.satacademy.demo;

import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Attendance: one status per student per day (PRESENT, LATE, ABSENT, EXCUSED), saved as you tap.
 */
@RestController
@RequestMapping("/api/att")
public class AttendanceApi {
  private static final Set<String> STATUSES =
      Set.of(
          "PRESENT", "ABSENT",
          "EXCUSED"); // "Late" was removed: a late student still attended, so legacy LATE marks
  // count as PRESENT
  private final JdbcTemplate db;
  private final AuthService auth;
  private final StaffScope scope;
  private final DemoData demo;

  public AttendanceApi(JdbcTemplate db, AuthService auth, StaffScope scope, DemoData demo) {
    this.db = db;
    this.auth = auth;
    this.scope = scope;
    this.demo = demo;
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private Map<String, Object> staff(String a) {
    var u = auth.require(a);
    if (!StaffScope.staff(u))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers and admins can take attendance");
    demo.ensure();
    return u;
  }

  private LocalDate date(Object o) {
    try {
      return LocalDate.parse(String.valueOf(o));
    } catch (Exception e) {
      throw bad("Choose a valid date");
    }
  }

  private List<Map<String, Object>> students(Map<String, Object> u, Long teacherId) {
    return scope.students(u, StaffScope.admin(u) ? teacherId : null);
  }

  private static String norm(String s) {
    return "LATE".equals(s) ? "PRESENT" : s;
  }

  private Double rate(long p, long l, long a) {
    long d = p + l + a;
    return d == 0 ? null : Math.round((p + l) * 1000.0 / d) / 10.0;
  }

  @GetMapping("/day")
  Map<String, Object> day(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam("date") String dateS,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = staff(a);
    LocalDate d = date(dateS);
    var stu = students(u, teacherId);
    var ids = new ArrayList<Long>();
    for (var s : stu) ids.add(lng(s.get("ID")));
    String in = StaffScope.in(ids);
    var rec = new HashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select student_id,status,note from att_records where att_day=? and student_id in ("
                + in
                + ")",
            java.sql.Date.valueOf(d))) rec.put(lng(r.get("STUDENT_ID")), r);
    var hist = new HashMap<Long, long[]>();
    for (var r :
        db.queryForList(
            "select student_id,status,count(*) n from att_records where student_id in ("
                + in
                + ") and att_day>=? and att_day<? group by student_id,status",
            java.sql.Date.valueOf(d.minusDays(60)),
            java.sql.Date.valueOf(d))) {
      var v = hist.computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new long[4]);
      int i = List.of("PRESENT", "LATE", "ABSENT", "EXCUSED").indexOf(r.get("STATUS").toString());
      if (i >= 0) v[i] += lng(r.get("N"));
    }
    var counts = new LinkedHashMap<String, Integer>();
    for (String s : List.of("PRESENT", "ABSENT", "EXCUSED", "UNMARKED")) counts.put(s, 0);
    var list = new ArrayList<Map<String, Object>>();
    for (var s : stu) {
      long id = lng(s.get("ID"));
      var r = rec.get(id);
      String st = r == null ? null : norm(r.get("STATUS").toString());
      counts.merge(st == null ? "UNMARKED" : st, 1, Integer::sum);
      var h = hist.get(id);
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("name", s.get("NAME"));
      m.put("status", st);
      m.put("note", r == null || r.get("NOTE") == null ? "" : r.get("NOTE"));
      m.put("rate", h == null ? null : rate(h[0], h[1], h[2]));
      m.put("sessions", h == null ? 0 : h[0] + h[1] + h[2] + h[3]);
      list.add(m);
    }
    var out = new LinkedHashMap<String, Object>();
    out.put("date", d.toString());
    out.put("students", list);
    out.put("counts", counts);
    return out;
  }

  @GetMapping("/week")
  List<Map<String, Object>> week(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam("start") String startS,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = staff(a);
    LocalDate mon = date(startS).with(DayOfWeek.MONDAY);
    var stu = students(u, teacherId);
    var ids = new ArrayList<Long>();
    for (var s : stu) ids.add(lng(s.get("ID")));
    String in = StaffScope.in(ids);
    var per = new HashMap<LocalDate, Map<String, Integer>>();
    for (var r :
        db.queryForList(
            "select att_day,status,count(*) n from att_records where student_id in ("
                + in
                + ") and att_day>=? and att_day<? group by att_day,status",
            java.sql.Date.valueOf(mon),
            java.sql.Date.valueOf(mon.plusDays(7))))
      per.computeIfAbsent(((java.sql.Date) r.get("ATT_DAY")).toLocalDate(), k -> new HashMap<>())
          .put(r.get("STATUS").toString(), (int) lng(r.get("N")));
    var out = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < 7; i++) {
      LocalDate d = mon.plusDays(i);
      var c = per.getOrDefault(d, Map.of());
      int marked = c.values().stream().mapToInt(Integer::intValue).sum();
      var m = new LinkedHashMap<String, Object>();
      m.put("date", d.toString());
      m.put("marked", marked);
      m.put("total", ids.size());
      for (String s : STATUSES)
        m.put(
            s.toLowerCase(),
            c.getOrDefault(s, 0) + (s.equals("PRESENT") ? c.getOrDefault("LATE", 0) : 0));
      out.add(m);
    }
    return out;
  }

  private void check(Map<String, Object> u, long studentId, Long teacherId) {
    boolean ok = students(u, teacherId).stream().anyMatch(s -> lng(s.get("ID")) == studentId);
    if (!ok)
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This student is not in your list");
  }

  @PutMapping("/mark")
  Map<String, Object> mark(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    long sid = lng(in.get("studentId"));
    LocalDate d = date(in.get("date"));
    if (d.isAfter(LocalDate.now())) throw bad("You cannot mark attendance for a future day");
    check(u, sid, null);
    String st = in.get("status") == null ? null : norm(in.get("status").toString().toUpperCase());
    String note = in.get("note") == null ? "" : in.get("note").toString().trim();
    if (note.length() > 300) throw bad("The note is too long");
    if (st != null && !STATUSES.contains(st)) throw bad("Unknown status");
    if (st == null && note.isEmpty())
      db.update(
          "delete from att_records where student_id=? and att_day=?",
          sid,
          java.sql.Date.valueOf(d));
    else
      JdbcUpsert.write(
          db,
          "att_records(student_id,att_day,status,note,marked_by,marked_at)",
          "student_id,att_day",
          "?,?,?,?,?,current_timestamp",
          sid,
          java.sql.Date.valueOf(d),
          st == null ? "PRESENT" : st,
          note,
          StaffScope.uid(u));
    return Map.of("saved", true);
  }

  @PostMapping("/mark-all")
  Map<String, Object> markAll(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    LocalDate d = date(in.get("date"));
    if (d.isAfter(LocalDate.now())) throw bad("You cannot mark attendance for a future day");
    String st = in.getOrDefault("status", "PRESENT").toString().toUpperCase();
    if (!STATUSES.contains(st)) throw bad("Unknown status");
    Long tid = in.get("teacherId") == null ? null : lng(in.get("teacherId"));
    int n = 0;
    for (var s : students(u, tid)) {
      long id = lng(s.get("ID"));
      Integer has =
          db.queryForObject(
              "select count(*) from att_records where student_id=? and att_day=?",
              Integer.class,
              id,
              java.sql.Date.valueOf(d));
      if (has != null && has > 0) continue;
      db.update(
          "insert into att_records(student_id,att_day,status,marked_by) values(?,?,?,?)",
          id,
          java.sql.Date.valueOf(d),
          st,
          StaffScope.uid(u));
      n++;
    }
    return Map.of("marked", n);
  }

  @PostMapping("/clear-day")
  Map<String, Object> clear(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    LocalDate d = date(in.get("date"));
    Long tid = in.get("teacherId") == null ? null : lng(in.get("teacherId"));
    int n = 0;
    for (var s : students(u, tid))
      n +=
          db.update(
              "delete from att_records where student_id=? and att_day=?",
              lng(s.get("ID")),
              java.sql.Date.valueOf(d));
    return Map.of("cleared", n);
  }

  @GetMapping("/history")
  Map<String, Object> history(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "weeks", defaultValue = "8") int weeksIn,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = staff(a);
    int weeks = Math.max(4, Math.min(16, weeksIn));
    LocalDate today = LocalDate.now(), first = today.with(DayOfWeek.MONDAY).minusWeeks(weeks - 1);
    var stu = students(u, teacherId);
    var ids = new ArrayList<Long>();
    for (var s : stu) ids.add(lng(s.get("ID")));
    var recs = new HashMap<Long, TreeMap<LocalDate, String>>();
    for (var r :
        db.queryForList(
            "select student_id,att_day,status from att_records where student_id in ("
                + StaffScope.in(ids)
                + ") and att_day>=? and att_day<=? order by att_day",
            java.sql.Date.valueOf(first),
            java.sql.Date.valueOf(today)))
      recs.computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new TreeMap<>())
          .put(((java.sql.Date) r.get("ATT_DAY")).toLocalDate(), r.get("STATUS").toString());
    var list = new ArrayList<Map<String, Object>>();
    for (var s : stu) {
      long id = lng(s.get("ID"));
      var map = recs.getOrDefault(id, new TreeMap<>());
      long p = 0, l = 0, ab = 0, ex = 0;
      for (var st : map.values()) {
        switch (st) {
          case "PRESENT", "LATE" -> p++;
          case "ABSENT" -> ab++;
          default -> ex++;
        }
      }
      int streak = 0;
      for (var e : map.descendingMap().entrySet()) {
        if (e.getValue().equals("PRESENT") || e.getValue().equals("LATE")) streak++;
        else if (e.getValue().equals("EXCUSED")) continue;
        else break;
      }
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("name", s.get("NAME"));
      m.put("rate", rate(p, l, ab));
      m.put("present", p);
      m.put("late", l);
      m.put("absent", ab);
      m.put("excused", ex);
      m.put("streak", streak);
      var days = new LinkedHashMap<String, String>();
      map.forEach((k, v) -> days.put(k.toString(), norm(v)));
      m.put("days", days);
      list.add(m);
    }
    list.sort(
        (x, y) -> {
          Double rx = (Double) x.get("rate"), ry = (Double) y.get("rate");
          if (rx == null && ry == null) return 0;
          if (rx == null) return 1;
          if (ry == null) return -1;
          return Double.compare(rx, ry);
        });
    var out = new LinkedHashMap<String, Object>();
    out.put("from", first.toString());
    out.put("weeks", weeks);
    out.put("students", list);
    return out;
  }

  @GetMapping("/teachers")
  List<Map<String, Object>> teachers(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = staff(a);
    if (!StaffScope.admin(u)) return List.of();
    return db
        .queryForList(
            "select id,name from users where roles like '%TEACHER%' and status='ACTIVE' order by name")
        .stream()
        .map(r -> Map.<String, Object>of("id", r.get("ID"), "name", r.get("NAME")))
        .toList();
  }
}
