package dev.satacademy.demo;

import java.time.*;
import java.time.format.TextStyle;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Money overview: what was received each month, what lessons were worth, what is outstanding and
 * what is coming.
 */
@RestController
@RequestMapping("/api/fin")
public class FinanceApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final StaffScope scope;
  private final DemoData demo;

  public FinanceApi(JdbcTemplate db, AuthService auth, StaffScope scope, DemoData demo) {
    this.db = db;
    this.auth = auth;
    this.scope = scope;
    this.demo = demo;
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private String str(Object o) {
    return o == null ? "" : o.toString().trim();
  }

  @GetMapping("/summary")
  Map<String, Object> summary(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "month", required = false) String monthS,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = auth.require(a);
    if (!StaffScope.staff(u))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers and admins can see finances");
    demo.ensure();
    YearMonth sel;
    try {
      sel = monthS == null || monthS.isBlank() ? YearMonth.now() : YearMonth.parse(monthS);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid month");
    }
    if (sel.isAfter(YearMonth.now())) sel = YearMonth.now();
    Long tid = StaffScope.admin(u) ? teacherId : null;
    var all = scope.allStudents(u, tid);
    var ids = new ArrayList<Long>();
    var names = new HashMap<Long, String>();
    var active = new HashSet<Long>();
    for (var s : all) {
      long id = lng(s.get("ID"));
      ids.add(id);
      names.put(id, s.get("NAME").toString());
      if ("ACTIVE".equals(s.get("STATUS"))) active.add(id);
    }
    String in = StaffScope.in(ids);
    LocalDate today = Academy.today();
    YearMonth first = sel.minusMonths(11);
    LocalDate from = first.atDay(1);
    var price = new HashMap<Long, Integer>();
    var pkgOf = new HashMap<Long, Integer>();
    for (var r :
        db.queryForList(
            "select student_id,package_size,price from student_billing where student_id in ("
                + in
                + ")")) {
      long id = lng(r.get("STUDENT_ID"));
      if (r.get("PRICE") != null) price.put(id, (int) lng(r.get("PRICE")));
      pkgOf.put(id, r.get("PACKAGE_SIZE") == null ? 10 : (int) lng(r.get("PACKAGE_SIZE")));
    }
    // ---- received money, per month
    var recv = new HashMap<YearMonth, long[]>();
    var history = new ArrayList<Map<String, Object>>();
    var byStuRecv = new HashMap<Long, long[]>();
    for (var r :
        db.queryForList(
            "select p.*,u.name by_name from att_payments p left join users u on u.id=p.recorded_by where p.student_id in ("
                + in
                + ") and p.paid_on>=? order by p.paid_on desc,p.id desc",
            java.sql.Date.valueOf(from))) {
      LocalDate d = ((java.sql.Date) r.get("PAID_ON")).toLocalDate();
      YearMonth ym = YearMonth.from(d);
      long amt = lng(r.get("AMOUNT"));
      var v = recv.computeIfAbsent(ym, k -> new long[3]);
      v[0] += amt;
      v[1] += lng(r.get("LESSONS"));
      v[2]++;
      if (ym.equals(sel)) {
        var m = new LinkedHashMap<String, Object>();
        m.put("id", r.get("ID"));
        m.put("date", d.toString());
        m.put("studentId", lng(r.get("STUDENT_ID")));
        m.put("name", names.getOrDefault(lng(r.get("STUDENT_ID")), "?"));
        m.put("lessons", r.get("LESSONS"));
        m.put("amount", r.get("AMOUNT") == null ? null : lng(r.get("AMOUNT")));
        m.put("note", str(r.get("NOTE")));
        m.put("by", str(r.get("BY_NAME")));
        history.add(m);
        var b = byStuRecv.computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new long[2]);
        b[0] += amt;
        b[1] += lng(r.get("LESSONS"));
      }
    }
    // ---- lessons attended per student per month (value of lessons = lessons x price per lesson)
    var attMonth = new HashMap<YearMonth, Map<Long, Integer>>();
    var attAll = new HashMap<Long, Integer>();
    var recent = new HashMap<Long, Integer>();
    LocalDate pace0 = today.minusDays(41);
    for (var r :
        db.queryForList(
            "select student_id,att_day from att_records where status in ('PRESENT','LATE') and student_id in ("
                + in
                + ")")) {
      long id = lng(r.get("STUDENT_ID"));
      LocalDate d = ((java.sql.Date) r.get("ATT_DAY")).toLocalDate();
      attAll.merge(id, 1, Integer::sum);
      if (!d.isBefore(pace0)) recent.merge(id, 1, Integer::sum);
      if (!d.isBefore(from))
        attMonth
            .computeIfAbsent(YearMonth.from(d), k -> new HashMap<>())
            .merge(id, 1, Integer::sum);
    }
    var months = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < 12; i++) {
      YearMonth ym = first.plusMonths(i);
      var v = recv.getOrDefault(ym, new long[3]);
      long billed = 0;
      int attended = 0;
      for (var e : attMonth.getOrDefault(ym, Map.of()).entrySet()) {
        attended += e.getValue();
        billed += (long) e.getValue() * price.getOrDefault(e.getKey(), 0);
      }
      var m = new LinkedHashMap<String, Object>();
      m.put("month", ym.toString());
      m.put("label", ym.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH));
      m.put("received", v[0]);
      m.put("lessonsPaid", v[1]);
      m.put("payments", v[2]);
      m.put("billed", billed);
      m.put("attended", attended);
      months.add(m);
    }
    Map<String, Object> cur = months.get(11), prev = months.get(10);
    // ---- outstanding and upcoming (active students only)
    var paidAll = new HashMap<Long, Long>();
    for (var r :
        db.queryForList(
            "select student_id,sum(lessons) n from att_payments where student_id in ("
                + in
                + ") group by student_id")) paidAll.put(lng(r.get("STUDENT_ID")), lng(r.get("N")));
    var startOf = new HashMap<Long, Integer>();
    for (var r :
        db.queryForList(
            "select student_id,starting_count from student_billing where student_id in ("
                + in
                + ")"))
      if (r.get("STARTING_COUNT") != null)
        startOf.put(lng(r.get("STUDENT_ID")), (int) lng(r.get("STARTING_COUNT")));
    long outLessons = 0, outAmount = 0, dueAmount = 0;
    int dueCount = 0;
    var upcoming = new ArrayList<Map<String, Object>>();
    long forecast30 = 0, forecast60 = 0;
    boolean missingPrice = false;
    for (long id : active) {
      int pkg = pkgOf.getOrDefault(id, 10);
      long owed =
          attAll.getOrDefault(id, 0) + startOf.getOrDefault(id, 0) - paidAll.getOrDefault(id, 0L);
      int pr = price.getOrDefault(id, 0);
      if (!price.containsKey(id)) missingPrice = true;
      if (owed > 0) {
        outLessons += owed;
        outAmount += owed * pr;
      }
      if (owed >= pkg) {
        dueCount++;
        dueAmount += owed * pr;
        continue;
      }
      double pace = recent.getOrDefault(id, 0) / 6.0;
      if (pace <= 0.05) continue;
      long lessonsLeft = pkg - Math.max(0, owed);
      int days = (int) Math.ceil(lessonsLeft / pace * 7);
      LocalDate when = today.plusDays(days);
      long amount = (long) pkg * pr;
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("name", names.get(id));
      m.put("expectedDate", when.toString());
      m.put("daysAway", days);
      m.put("lessonsLeft", lessonsLeft);
      m.put("amount", pr == 0 ? null : amount);
      m.put("perWeek", Math.round(pace * 10) / 10.0);
      upcoming.add(m);
      if (days <= 30) forecast30 += amount;
      if (days <= 60) forecast60 += amount;
    }
    upcoming.sort(Comparator.comparingInt(m -> (Integer) m.get("daysAway")));
    // ---- per student for the selected month
    var rows = new ArrayList<Map<String, Object>>();
    var attSel = attMonth.getOrDefault(sel, Map.of());
    for (long id : ids) {
      int att = attSel.getOrDefault(id, 0);
      long[] rv = byStuRecv.getOrDefault(id, new long[2]);
      long owed =
          attAll.getOrDefault(id, 0) + startOf.getOrDefault(id, 0) - paidAll.getOrDefault(id, 0L);
      boolean act = active.contains(id);
      if (att == 0 && rv[0] == 0 && !(act && owed > 0)) continue;
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("name", names.get(id));
      m.put("active", act);
      m.put("attended", att);
      m.put("billed", (long) att * price.getOrDefault(id, 0));
      m.put("received", rv[0]);
      m.put("lessonsPaid", rv[1]);
      m.put("owedLessons", Math.max(0, owed));
      m.put("owedAmount", Math.max(0, owed) * price.getOrDefault(id, 0));
      m.put("price", price.get(id));
      rows.add(m);
    }
    rows.sort((x, y) -> Long.compare(lng(y.get("owedAmount")), lng(x.get("owedAmount"))));
    var out = new LinkedHashMap<String, Object>();
    out.put("month", sel.toString());
    out.put("months", months);
    var kpi = new LinkedHashMap<String, Object>();
    kpi.put("received", cur.get("received"));
    kpi.put("receivedPrev", prev.get("received"));
    kpi.put("lessonsPaid", cur.get("lessonsPaid"));
    kpi.put("lessonsPaidPrev", prev.get("lessonsPaid"));
    kpi.put("payments", cur.get("payments"));
    kpi.put("billed", cur.get("billed"));
    kpi.put("attended", cur.get("attended"));
    kpi.put("outstandingAmount", outAmount);
    kpi.put("outstandingLessons", outLessons);
    kpi.put("dueCount", dueCount);
    kpi.put("dueAmount", dueAmount);
    kpi.put("forecast30", forecast30 + dueAmount);
    kpi.put("forecast60", forecast60 + dueAmount);
    kpi.put("missingPrice", missingPrice);
    out.put("kpi", kpi);
    out.put("upcoming", upcoming);
    out.put("payments", history);
    out.put("students", rows);
    out.put("currency", "AMD");
    var yt = 0L;
    for (var m : months) yt += lng(m.get("received"));
    out.put("yearTotal", yt);
    return out;
  }
}
