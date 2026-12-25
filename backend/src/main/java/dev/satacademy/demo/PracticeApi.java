package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.sql.Timestamp;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Full-length practice tests: modules with official timings, server-authoritative timers, no answer
 * checking during the test.
 */
@RestController
@RequestMapping("/api/pt")
public class PracticeApi {
  private static final Logger log = LoggerFactory.getLogger(PracticeApi.class);

  @org.springframework.beans.factory.annotation.Value("${app.demo-seed.enabled:true}")
  private boolean demoSeed;

  private final JdbcTemplate db;
  private final AuthService auth;
  private final ObjectMapper json;
  private final HomeworkApi homework;
  private final Qb2Store store;
  private final AccessApi access;
  private static final int BREAK_SECONDS = 600;

  public PracticeApi(
      JdbcTemplate db,
      AuthService auth,
      ObjectMapper json,
      HomeworkApi homework,
      Qb2Store store,
      AccessApi access) {
    this.access = access;
    this.store = store;
    this.db = db;
    this.auth = auth;
    this.json = json;
    this.homework = homework;
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  /** A time for the screens: null when there is none, never 1 January 1970. */
  private Long at(Object ts) {
    return ts == null ? null : ((Timestamp) ts).getTime();
  }

  private long ms(Object ts) {
    return ts == null ? 0 : ((Timestamp) ts).getTime();
  }

  private static String sectionName(String s) {
    return "READING_WRITING".equals(s) ? "Reading and Writing" : "Math";
  }

  /** Creates a sample Math test from the imported question bank the first time tests are listed. */
  private synchronized void ensureSample() {
    if (!demoSeed) return;
    Integer n = db.queryForObject("select count(*) from pt_tests", Integer.class);
    if (n != null && n > 0) return;
    var ids =
        db.queryForList("select id from test_questions order by collection_id,ordinal", Long.class);
    if (ids.size() < 44) return;
    db.update(
        "insert into pt_tests(slug,name,description) values(?,?,?)",
        "sample-math-practice-test",
        "Sample Practice Test (Math)",
        "Two Math modules of 22 questions, timed like the Digital SAT (35 minutes each). Built from the imported question bank as a sample; real tests will be added by your teachers.");
    long testId =
        db.queryForObject(
            "select id from pt_tests where slug=?", Long.class, "sample-math-practice-test");
    for (int m = 0; m < 2; m++) {
      long mid =
          JdbcInserts.id(
              db,
              "insert into pt_modules(test_id,section,ordinal,name,duration_seconds,break_after_seconds) values(?,?,?,?,?,?)",
              testId,
              "MATH",
              m + 1,
              "Math, Module " + (m + 1),
              35 * 60,
              0);
      for (int i = 0; i < 22; i++)
        db.update(
            "insert into pt_module_questions(module_id,ordinal,question_id) values(?,?,?)",
            mid,
            i + 1,
            ids.get(m * 22 + i));
    }
  }

  private List<Map<String, Object>> modulesOf(long testId) {
    return db.query(
        "select m.id,m.section,m.ordinal,m.name,m.duration_seconds,m.break_after_seconds,(select count(*) from pt_module_questions q where q.module_id=m.id) qn from pt_modules m where m.test_id=? order by m.ordinal",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          m.put("id", rs.getLong("id"));
          m.put("section", rs.getString("section"));
          m.put("sectionName", sectionName(rs.getString("section")));
          m.put("ordinal", rs.getInt("ordinal"));
          m.put("name", rs.getString("name"));
          m.put("durationSeconds", rs.getInt("duration_seconds"));
          m.put("breakAfterSeconds", rs.getInt("break_after_seconds"));
          m.put("questionCount", rs.getInt("qn"));
          return m;
        },
        testId);
  }

  @GetMapping("/tests")
  List<Map<String, Object>> tests(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var user = auth.require(a);
    ensureSample();
    long userId = uid(user);
    var list =
        db.query(
            "select id,name,description,package_no from pt_tests order by id",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              long id = rs.getLong("id");
              var mods = modulesOf(id);
              m.put("access", access.status(user, "TEST", id));
              m.put("id", id);
              m.put("name", rs.getString("name"));
              m.put("package", rs.getInt("package_no"));
              m.put("description", Objects.toString(rs.getString("description"), ""));
              m.put("modules", mods);
              m.put(
                  "questionCount",
                  mods.stream().mapToInt(x -> (Integer) x.get("questionCount")).sum());
              m.put(
                  "totalSeconds",
                  mods.stream().mapToInt(x -> (Integer) x.get("durationSeconds")).sum());
              m.put(
                  "attempts",
                  db.query(
                      "select id,mode,status,started_at,finished_at from pt_attempts where user_id=? and test_id=? order by id desc",
                      (r2, k) -> {
                        var x = new LinkedHashMap<String, Object>();
                        x.put("id", r2.getLong("id"));
                        x.put("mode", r2.getString("mode"));
                        x.put("status", r2.getString("status"));
                        x.put("startedAt", at(r2.getTimestamp("started_at")));
                        x.put("finishedAt", at(r2.getTimestamp("finished_at")));
                        return x;
                      },
                      userId,
                      id));
              return m;
            });
    // Highest test number first ("Practice Test 87" before "Practice Test 79"); newest first on
    // ties.
    List<Map<String, Object>> out = new ArrayList<>(list);
    out.sort(
        Comparator.comparingInt((Map<String, Object> t) -> testNumber(t.get("name")))
            .thenComparingLong(t -> (Long) t.get("id"))
            .reversed());
    return out;
  }

  private static int testNumber(Object name) {
    var m = java.util.regex.Pattern.compile("(\\d+)\\s*$").matcher(Objects.toString(name, ""));
    return m.find() ? Integer.parseInt(m.group(1)) : -1;
  }

  /**
   * Admin: creates a practice test from questions that are already in the question bank, referenced
   * by their external ids. Body: {name, description, modules:[{section:"READING_WRITING"|"MATH",
   * name, durationSeconds, breakAfterSeconds, externalIds:[...]}]}
   */
  @Transactional(rollbackFor = IOException.class)
  @PostMapping("/tests")
  Map<String, Object> createTest(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    if (!((List<?>) user.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only an admin can create practice tests");
    return writeTest(in);
  }

  private static final String MONTHS =
      "(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)";
  private static final java.util.regex.Pattern SITTING =
      java.util.regex.Pattern.compile(
          "(?i)((^|[^a-z])"
              + MONTHS
              + "[ ._-]*20\\d\\d(\\D|$))|((^|\\D)20\\d\\d[ ._-]*"
              + MONTHS
              + "([^a-z]|$))");

  /**
   * Package 2 holds tests named after a sitting, such as "Aug 2024"; a manifest may also name the
   * package.
   */
  static int packageOf(String name, Object requested) {
    if (requested == null) return SITTING.matcher(name).find() ? 2 : 1;
    if (requested instanceof Number n && (n.intValue() == 1 || n.intValue() == 2))
      return n.intValue();
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A test package must be 1 or 2");
  }

  Map<String, Object> writeTest(Map<String, Object> in) {
    String name = Objects.toString(in.get("name"), "").trim();
    if (name.isEmpty() || name.length() > 200)
      throw bad("Give the test a name (up to 200 characters)");
    if (!(in.get("modules") instanceof List<?> mods) || mods.isEmpty() || mods.size() > 16)
      throw bad("A test needs between one and sixteen modules");
    var plan = new ArrayList<Map<?, ?>>();
    var all = new ArrayList<List<Long>>();
    for (Object mo : mods) {
      if (!(mo instanceof Map<?, ?> m)) throw bad("Invalid module");
      plan.add(m);
      String sec = Objects.toString(m.get("section"), "");
      if (!"MATH".equals(sec) && !"READING_WRITING".equals(sec))
        throw bad("Module section must be MATH or READING_WRITING");
      if (!(m.get("externalIds") instanceof List<?> ex)
          || ex.isEmpty()
          || ex.size() > 100
          || new HashSet<>(ex).size() != ex.size())
        throw bad("Every module needs up to 100 distinct questions");
      if (!(m.get("durationSeconds") instanceof Number duration)
          || duration.longValue() < 1
          || duration.longValue() > 10800) throw bad("Every module needs a valid duration");
      if (m.get("breakAfterSeconds") instanceof Number breakDuration
          && (breakDuration.longValue() < 0 || breakDuration.longValue() > 3600))
        throw bad("Invalid break duration");
      var ids = new ArrayList<Long>();
      for (Object e : ex) {
        var f =
            db.queryForList(
                "select id from test_questions where external_id=? for update",
                Long.class,
                Objects.toString(e));
        if (f.isEmpty()) throw bad("Question not found: " + e);
        ids.add(f.get(0));
      }
      all.add(ids);
    }
    String slug = name.toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
    if (slug.isEmpty()) slug = "test";
    slug =
        slug.substring(0, Math.min(slug.length(), 108))
            + "-"
            + UUID.randomUUID().toString().substring(0, 8);
    String description = Objects.toString(in.get("description"), "");
    if (description.length() > 1000) throw bad("The description is too long");
    int testPackage = packageOf(name, in.get("package"));
    long testId =
        JdbcInserts.id(
            db,
            "insert into pt_tests(slug,name,description,package_no) values(?,?,?,?)",
            slug,
            name,
            description,
            testPackage);
    for (int i = 0; i < plan.size(); i++) {
      var m = plan.get(i);
      long mid =
          JdbcInserts.id(
              db,
              "insert into pt_modules(test_id,section,ordinal,name,duration_seconds,break_after_seconds) values(?,?,?,?,?,?)",
              testId,
              m.get("section"),
              i + 1,
              Objects.toString(m.get("name"), "Module " + (i + 1)),
              ((Number) m.get("durationSeconds")).intValue(),
              m.get("breakAfterSeconds") instanceof Number b ? b.intValue() : 0);
      var ids = all.get(i);
      for (int k = 0; k < ids.size(); k++)
        db.update(
            "insert into pt_module_questions(module_id,ordinal,question_id) values(?,?,?)",
            mid,
            k + 1,
            ids.get(k));
    }
    return Map.of("id", testId, "modules", plan.size());
  }

  /**
   * Admin: removes a practice test that nobody has attempted yet (modules, question links and score
   * tables go with it). The questions stay in the bank.
   */
  @Transactional(rollbackFor = IOException.class)
  @DeleteMapping("/tests/{id}")
  Map<String, Object> deleteTest(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var user = auth.require(a);
    if (!isAdmin(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only an admin can delete practice tests");
    if (db.queryForList("select id from pt_tests where id=? for update", Long.class, id).isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Test not found");
    Integer attempts =
        db.queryForObject("select count(*) from pt_attempts where test_id=?", Integer.class, id);
    if (attempts != null && attempts > 0)
      throw bad("This test already has student attempts and cannot be deleted");
    db.update(
        "delete from pt_module_questions where module_id in (select id from pt_modules where test_id=?)",
        id);
    db.update("delete from pt_modules where test_id=?", id);
    db.update("delete from pt_score_tables where test_id=?", id);
    db.update("delete from access_grants where kind='TEST' and ref_id=?", id);
    db.update("delete from pt_tests where id=?", id);
    return Map.of("deleted", id);
  }

  @Transactional(rollbackFor = IOException.class)
  @PostMapping("/attempts")
  Map<String, Object> create(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var user = auth.require(a);
    long userId = uid(user);
    long testId = ((Number) in.get("testId")).longValue();
    String mode = "UNTIMED".equals(in.get("mode")) ? "UNTIMED" : "TIMED";
    access.require(user, "TEST", testId);
    if (db.queryForList("select id from pt_tests where id=? for update", Long.class, testId)
        .isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Test not found");
    var all = modulesOf(testId);
    if (all.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Test not found");
    Set<Long> want = new HashSet<>();
    if (in.get("moduleIds") instanceof List<?> l)
      for (Object o : l) want.add(((Number) o).longValue());
    var chosen =
        all.stream().filter(m -> want.isEmpty() || want.contains((Long) m.get("id"))).toList();
    if (chosen.isEmpty()) throw bad("Choose at least one module");
    // Serialize starts for this student while retaining the explicit “start a new attempt” action.
    db.queryForObject("select id from users where id=? for update", Long.class, userId);
    // Finish the older attempt before creating its replacement.
    db.update(
        "update pt_attempts set status='ABANDONED',finished_at=current_timestamp where user_id=? and test_id=? and status='IN_PROGRESS'",
        userId,
        testId);
    long id =
        JdbcInserts.id(
            db,
            "insert into pt_attempts(user_id,test_id,mode,module_ids) values(?,?,?,?)",
            userId,
            testId,
            mode,
            json.writeValueAsString(chosen.stream().map(m -> m.get("id")).toList()));
    log.atInfo()
        .addKeyValue("event", "exam_attempt_created")
        .addKeyValue("test_id", testId)
        .addKeyValue("mode", mode)
        .log("Exam attempt created");
    return Map.of("id", id);
  }

  private boolean isAdmin(Map<String, Object> u) {
    return ((List<?>) u.get("roles")).contains("ADMIN");
  }

  private boolean teaches(long teacher, long student) {
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            teacher,
            student);
    return n != null && n > 0;
  }

  /** Read access: the student, an admin, or a teacher whose student it is. */
  private Map<String, Object> loadAttempt(long attemptId, Map<String, Object> user) {
    var rows = db.queryForList("select * from pt_attempts where id=? for update", attemptId);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var r = rows.get(0);
    long owner = ((Number) r.get("user_id")).longValue();
    if (owner != uid(user)
        && (auth.isStudent(user) || (!isAdmin(user) && !teaches(uid(user), owner))))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    return r;
  }

  /** Write access (answer, continue, submit): only the student who owns the attempt. */
  private Map<String, Object> loadOwn(long attemptId, Map<String, Object> user) {
    var r = loadAttempt(attemptId, user);
    if (((Number) r.get("user_id")).longValue() != uid(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only the student can change this attempt");
    return r;
  }

  private List<Long> moduleIds(Map<String, Object> att) throws IOException {
    var out = new ArrayList<Long>();
    for (var n : json.readTree(att.get("module_ids").toString())) out.add(n.asLong());
    return out;
  }

  private Map<String, Object> activeModuleAttempt(long attemptId, long moduleId) {
    var rows =
        db.queryForList(
            "select * from pt_module_attempts where attempt_id=? and module_id=? order by id desc limit 1",
            attemptId,
            moduleId);
    return rows.isEmpty() ? null : rows.get(0);
  }

  /** Starts the module at current_index. */
  private void startModule(Map<String, Object> att, List<Long> mods) {
    long attemptId = ((Number) att.get("id")).longValue();
    int idx = ((Number) att.get("current_index")).intValue();
    long moduleId = mods.get(idx);
    int dur =
        db.queryForObject(
            "select duration_seconds from pt_modules where id=?", Integer.class, moduleId);
    boolean timed = "TIMED".equals(att.get("mode"));
    long now = System.currentTimeMillis();
    db.update(
        "insert into pt_module_attempts(attempt_id,module_id,started_at,deadline_at) values(?,?,?,?)",
        attemptId,
        moduleId,
        new Timestamp(now),
        timed ? new Timestamp(now + dur * 1000L) : null);
    db.update("update pt_attempts set phase='MODULE',break_until=null where id=?", attemptId);
  }

  /** Tells the student's teachers that a test was finished, with the main numbers. */
  private void announce(long attemptId) {
    try {
      var att = db.queryForList("select * from pt_attempts where id=?", attemptId).get(0);
      var fin =
          db.queryForList("select finished_at from pt_attempts where id=?", attemptId)
              .get(0)
              .get("finished_at");
      homework.onTestCompleted(
          attemptId,
          ((Number) att.get("user_id")).longValue(),
          db.queryForObject(
              "select name from pt_tests where id=?",
              String.class,
              ((Number) att.get("test_id")).longValue()),
          score(attemptId, true),
          ms(att.get("started_at")),
          ms(fin));
    } catch (Exception e) {
      /* never block the student */
    }
  }

  /** Ends the active module (manually or because time ran out) and moves the attempt on. */
  private void submitModule(Map<String, Object> att, List<Long> mods) {
    long attemptId = ((Number) att.get("id")).longValue();
    int idx = ((Number) att.get("current_index")).intValue();
    long moduleId = mods.get(idx);
    db.update(
        "update pt_module_attempts set submitted_at=current_timestamp where attempt_id=? and module_id=? and submitted_at is null",
        attemptId,
        moduleId);
    if (idx >= mods.size() - 1) {
      db.update(
          "update pt_attempts set status='COMPLETED',phase='DONE',finished_at=current_timestamp where id=?",
          attemptId);
      announce(attemptId);
      log.atInfo()
          .addKeyValue("event", "exam_completed")
          .addKeyValue("test_id", att.get("test_id"))
          .log("Exam completed");
      return;
    }
    Integer brk =
        db.queryForObject(
            "select break_after_seconds from pt_modules where id=?", Integer.class, moduleId);
    String
        curSec =
            db.queryForObject("select section from pt_modules where id=?", String.class, moduleId),
        nextSec =
            db.queryForObject(
                "select section from pt_modules where id=?", String.class, mods.get(idx + 1));
    Timestamp until = null;
    if ("TIMED".equals(att.get("mode")) && !curSec.equals(nextSec)) {
      int secs = brk != null && brk > 0 ? brk : BREAK_SECONDS;
      until = new Timestamp(System.currentTimeMillis() + secs * 1000L);
    }
    db.update("update pt_attempts set phase='BETWEEN',break_until=? where id=?", until, attemptId);
  }

  /** Auto-submits the active module when its server deadline has passed. */
  private Map<String, Object> settle(Map<String, Object> att) throws IOException {
    if (!"IN_PROGRESS".equals(att.get("status")) || !"MODULE".equals(att.get("phase"))) return att;
    var mods = moduleIds(att);
    long moduleId = mods.get(((Number) att.get("current_index")).intValue());
    var ma = activeModuleAttempt(((Number) att.get("id")).longValue(), moduleId);
    if (ma != null
        && ma.get("submitted_at") == null
        && ma.get("deadline_at") != null
        && ms(ma.get("deadline_at")) <= System.currentTimeMillis()) {
      submitModule(att, mods);
      return db.queryForList("select * from pt_attempts where id=?", att.get("id")).get(0);
    }
    return att;
  }

  private Map<String, Object> state(long attemptId, Map<String, Object> user) throws IOException {
    var att = settle(loadAttempt(attemptId, user));
    var mods = moduleIds(att);
    int idx = ((Number) att.get("current_index")).intValue();
    var out = new LinkedHashMap<String, Object>();
    var a = new LinkedHashMap<String, Object>();
    long testId = ((Number) att.get("test_id")).longValue();
    a.put("id", attemptId);
    a.put("testId", testId);
    a.put(
        "testName",
        db.queryForObject("select name from pt_tests where id=?", String.class, testId));
    a.put("mode", att.get("mode"));
    a.put("status", att.get("status"));
    a.put("phase", att.get("phase"));
    a.put("currentIndex", idx);
    a.put("breakUntil", ms(att.get("break_until")));
    a.put("now", System.currentTimeMillis());
    out.put("attempt", a);
    var all = new HashMap<Long, Map<String, Object>>();
    for (var m : modulesOf(testId)) all.put((Long) m.get("id"), m);
    var list = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < mods.size(); i++) {
      var m = new LinkedHashMap<>(all.get(mods.get(i)));
      var ma = activeModuleAttempt(attemptId, mods.get(i));
      m.put(
          "status",
          ma == null ? "PENDING" : ma.get("submitted_at") != null ? "SUBMITTED" : "ACTIVE");
      list.add(m);
    }
    out.put("modules", list);
    if ("MODULE".equals(att.get("phase"))) {
      long moduleId = mods.get(idx);
      var ma = activeModuleAttempt(attemptId, moduleId);
      var cur = new LinkedHashMap<String, Object>();
      cur.put("moduleId", moduleId);
      cur.put("startedAt", ms(ma.get("started_at")));
      cur.put("deadlineAt", ms(ma.get("deadline_at")));
      cur.put("questions", moduleQuestions(moduleId));
      var ans = new LinkedHashMap<String, Object>();
      for (var r :
          db.queryForList(
              "select question_id,answer,marked,eliminated from pt_answers where attempt_id=?",
              attemptId)) {
        var x = new LinkedHashMap<String, Object>();
        x.put("answer", Objects.toString(r.get("answer"), ""));
        x.put("marked", Boolean.TRUE.equals(r.get("marked")));
        x.put(
            "eliminated",
            r.get("eliminated") == null || r.get("eliminated").toString().isBlank()
                ? List.of()
                : List.of(r.get("eliminated").toString().split(",")));
        ans.put(r.get("question_id").toString(), x);
      }
      cur.put("answers", ans);
      out.put("current", cur);
    }
    return out;
  }

  private List<Map<String, Object>> moduleQuestions(long moduleId) {
    var options = new HashMap<Long, List<Map<String, Object>>>();
    db.query(
        "select o.question_id,o.choice,o.option_text,o.render_mode from test_question_options o join pt_module_questions mq on mq.question_id=o.question_id where mq.module_id=? order by o.question_id,o.choice",
        rs -> {
          long id = rs.getLong("question_id");
          String choice = rs.getString("choice");
          options
              .computeIfAbsent(id, ignored -> new ArrayList<>())
              .add(
                  Map.of(
                      "choice",
                      choice,
                      "text",
                      Objects.toString(rs.getString("option_text"), ""),
                      "renderMode",
                      rs.getString("render_mode"),
                      "imageUrl",
                      "/api/tests/questions/" + id + "/asset/option/" + choice));
        },
        moduleId);
    return db.query(
        "select q.id,mq.ordinal,q.answer_type from pt_module_questions mq join test_questions q on q.id=mq.question_id where mq.module_id=? order by mq.ordinal",
        (rs, ignored) -> {
          var question = new LinkedHashMap<String, Object>();
          long id = rs.getLong("id");
          question.put("id", id);
          question.put("ordinal", rs.getInt("ordinal"));
          question.put("answerType", rs.getString("answer_type"));
          question.put("problemImageUrl", "/api/tests/questions/" + id + "/asset/problem");
          var content = store.content(id);
          if (content != null) question.put("content", content);
          question.put("options", options.getOrDefault(id, List.of()));
          return question;
        },
        moduleId);
  }

  @Transactional(rollbackFor = IOException.class)
  @GetMapping("/attempts/{id}")
  Map<String, Object> get(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id)
      throws IOException {
    return state(id, auth.require(a));
  }

  @Transactional(rollbackFor = IOException.class)
  @PostMapping("/attempts/{id}/begin")
  Map<String, Object> begin(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id)
      throws IOException {
    var user = auth.require(a);
    var att = loadOwn(id, user);
    if (((Number) att.get("user_id")).longValue() != uid(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    if ("COUNTDOWN".equals(att.get("phase"))) startModule(att, moduleIds(att));
    return state(id, user);
  }

  @Transactional(rollbackFor = IOException.class)
  @PostMapping("/attempts/{id}/continue")
  Map<String, Object> next(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id)
      throws IOException {
    var user = auth.require(a);
    var att = loadOwn(id, user);
    if (((Number) att.get("user_id")).longValue() != uid(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    if ("BETWEEN".equals(att.get("phase"))) {
      db.update("update pt_attempts set current_index=current_index+1 where id=?", id);
      att = loadOwn(id, user);
      startModule(att, moduleIds(att));
    }
    return state(id, user);
  }

  @Transactional(rollbackFor = IOException.class)
  @PostMapping("/attempts/{id}/submit")
  Map<String, Object> submit(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody(required = false) Map<String, Object> in)
      throws IOException {
    var user = auth.require(a);
    var att = settle(loadOwn(id, user));
    if (((Number) att.get("user_id")).longValue() != uid(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    if ("IN_PROGRESS".equals(att.get("status")) && "MODULE".equals(att.get("phase"))) {
      var modules = moduleIds(att);
      long current = modules.get(((Number) att.get("current_index")).intValue());
      if (in == null
          || (in.get("moduleId") instanceof Number requested && requested.longValue() == current)) {
        submitModule(att, modules);
      }
    }
    return state(id, user);
  }

  @Transactional(rollbackFor = IOException.class, noRollbackFor = ResponseStatusException.class)
  @PutMapping("/attempts/{id}/answers")
  Map<String, Object> answer(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var user = auth.require(a);
    var att = settle(loadOwn(id, user));
    if (((Number) att.get("user_id")).longValue() != uid(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    if (!"IN_PROGRESS".equals(att.get("status")) || !"MODULE".equals(att.get("phase")))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "This module is already submitted");
    long qid = ((Number) in.get("questionId")).longValue();
    long moduleId = moduleIds(att).get(((Number) att.get("current_index")).intValue());
    Integer inModule =
        db.queryForObject(
            "select count(*) from pt_module_questions where module_id=? and question_id=?",
            Integer.class,
            moduleId,
            qid);
    if (inModule == null || inModule == 0) throw bad("Question is not in the current module");
    String ans = Objects.toString(in.get("answer"), "").trim();
    if (!ans.matches("[A-Da-d]")) AnswerChecker.requireShortAnswer(ans);
    boolean marked = Boolean.TRUE.equals(in.get("marked"));
    String elim = "";
    if (in.get("eliminated") instanceof List<?> l) {
      var sb = new StringJoiner(",");
      for (Object o : l) if (o != null && o.toString().matches("[A-D]")) sb.add(o.toString());
      elim = sb.toString();
    }
    JdbcUpsert.write(
        db,
        "pt_answers(attempt_id,question_id,answer,marked,eliminated,updated_at)",
        "attempt_id,question_id",
        "?,?,?,?,?,current_timestamp",
        id,
        qid,
        ans,
        marked,
        elim);
    return Map.of("saved", true);
  }

  /** Raw scores per module for an attempt. */
  /**
   * The {low, high} estimate of one section: the official raw-to-scaled table of the test when
   * staff have entered one, otherwise the planning bands of ScoreModel.
   */
  int[] scaled(long testId, String section, int correct, int total) {
    var t =
        db.queryForList(
            "select scaled from pt_score_tables where test_id=? and section=? and raw=?",
            Integer.class,
            testId,
            section,
            correct);
    if (!t.isEmpty()) return new int[] {t.get(0), t.get(0)};
    return ScoreModel.band(section, correct, total);
  }

  /** What the score tables and the goal planner on the results screen are drawn from. */
  @GetMapping("/score-model")
  Map<String, Object> scoreModel(
      @RequestHeader(value = "Authorization", required = false) String a) {
    auth.require(a);
    return ScoreModel.tables();
  }

  /**
   * Per section totals of a set of module results. A section gets an estimated scaled score only
   * when it has both of its modules, each submitted with at least one answer; total only when both
   * sections qualify. With no qualifying section the report says eligible=false and lists raw
   * counts.
   */
  private static boolean complete(int[] s) {
    return s[2] >= 2 && s[3] == s[2];
  }

  Map<String, Object> scoreReport(long testId, List<Map<String, Object>> mods) {
    var secs = new LinkedHashMap<String, int[]>();
    for (var m : mods) {
      var s = secs.computeIfAbsent(Objects.toString(m.get("section")), k -> new int[4]);
      s[0] += (Integer) m.get("correct");
      s[1] += (Integer) m.get("total");
      s[2]++;
      if (Boolean.TRUE.equals(m.get("submitted")) && (Integer) m.get("answered") > 0) s[3]++;
    }
    boolean eligible = secs.values().stream().anyMatch(PracticeApi::complete);
    var out = new LinkedHashMap<String, Object>();
    var list = new ArrayList<Map<String, Object>>();
    int sum = 0, low = 0, high = 0, scored = 0;
    for (var e : secs.entrySet()) {
      if (eligible && !complete(e.getValue())) continue;
      var x = new LinkedHashMap<String, Object>();
      x.put("section", e.getKey());
      x.put("sectionName", sectionName(e.getKey()));
      x.put("correct", e.getValue()[0]);
      x.put("total", e.getValue()[1]);
      if (eligible) {
        var b = scaled(testId, e.getKey(), e.getValue()[0], e.getValue()[1]);
        int mid = ScoreModel.nearestTen((b[0] + b[1]) / 2.0);
        sum += mid;
        low += b[0];
        high += b[1];
        scored++;
        x.put("scaled", mid);
        x.put("low", b[0]);
        x.put("high", b[1]);
        x.put("percentileLow", ScoreModel.sectionPercentile(e.getKey(), b[0]));
        x.put("percentileHigh", ScoreModel.sectionPercentile(e.getKey(), b[1]));
      }
      list.add(x);
    }
    out.put("sections", list);
    if (scored == 2) {
      out.put("total", sum);
      out.put("totalLow", low);
      out.put("totalHigh", high);
      out.put("percentileLow", ScoreModel.totalPercentile(low));
      out.put("percentileHigh", ScoreModel.totalPercentile(high));
    }
    out.put("eligible", eligible);
    out.put("estimated", true);
    return out;
  }

  /**
   * Admin: replaces the raw-to-scaled table of one section with an official one. Body: {section,
   * rows:[{raw,scaled}]}.
   */
  @PutMapping("/tests/{id}/score-table")
  Map<String, Object> setScoreTable(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    if (!((List<?>) user.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin can set score tables");
    String sec = Objects.toString(in.get("section"), "");
    if (!"MATH".equals(sec) && !"READING_WRITING".equals(sec))
      throw bad("section must be MATH or READING_WRITING");
    if (!(in.get("rows") instanceof List<?> rows) || rows.isEmpty()) throw bad("rows are required");
    db.update("delete from pt_score_tables where test_id=? and section=?", id, sec);
    for (Object o : rows) {
      if (!(o instanceof Map<?, ?> r)) throw bad("Invalid row");
      int raw = ((Number) r.get("raw")).intValue(), sc = ((Number) r.get("scaled")).intValue();
      if (raw < 0 || sc < 200 || sc > 800)
        throw bad("raw must be 0 or more and scaled between 200 and 800");
      db.update(
          "insert into pt_score_tables(test_id,section,raw,scaled) values(?,?,?,?)",
          id,
          sec,
          raw,
          sc);
    }
    return Map.of("saved", rows.size());
  }

  private List<Map<String, Object>> score(long attemptId, boolean withDetail) throws IOException {
    var att = db.queryForList("select * from pt_attempts where id=?", attemptId).get(0);
    var out = new ArrayList<Map<String, Object>>();
    var answers = new HashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select question_id,answer,marked from pt_answers where attempt_id=?", attemptId))
      answers.put(((Number) r.get("question_id")).longValue(), r);
    for (long moduleId : moduleIds(att)) {
      var ma = activeModuleAttempt(attemptId, moduleId);
      if (ma == null) continue;
      var mod = db.queryForList("select name,section from pt_modules where id=?", moduleId).get(0);
      int correct = 0, total = 0, answered = 0;
      var detail = new ArrayList<Map<String, Object>>();
      for (var q :
          db.queryForList(
              "select mq.ordinal,q.id,q.skill,q.difficulty,q.answer_type,q.correct_answer,q.accepted_answers,(q.explanation_image is not null) has_exp from pt_module_questions mq join test_questions q on q.id=mq.question_id where mq.module_id=? order by mq.ordinal",
              moduleId)) {
        total++;
        var r = answers.get(((Number) q.get("id")).longValue());
        String given = r == null ? "" : Objects.toString(r.get("answer"), "");
        boolean ok = false;
        if (!given.isBlank()) {
          answered++;
          List<String> acc =
              json.readValue(
                  q.get("accepted_answers").toString(),
                  json.getTypeFactory().constructCollectionType(List.class, String.class));
          ok = AnswerChecker.answersMatch(given, acc, "NUMERIC".equals(q.get("answer_type")));
          if (ok) correct++;
        }
        if (withDetail) {
          var d = new LinkedHashMap<String, Object>();
          d.put("ordinal", q.get("ordinal"));
          d.put("questionId", q.get("id"));
          d.put("skill", q.get("skill"));
          d.put("difficulty", q.get("difficulty"));
          d.put("yourAnswer", given);
          d.put("correct", ok);
          d.put("correctAnswer", q.get("correct_answer"));
          d.put("hasExplanation", Boolean.TRUE.equals(q.get("has_exp")));
          d.put("marked", r != null && Boolean.TRUE.equals(r.get("marked")));
          detail.add(d);
        }
      }
      var m = new LinkedHashMap<String, Object>();
      m.put("moduleId", moduleId);
      m.put("name", mod.get("name"));
      m.put("section", mod.get("section"));
      m.put("sectionName", sectionName(Objects.toString(mod.get("section"))));
      m.put("correct", correct);
      m.put("total", total);
      m.put("answered", answered);
      m.put("submitted", ma.get("submitted_at") != null);
      m.put(
          "seconds",
          ma.get("submitted_at") != null
              ? (ms(ma.get("submitted_at")) - ms(ma.get("started_at"))) / 1000
              : null);
      if (withDetail) m.put("questions", detail);
      out.add(m);
    }
    return out;
  }

  @Transactional(rollbackFor = IOException.class)
  @GetMapping("/attempts/{id}/results")
  Map<String, Object> results(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id)
      throws IOException {
    var user = auth.require(a);
    var att = settle(loadAttempt(id, user));
    var res = new LinkedHashMap<String, Object>();
    long testId = ((Number) att.get("test_id")).longValue();
    res.put("attemptId", id);
    res.put("testId", testId);
    res.put(
        "testName",
        db.queryForObject("select name from pt_tests where id=?", String.class, testId));
    res.put("mode", att.get("mode"));
    res.put("status", att.get("status"));
    res.put("startedAt", at(att.get("started_at")));
    res.put("finishedAt", at(att.get("finished_at")));
    res.put(
        "student",
        db.queryForObject(
            "select name from users where id=?",
            String.class,
            ((Number) att.get("user_id")).longValue()));
    var mods = score(id, true);
    res.put("modules", mods);
    res.put("scores", scoreReport(testId, mods));
    return res;
  }

  /**
   * Leaderboard of active students for one practice test: each student's best finished full-length
   * attempt (every module submitted), ranked by correct answers, then by the shorter total time.
   * Students see "First L."; staff see full names.
   */
  @GetMapping("/leaderboard")
  Map<String, Object> leaderboard(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "testId", required = false) Long testId)
      throws IOException {
    var user = auth.require(a);
    boolean student = auth.isStudent(user);
    long me = uid(user);
    ensureSample();
    var tests = db.queryForList("select id,name from pt_tests order by id");
    var out = new LinkedHashMap<String, Object>();
    out.put(
        "tests",
        tests.stream().map(t -> Map.of("id", t.get("id"), "name", t.get("name"))).toList());
    if (tests.isEmpty()) {
      out.put("rows", List.of());
      return out;
    }
    long tid =
        testId != null ? testId : ((Number) tests.get(tests.size() - 1).get("id")).longValue();
    out.put("testId", tid);
    int nMods = modulesOf(tid).size();
    var best = new LinkedHashMap<Long, Map<String, Object>>();
    for (var r :
        db.queryForList(
            "select a.id,a.user_id,u.name from pt_attempts a join users u on u.id=a.user_id where a.test_id=? and a.status='COMPLETED' and u.status='ACTIVE' and u.roles like '%STUDENT%' and u.roles not like '%TRIAL%'",
            tid)) {
      var mods = score(((Number) r.get("id")).longValue(), false);
      if (mods.size() < nMods
          || mods.stream().anyMatch(m -> !Boolean.TRUE.equals(m.get("submitted")))) continue;
      var rep = scoreReport(tid, mods);
      int total = rep.get("total") instanceof Integer ti ? ti : 0;
      int c = 0, t = 0;
      long secs = 0;
      for (var m : mods) {
        c += (Integer) m.get("correct");
        t += (Integer) m.get("total");
        secs += m.get("seconds") == null ? 0 : ((Number) m.get("seconds")).longValue();
      }
      long uid = ((Number) r.get("user_id")).longValue();
      var cur = best.get(uid);
      if (cur == null
          || total > (Integer) cur.get("score")
          || (total == (Integer) cur.get("score")
              && (c > (Integer) cur.get("correct")
                  || (c == (Integer) cur.get("correct") && secs < (Long) cur.get("seconds"))))) {
        var row = new LinkedHashMap<String, Object>();
        String nm = Objects.toString(r.get("name"), "Student");
        String[] parts = nm.trim().split("\\s+");
        row.put(
            "name",
            student && uid != me && parts.length > 1
                ? parts[0] + " " + parts[parts.length - 1].charAt(0) + "."
                : nm);
        row.put("correct", c);
        row.put("total", t);
        row.put("score", total);
        row.put("seconds", secs);
        row.put("me", uid == me);
        row.put("attemptId", r.get("id"));
        best.put(uid, row);
      }
    }
    var rows = new ArrayList<>(best.values());
    rows.sort(
        (x, y) -> {
          int d = Integer.compare((Integer) y.get("score"), (Integer) x.get("score"));
          if (d == 0) d = Integer.compare((Integer) y.get("correct"), (Integer) x.get("correct"));
          return d != 0 ? d : Long.compare((Long) x.get("seconds"), (Long) y.get("seconds"));
        });
    int rank = 0, shown = 0, prevC = -1;
    long prevS = -1;
    for (var row : rows) {
      shown++;
      if ((Integer) row.get("score") != prevC || (Long) row.get("seconds") != prevS) rank = shown;
      prevC = (Integer) row.get("score");
      prevS = (Long) row.get("seconds");
      row.put("rank", rank);
    }
    out.put("rows", rows);
    return out;
  }

  @GetMapping("/attempts")
  List<Map<String, Object>> all(@RequestHeader(value = "Authorization", required = false) String a)
      throws IOException {
    var user = auth.require(a);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers can view all attempts");
    var out = new ArrayList<Map<String, Object>>();
    String head =
        "select a.id,a.mode,a.status,a.started_at,a.finished_at,u.name student,t.name test from pt_attempts a join users u on u.id=a.user_id join pt_tests t on t.id=a.test_id ";
    for (var r :
        isAdmin(user)
            ? db.queryForList(head + "order by a.id desc limit 200")
            : db.queryForList(
                head
                    + "where a.user_id in (select student_id from teacher_students where teacher_id=?) order by a.id desc limit 200",
                uid(user))) {
      var m = new LinkedHashMap<String, Object>();
      long id = ((Number) r.get("id")).longValue();
      m.put("id", id);
      m.put("student", r.get("student"));
      m.put("test", r.get("test"));
      m.put("mode", r.get("mode"));
      m.put("status", r.get("status"));
      m.put("startedAt", at(r.get("started_at")));
      m.put("finishedAt", at(r.get("finished_at")));
      m.put("modules", score(id, false));
      out.add(m);
    }
    return out;
  }
}
