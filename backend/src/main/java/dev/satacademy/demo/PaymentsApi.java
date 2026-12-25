package dev.satacademy.demo;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lesson payments. A lesson counts when the student was marked Present or Late. Payment is due once
 * the number of unpaid lessons reaches the student's package size (default 10). Staff record a
 * payment ("mark as paid") and can request one through WhatsApp: the app logs the request and opens
 * WhatsApp with the message ready (no WhatsApp Business API yet).
 */
@RestController
@RequestMapping("/api/pay")
public class PaymentsApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final StaffScope scope;
  private final DemoData demo;
  private final CardVault vault;

  private final AuditLog audit;

  public PaymentsApi(
      JdbcTemplate db,
      AuthService auth,
      StaffScope scope,
      DemoData demo,
      CardVault vault,
      AuditLog audit) {
    this.audit = audit;
    this.db = db;
    this.auth = auth;
    this.scope = scope;
    this.demo = demo;
    this.vault = vault;
  }

  private long lng(Object o) {
    return o == null ? 0 : ((Number) o).longValue();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private String str(Object o) {
    return o == null ? "" : o.toString().trim();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private Map<String, Object> staff(String a) {
    var u = auth.require(a);
    if (!StaffScope.staff(u))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers and admins can manage payments");
    demo.ensure();
    return u;
  }

  private void check(Map<String, Object> u, long studentId) {
    boolean ok = scope.students(u, null).stream().anyMatch(s -> lng(s.get("ID")) == studentId);
    if (!ok)
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This student is not in your list");
  }

  private Integer intOrNull(Object o, String label, int min, int max) {
    if (o == null || str(o).isEmpty()) return null;
    int v;
    try {
      v = (int) Math.round(Double.parseDouble(str(o)));
    } catch (Exception e) {
      throw bad(label + " must be a number");
    }
    if (v < min || v > max) throw bad(label + " must be between " + min + " and " + max);
    return v;
  }

  @GetMapping("/overview")
  Map<String, Object> overview(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "teacherId", required = false) Long teacherId) {
    var u = staff(a);
    var stu = scope.students(u, StaffScope.admin(u) ? teacherId : null);
    var ids = new ArrayList<Long>();
    for (var s : stu) ids.add(lng(s.get("ID")));
    String in = StaffScope.in(ids);
    var users = new HashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select id,phone,guardian_name,guardian_phone,guardian_email,language from users where id in ("
                + in
                + ")")) users.put(lng(r.get("ID")), r);
    var billing = new HashMap<Long, Map<String, Object>>();
    for (var r : db.queryForList("select * from student_billing where student_id in (" + in + ")"))
      billing.put(lng(r.get("STUDENT_ID")), r);
    var dates = new HashMap<Long, List<LocalDate>>();
    for (var r :
        db.queryForList(
            "select student_id,att_day from att_records where status in ('PRESENT','LATE') and student_id in ("
                + in
                + ") order by student_id,att_day"))
      dates
          .computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new ArrayList<>())
          .add(((java.sql.Date) r.get("ATT_DAY")).toLocalDate());
    var paid = new HashMap<Long, Long>();
    var lastPay = new HashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select * from att_payments where student_id in ("
                + in
                + ") order by paid_on desc,id desc")) {
      long sid = lng(r.get("STUDENT_ID"));
      paid.merge(sid, lng(r.get("LESSONS")), Long::sum);
      lastPay.putIfAbsent(sid, r);
    }
    var lastReq = new HashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select * from pay_requests where student_id in (" + in + ") order by id desc"))
      lastReq.putIfAbsent(lng(r.get("STUDENT_ID")), r);
    var tmap = new HashMap<Long, List<Long>>();
    var teacherIds = new LinkedHashSet<Long>();
    teacherIds.add(StaffScope.uid(u));
    for (var r :
        db.queryForList(
            "select student_id,teacher_id from teacher_students where student_id in ("
                + in
                + ")")) {
      tmap.computeIfAbsent(lng(r.get("STUDENT_ID")), k -> new ArrayList<>())
          .add(lng(r.get("TEACHER_ID")));
      teacherIds.add(lng(r.get("TEACHER_ID")));
    }
    var list = new ArrayList<Map<String, Object>>();
    int due = 0, soon = 0;
    long expected = 0;
    for (var s : stu) {
      long id = lng(s.get("ID"));
      var us = users.get(id);
      var b = billing.get(id);
      int pkg = b == null || b.get("PACKAGE_SIZE") == null ? 10 : (int) lng(b.get("PACKAGE_SIZE"));
      Integer price = b == null || b.get("PRICE") == null ? null : (int) lng(b.get("PRICE"));
      String cur = b == null || b.get("CURRENCY") == null ? "AMD" : b.get("CURRENCY").toString();
      var ds = dates.getOrDefault(id, List.of());
      long pd = paid.getOrDefault(id, 0L);
      int start =
          b == null || b.get("STARTING_COUNT") == null ? 0 : (int) lng(b.get("STARTING_COUNT"));
      long owed = ds.size() + start - pd;
      String st = owed >= pkg ? "DUE" : owed >= pkg - 2 ? "SOON" : owed < 0 ? "PREPAID" : "OK";
      String gPhone = str(us.get("GUARDIAN_PHONE"));
      String pref =
          b != null && b.get("PAY_CONTACT") != null
              ? b.get("PAY_CONTACT").toString()
              : (gPhone.isEmpty() ? "STUDENT" : "PARENT");
      var m = new LinkedHashMap<String, Object>();
      m.put("id", id);
      m.put("name", s.get("NAME"));
      m.put("language", us.get("LANGUAGE"));
      m.put("studentPhone", str(us.get("PHONE")));
      m.put("guardianName", str(us.get("GUARDIAN_NAME")));
      m.put("guardianPhone", gPhone);
      m.put("guardianEmail", str(us.get("GUARDIAN_EMAIL")));
      m.put("attended", ds.size() + start);
      m.put("startingCount", start);
      m.put("paidLessons", pd);
      m.put("owed", owed);
      m.put("packageSize", pkg);
      m.put("status", st);
      m.put("price", price);
      m.put("currency", cur);
      m.put("payContact", pref);
      m.put("teacherIds", tmap.getOrDefault(id, List.of()));
      int dueIdx = (int) (pd + pkg - 1 - start);
      m.put(
          "dueSince",
          owed >= pkg && dueIdx >= 0 && dueIdx < ds.size() ? ds.get(dueIdx).toString() : null);
      var lp = lastPay.get(id);
      m.put(
          "lastPayment",
          lp == null
              ? null
              : Map.of(
                  "id",
                  lng(lp.get("ID")),
                  "date",
                  lp.get("PAID_ON").toString(),
                  "lessons",
                  lng(lp.get("LESSONS")),
                  "amount",
                  lp.get("AMOUNT") == null ? 0 : lng(lp.get("AMOUNT")),
                  "currency",
                  str(lp.get("CURRENCY"))));
      var lr = lastReq.get(id);
      m.put(
          "lastRequest",
          lr == null
              ? null
              : Map.of(
                  "at",
                  ms(lr.get("SENT_AT")),
                  "to",
                  str(lr.get("TO_NAME")),
                  "phone",
                  str(lr.get("TO_PHONE"))));
      if (st.equals("DUE")) {
        due++;
        if (price != null) expected += (long) price * owed;
      } else if (st.equals("SOON")) soon++;
      list.add(m);
    }
    var order = Map.of("DUE", 0, "SOON", 1, "OK", 2, "PREPAID", 3);
    list.sort(
        (x, y) -> {
          int c =
              Integer.compare(
                  order.get(x.get("STATUS") == null ? x.get("status").toString() : ""),
                  order.get(y.get("status").toString()));
          return c != 0 ? c : Long.compare(lng(y.get("owed")), lng(x.get("owed")));
        });
    var sum = new LinkedHashMap<String, Object>();
    sum.put("due", due);
    sum.put("soon", soon);
    sum.put("expected", expected);
    sum.put("students", list.size());
    var out = new LinkedHashMap<String, Object>();
    out.put("summary", sum);
    out.put("students", list);
    out.put("whatsappMode", "link");
    out.put("meId", StaffScope.uid(u));
    var cards = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select id,name,pay_card,pay_card_holder from users where id in ("
                + StaffScope.in(teacherIds)
                + ") and pay_card is not null and pay_card<>''")) {
      var c = new LinkedHashMap<String, Object>();
      c.put("userId", lng(r.get("ID")));
      c.put("name", r.get("NAME"));
      c.put("number", vault.decrypt(str(r.get("PAY_CARD"))));
      c.put("holder", str(r.get("PAY_CARD_HOLDER")));
      cards.add(c);
    }
    out.put("cards", cards);
    return out;
  }

  @PostMapping("/{id}/paid")
  Map<String, Object> markPaid(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    check(u, id);
    var b =
        db.queryForList("select package_size,currency from student_billing where student_id=?", id);
    int pkg =
        b.isEmpty() || b.get(0).get("PACKAGE_SIZE") == null
            ? 10
            : (int) lng(b.get(0).get("PACKAGE_SIZE"));
    Integer lessons = intOrNull(in.get("lessons"), "Lessons paid", 1, 60);
    if (lessons == null) lessons = pkg;
    Integer amount = intOrNull(in.get("amount"), "Amount", 0, 100_000_000);
    LocalDate d;
    try {
      d =
          in.get("paidOn") == null || str(in.get("paidOn")).isEmpty()
              ? Academy.today()
              : LocalDate.parse(str(in.get("paidOn")));
    } catch (Exception e) {
      throw bad("Choose a valid payment date");
    }
    if (d.isAfter(Academy.today())) throw bad("The payment date cannot be in the future");
    String note = str(in.get("note"));
    if (note.length() > 300) throw bad("The note is too long");
    String cur =
        b.isEmpty() || b.get(0).get("CURRENCY") == null
            ? "AMD"
            : b.get(0).get("CURRENCY").toString();
    db.update(
        "insert into att_payments(student_id,paid_on,lessons,amount,currency,note,recorded_by) values(?,?,?,?,?,?,?)",
        id,
        java.sql.Date.valueOf(d),
        lessons,
        amount,
        cur,
        note,
        StaffScope.uid(u));
    return Map.of(
        "saved",
        true,
        "id",
        db.queryForObject("select max(id) from att_payments where student_id=?", Long.class, id));
  }

  @DeleteMapping("/payments/{paymentId}")
  Map<String, Object> undo(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long paymentId) {
    var u = staff(a);
    var r =
        db.queryForList(
            "select student_id,paid_on,lessons,amount from att_payments where id=?", paymentId);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    check(u, lng(r.get(0).get("STUDENT_ID")));
    db.update("delete from att_payments where id=?", paymentId);
    audit.record(
        "PAYMENT_DELETED",
        "payment="
            + paymentId
            + " student="
            + r.get(0).get("STUDENT_ID")
            + " paidOn="
            + r.get(0).get("PAID_ON")
            + " lessons="
            + r.get(0).get("LESSONS")
            + " amount="
            + r.get(0).get("AMOUNT")
            + " by="
            + StaffScope.uid(u));
    return Map.of("deleted", true);
  }

  @GetMapping("/{id}/history")
  Map<String, Object> history(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staff(a);
    check(u, id);
    var pays = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select p.*,u.name by_name from att_payments p left join users u on u.id=p.recorded_by where p.student_id=? order by p.paid_on desc,p.id desc",
            id)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("id", r.get("ID"));
      m.put("paidOn", r.get("PAID_ON").toString());
      m.put("lessons", r.get("LESSONS"));
      m.put("amount", r.get("AMOUNT"));
      m.put("currency", r.get("CURRENCY"));
      m.put("note", str(r.get("NOTE")));
      m.put("by", str(r.get("BY_NAME")));
      pays.add(m);
    }
    var reqs = new ArrayList<Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select r.*,u.name by_name from pay_requests r left join users u on u.id=r.sent_by where r.student_id=? order by r.id desc limit 10",
            id)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("at", ms(r.get("SENT_AT")));
      m.put("to", str(r.get("TO_NAME")));
      m.put("phone", str(r.get("TO_PHONE")));
      m.put("by", str(r.get("BY_NAME")));
      reqs.add(m);
    }
    return Map.of("payments", pays, "requests", reqs);
  }

  @PutMapping("/{id}/settings")
  Map<String, Object> settings(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    check(u, id);
    Integer pkg = intOrNull(in.get("packageSize"), "Lessons per payment", 1, 60);
    Integer price = intOrNull(in.get("price"), "Price", 0, 100_000_000);
    Integer startCount = intOrNull(in.get("startingCount"), "Classes already attended", 0, 60);
    String pc = str(in.get("payContact")).toUpperCase();
    if (!pc.isEmpty() && !Set.of("PARENT", "STUDENT").contains(pc))
      throw bad("Choose parent or student");
    String cur = str(in.get("currency")).toUpperCase();
    if (cur.isEmpty()) {
      var ex = db.queryForList("select currency from student_billing where student_id=?", id);
      cur =
          ex.isEmpty() || ex.get(0).get("CURRENCY") == null
              ? "AMD"
              : ex.get(0).get("CURRENCY").toString();
    }
    if (!Set.of("AMD", "USD").contains(cur)) throw bad("Choose AMD or USD");
    if (startCount == null) {
      var ex =
          db.queryForList(
              "select starting_count from student_billing where student_id=?", Integer.class, id);
      startCount = ex.isEmpty() || ex.get(0) == null ? 0 : ex.get(0);
    }
    JdbcUpsert.write(
        db,
        "student_billing(student_id,package_size,price,currency,pay_contact,starting_count)",
        "student_id",
        "?,?,?,?,?,?",
        id,
        pkg == null ? 10 : pkg,
        price,
        cur,
        pc.isEmpty() ? null : pc,
        startCount);
    return Map.of("saved", true);
  }

  /**
   * Normalises an Armenian or international number to digits with country code, as WhatsApp links
   * need.
   */
  private String wa(String raw) {
    String d = raw.replaceAll("[^0-9+]", "");
    boolean plus = d.startsWith("+");
    d = d.replaceAll("\\D", "");
    if (d.startsWith("00")) d = d.substring(2);
    else if (!plus && d.startsWith("0") && d.length() == 9) d = "374" + d.substring(1);
    else if (!plus && d.length() == 8) d = "374" + d;
    if (d.length() < 8 || d.length() > 15)
      throw bad(
          "That phone number does not look right. Use the international format, for example +1 555 010 1234");
    return d;
  }

  @PostMapping("/{id}/request")
  Map<String, Object> request(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    check(u, id);
    String phone = wa(str(in.get("toPhone")));
    String msg = str(in.get("message"));
    if (msg.isEmpty()) throw bad("Write the message first");
    if (msg.length() > 1500) throw bad("The message is too long (1500 characters at most)");
    db.update(
        "insert into pay_requests(student_id,to_name,to_phone,message,sent_by) values(?,?,?,?,?)",
        id,
        str(in.get("toName")),
        phone,
        msg,
        StaffScope.uid(u));
    String pc = str(in.get("payContact")).toUpperCase();
    if (Boolean.TRUE.equals(in.get("remember")) && Set.of("PARENT", "STUDENT").contains(pc))
      JdbcUpsert.write(
          db,
          "student_billing(student_id,package_size,price,currency,pay_contact)",
          "student_id",
          "?,coalesce((select package_size from student_billing where student_id=?),10),(select price from student_billing where student_id=?),'AMD',?",
          id,
          id,
          id,
          pc);
    // WhatsApp (especially the desktop app) shows emoji that arrive through a link as broken boxes,
    // so they are left out of the link
    String linkText =
        msg.replaceAll("[\\x{10000}-\\x{10FFFF}\\x{2190}-\\x{2BFF}\\x{FE0F}\\x{200D}]", "")
            .replaceAll("[ \\t]{2,}", " ")
            .trim();
    return Map.of(
        "phone",
        phone,
        "url",
        "https://wa.me/"
            + phone
            + "?text="
            + URLEncoder.encode(linkText, StandardCharsets.UTF_8).replace("+", "%20"));
  }
}
