package dev.satacademy.demo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Question Bank: topics, practice sessions, attempts with retry, per-question state, reports, and
 * progress stats.
 */
@RestController
@RequestMapping("/api/qb")
public class QBankApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final ObjectMapper json;
  private final Qb2Store store;
  private final AccessApi access;

  public QBankApi(
      JdbcTemplate db, AuthService auth, ObjectMapper json, Qb2Store store, AccessApi access) {
    this.access = access;
    this.store = store;
    this.db = db;
    this.auth = auth;
    this.json = json;
  }

  /** Official Digital SAT structure: section -> domain -> skills. */
  private static final String[][][] TAXONOMY = {
    {{"READING_WRITING", "Reading & Writing"}},
    {
      {
        "Craft and Structure",
        "Words in Context",
        "Text Structure and Purpose",
        "Cross-Text Connections"
      },
      {"Information and Ideas", "Central Ideas and Details", "Command of Evidence", "Inferences"},
      {"Standard English Conventions", "Boundaries", "Form, Structure, and Sense"},
      {"Expression of Ideas", "Rhetorical Synthesis", "Transitions"}
    },
    {{"MATH", "Math"}},
    {
      {
        "Algebra",
        "Linear equations in one variable",
        "Linear equations in two variables",
        "Linear functions",
        "Systems of two linear equations in two variables",
        "Linear inequalities in one or two variables"
      },
      {
        "Advanced Math",
        "Equivalent expressions",
        "Nonlinear equations in one variable and systems of equations in two variables",
        "Nonlinear functions"
      },
      {
        "Problem-Solving and Data Analysis",
        "Ratios, rates, proportional relationships, and units",
        "Percentages",
        "One-variable data: Distributions and measures of center and spread",
        "Two-variable data: Models and scatterplots",
        "Probability and conditional probability",
        "Inference from sample statistics and margin of error",
        "Evaluating statistical claims: Observational studies and experiments"
      },
      {
        "Geometry and Trigonometry",
        "Area and volume",
        "Lines, angles, and triangles",
        "Right triangles and trigonometry",
        "Circles"
      }
    }
  };

  private static final Map<String, String> SKILL_SECTION = new HashMap<>();

  static {
    for (int i = 0; i < TAXONOMY.length; i += 2) {
      String sec = TAXONOMY[i][0][0];
      for (String[] d : TAXONOMY[i + 1])
        for (int k = 1; k < d.length; k++) SKILL_SECTION.put(d[k], sec);
    }
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  /**
   * A student may only work on questions of banks they were approved for (banks that only hold
   * practice test questions are reached through the test).
   */
  private void requireQuestionAccess(Map<String, Object> user, long questionId) {
    access.requireQuestion(user, questionId);
  }

  /** The bank a request is about: the one asked for, or the first bank. */
  private long bankOf(Long b) {
    if (b != null) {
      Integer n = db.queryForObject("select count(*) from qb_banks where id=?", Integer.class, b);
      if (n != null && n > 0) return b;
    }
    return db.queryForObject(
        "select id from qb_banks where coalesce(hidden,false)=false order by sort,id limit 1",
        Long.class);
  }

  /** One row per question of a bank with this user's state. */
  private List<Map<String, Object>> rows(long userId, long bank) {
    return db.query(
        "select q.id,q.ordinal,q.domain,q.skill,q.difficulty,q.answer_type,q.test_name,"
            + "(select count(*) from qb_attempts a where a.user_id=? and a.question_id=q.id) attempts,"
            + "(select count(*) from qb_attempts a where a.user_id=? and a.question_id=q.id and a.correct=true) rights,"
            + "(select a.correct from qb_attempts a where a.user_id=? and a.question_id=q.id and a.attempt_no=1 order by a.id limit 1) first_correct,"
            + "coalesce(s.saved,false) saved,coalesce(s.seconds,0) seconds,s.confidence confidence "
            + "from test_questions q left join qb_state s on s.user_id=? and s.question_id=q.id where q.bank_id=? order by q.ordinal",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          long id = rs.getLong("id");
          m.put("id", id);
          m.put("ordinal", rs.getInt("ordinal"));
          m.put("domain", rs.getString("domain"));
          m.put("skill", rs.getString("skill"));
          m.put("difficulty", rs.getString("difficulty"));
          m.put("answerType", rs.getString("answer_type"));
          m.put("section", rs.getString("test_name"));
          int attempts = rs.getInt("attempts");
          boolean solved = rs.getInt("rights") > 0;
          Object fc = rs.getObject("first_correct");
          m.put("attempts", attempts);
          m.put("solved", solved);
          m.put("firstTry", fc != null && (Boolean) fc);
          m.put("saved", rs.getBoolean("saved"));
          m.put("seconds", rs.getInt("seconds"));
          m.put("confidence", rs.getString("confidence"));
          m.put("status", solved ? "RIGHT" : attempts > 0 ? "WRONG" : "NEW");
          return m;
        },
        userId,
        userId,
        userId,
        userId,
        bank);
  }

  private boolean pass(Map<String, Object> r, Set<String> difficulty, Set<String> status) {
    if (!difficulty.isEmpty() && !difficulty.contains(Objects.toString(r.get("difficulty"), "")))
      return false;
    if (status.isEmpty()) return true;
    for (String s : status) {
      if ("SAVED".equals(s) && (Boolean) r.get("saved")) return true;
      if (s.equals(r.get("status"))) return true;
    }
    return false;
  }

  // ---------- question banks ----------
  /**
   * Every bank with its size and, for the signed-in person, how many of its questions they have
   * solved.
   */
  @GetMapping("/banks")
  List<Map<String, Object>> banks(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var user = auth.require(a);
    long me = uid(user);
    var out = new ArrayList<Map<String, Object>>();
    for (var b :
        db.queryForList(
            "select id,name,description from qb_banks where coalesce(hidden,false)=false order by sort,id")) {
      long id = ((Number) b.get("ID")).longValue();
      var m = new LinkedHashMap<String, Object>();
      Integer total =
          db.queryForObject(
              "select count(*) from test_questions where bank_id=?", Integer.class, id);
      Integer solved =
          db.queryForObject(
              "select count(distinct a.question_id) from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=? and a.correct=true",
              Integer.class,
              me,
              id);
      Integer attempted =
          db.queryForObject(
              "select count(distinct a.question_id) from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=?",
              Integer.class,
              me,
              id);
      m.put("access", access.status(user, "BANK", id));
      m.put("id", id);
      m.put("name", b.get("NAME"));
      m.put("description", Objects.toString(b.get("DESCRIPTION"), ""));
      m.put("total", total == null ? 0 : total);
      m.put("solved", solved == null ? 0 : solved);
      m.put("attempted", attempted == null ? 0 : attempted);
      out.add(m);
    }
    return out;
  }

  private Map<String, Object> adminBank(String a) {
    var u = auth.require(a);
    if (!((List<?>) u.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only an admin can manage question banks");
    return u;
  }

  private String cleanBankName(Object o, Long self) {
    String n = o == null ? "" : o.toString().trim();
    if (n.length() < 2) throw bad("Give the bank a name");
    if (n.length() > 120) throw bad("The name is too long");
    Integer dup =
        self == null
            ? db.queryForObject(
                "select count(*) from qb_banks where lower(name)=lower(?)", Integer.class, n)
            : db.queryForObject(
                "select count(*) from qb_banks where lower(name)=lower(?) and id<>?",
                Integer.class,
                n,
                self);
    if (dup != null && dup > 0) throw bad("A bank named “" + n + "” already exists");
    return n;
  }

  @PostMapping("/banks")
  Map<String, Object> createBank(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    adminBank(a);
    String name = cleanBankName(in.get("name"), null);
    String desc = Objects.toString(in.get("description"), "").trim();
    if (desc.length() > 400) throw bad("The description is too long");
    db.update(
        "insert into qb_banks(name,description,sort,hidden) values(?,?,(select coalesce(max(sort),0)+1 from qb_banks),?)",
        name,
        desc,
        Boolean.TRUE.equals(in.get("hidden")));
    return Map.of(
        "id", db.queryForObject("select id from qb_banks where name=?", Long.class, name));
  }

  @PutMapping("/banks/{id}")
  Map<String, Object> renameBank(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminBank(a);
    String name = cleanBankName(in.get("name"), id);
    String desc = Objects.toString(in.get("description"), "").trim();
    if (desc.length() > 400) throw bad("The description is too long");
    if (db.update("update qb_banks set name=?,description=? where id=?", name, desc, id) == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return Map.of("saved", true);
  }

  @DeleteMapping("/banks/{id}")
  Map<String, Object> deleteBank(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    adminBank(a);
    Integer n =
        db.queryForObject("select count(*) from test_questions where bank_id=?", Integer.class, id);
    if (n != null && n > 0) throw bad("This bank still has questions. Move or remove them first.");
    Integer banks = db.queryForObject("select count(*) from qb_banks", Integer.class);
    if (banks != null && banks <= 1) throw bad("At least one bank must remain");
    db.update("delete from qb_banks where id=?", id);
    return Map.of("deleted", true);
  }

  /**
   * Admin: move every question of one bank into another (students' answers and practice tests keep
   * working, they follow the question).
   */
  @org.springframework.transaction.annotation.Transactional
  /**
   * Admin: a hidden bank holds the questions of practice tests and is not shown in the Question
   * Bank.
   */
  @PutMapping("/banks/{id}/hidden")
  Map<String, Object> setHidden(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminBank(a);
    if (db.update(
            "update qb_banks set hidden=? where id=?", Boolean.TRUE.equals(in.get("hidden")), id)
        == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return Map.of("saved", true);
  }

  @PostMapping("/banks/{id}/move")
  Map<String, Object> moveQuestions(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    adminBank(a);
    long to = ((Number) in.get("to")).longValue();
    if (to == id) throw bad("Choose a different bank");
    for (long b : new long[] {id, to})
      if (db.queryForObject("select count(*) from qb_banks where id=?", Integer.class, b) == 0)
        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Bank not found");
    int n = db.update("update test_questions set bank_id=? where bank_id=?", to, id);
    return Map.of("moved", n);
  }

  @GetMapping("/taxonomy")
  Map<String, Object> taxonomy(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "difficulty", required = false) List<String> difficulty,
      @RequestParam(value = "bank", required = false) Long bank) {
    var user = auth.require(a);
    var all = rows(uid(user), bankOf(bank));
    Set<String> diff = difficulty == null ? Set.of() : new HashSet<>(difficulty);
    var sections = new ArrayList<Map<String, Object>>();
    // the official structure, plus any domain or skill a bank brings that the official list does
    // not have
    var dyn = new ArrayList<Object[]>();
    for (int i = 0; i < TAXONOMY.length; i += 2) {
      var doms = new ArrayList<List<String>>();
      for (String[] d : TAXONOMY[i + 1]) doms.add(new ArrayList<>(Arrays.asList(d)));
      dyn.add(new Object[] {TAXONOMY[i][0][0], TAXONOMY[i][0][1], doms});
    }
    for (var r : all) {
      String sk = Objects.toString(r.get("skill"), "").trim(),
          dm = Objects.toString(r.get("domain"), "").trim();
      if (sk.isEmpty() || SKILL_SECTION.containsKey(sk)) continue;
      String sec =
          Objects.toString(r.get("section"), "Math").toLowerCase().startsWith("read")
              ? "READING_WRITING"
              : "MATH";
      for (var o : dyn)
        if (o[0].equals(sec)) {
          @SuppressWarnings("unchecked")
          var doms = (List<List<String>>) o[2];
          List<String> dl = null;
          for (var d : doms) if (d.get(0).equalsIgnoreCase(dm)) dl = d;
          if (dl == null) {
            dl = new ArrayList<>(List.of(dm.isEmpty() ? "Other" : dm));
            doms.add(dl);
          }
          if (!dl.subList(1, dl.size()).contains(sk)) dl.add(sk);
        }
    }
    boolean custom = false;
    for (var r : all) {
      String sk = Objects.toString(r.get("skill"), "").trim();
      if (!sk.isEmpty() && !SKILL_SECTION.containsKey(sk)) {
        custom = true;
        break;
      }
    }
    for (var o : dyn) {
      String key = (String) o[0], name = (String) o[1];
      int secTotal = 0, secSolved = 0, secAttempted = 0, secFirst = 0;
      var domains = new ArrayList<Map<String, Object>>();
      @SuppressWarnings("unchecked")
      var domList = (List<List<String>>) o[2];
      for (var d : domList) {
        int dTotal = 0, dSolved = 0, dAtt = 0, dFirst = 0;
        var skills = new ArrayList<Map<String, Object>>();
        for (int k = 1; k < d.size(); k++) {
          final String skill = d.get(k);
          int total = 0, solved = 0, att = 0, first = 0;
          for (var r : all) {
            if (!skill.equals(r.get("skill")) || !pass(r, diff, Set.of())) continue;
            total++;
            if ((Boolean) r.get("solved")) solved++;
            if ((Integer) r.get("attempts") > 0) {
              att++;
              if ((Boolean) r.get("firstTry")) first++;
            }
          }
          if (total == 0 && custom)
            continue; // a bank with its own topics only lists the topics it has
          skills.add(
              Map.of(
                  "name",
                  skill,
                  "total",
                  total,
                  "solved",
                  solved,
                  "attempted",
                  att,
                  "firstTryCorrect",
                  first));
          dTotal += total;
          dSolved += solved;
          dAtt += att;
          dFirst += first;
        }
        if (skills.isEmpty() && custom) continue;
        domains.add(
            Map.of(
                "name",
                d.get(0),
                "total",
                dTotal,
                "solved",
                dSolved,
                "attempted",
                dAtt,
                "firstTryCorrect",
                dFirst,
                "skills",
                skills));
        secTotal += dTotal;
        secSolved += dSolved;
        secAttempted += dAtt;
        secFirst += dFirst;
      }
      sections.add(
          Map.of(
              "key",
              key,
              "name",
              name,
              "total",
              secTotal,
              "solved",
              secSolved,
              "attempted",
              secAttempted,
              "firstTryCorrect",
              secFirst,
              "domains",
              domains));
    }
    long saved = all.stream().filter(r -> (Boolean) r.get("saved")).count(),
        wrong = all.stream().filter(r -> "WRONG".equals(r.get("status"))).count();
    return Map.of("sections", sections, "saved", saved, "wrong", wrong);
  }

  @GetMapping("/questions")
  List<Map<String, Object>> questions(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "skill", required = false) List<String> skills,
      @RequestParam(value = "difficulty", required = false) List<String> difficulty,
      @RequestParam(value = "status", required = false) List<String> status,
      @RequestParam(value = "random", defaultValue = "false") boolean random,
      @RequestParam(value = "bank", required = false) Long bank,
      @RequestParam(value = "id", required = false) List<Long> ids) {
    var user = auth.require(a);
    if (ids != null && !ids.isEmpty()) for (long qi : ids) requireQuestionAccess(user, qi);
    else access.require(user, "BANK", bankOf(bank));
    Set<Long> idset = ids == null ? Set.of() : new HashSet<>(ids);
    Set<String> sk = skills == null ? Set.of() : new HashSet<>(skills),
        diff = difficulty == null ? Set.of() : new HashSet<>(difficulty),
        st = status == null ? Set.of() : new HashSet<>(status);
    var out = new ArrayList<Map<String, Object>>();
    for (var r : rows(uid(user), bankOf(bank)))
      if ((idset.isEmpty() || idset.contains(((Number) r.get("id")).longValue()))
          && (sk.isEmpty() || sk.contains(r.get("skill")))
          && pass(r, diff, st)) out.add(r);
    if (random) Collections.shuffle(out);
    return out;
  }

  private Map<String, Object> detail(long userId, long questionId) {
    var qs =
        db.queryForList(
            "select id,ordinal,domain,skill,difficulty,answer_type,correct_answer from test_questions where id=?",
            questionId);
    if (qs.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var q = qs.get(0);
    var m = new LinkedHashMap<String, Object>();
    m.put("id", questionId);
    m.put("ordinal", q.get("ordinal"));
    m.put("domain", q.get("domain"));
    m.put("skill", q.get("skill"));
    m.put("section", SKILL_SECTION.getOrDefault(Objects.toString(q.get("skill")), "MATH"));
    m.put("difficulty", q.get("difficulty"));
    m.put("answerType", q.get("answer_type"));
    m.put("problemImageUrl", "/api/tests/questions/" + questionId + "/asset/problem");
    var content = store.content(questionId);
    if (content != null) m.put("content", content);
    m.put(
        "options",
        db.query(
            "select choice,option_text,render_mode from test_question_options where question_id=? order by choice",
            (rs, n) ->
                Map.of(
                    "choice",
                    rs.getString("choice"),
                    "text",
                    Objects.toString(rs.getString("option_text"), ""),
                    "renderMode",
                    rs.getString("render_mode"),
                    "imageUrl",
                    "/api/tests/questions/"
                        + questionId
                        + "/asset/option/"
                        + rs.getString("choice")),
            questionId));
    var att =
        db.queryForList(
            "select attempt_no,answer,correct from qb_attempts where user_id=? and question_id=? order by attempt_no",
            userId,
            questionId);
    boolean solved = att.stream().anyMatch(x -> (Boolean) x.get("correct"));
    var st =
        db.queryForList(
            "select seconds,saved,confidence from qb_state where user_id=? and question_id=?",
            userId,
            questionId);
    var state = new LinkedHashMap<String, Object>();
    state.put("attempts", att.size());
    state.put("solved", solved);
    state.put("lastAnswer", att.isEmpty() ? null : att.get(att.size() - 1).get("answer"));
    state.put("lastCorrect", att.isEmpty() ? null : att.get(att.size() - 1).get("correct"));
    state.put(
        "wrongAnswers",
        att.stream().filter(x -> !(Boolean) x.get("correct")).map(x -> x.get("answer")).toList());
    state.put("seconds", st.isEmpty() ? 0 : st.get(0).get("seconds"));
    state.put("saved", !st.isEmpty() && Boolean.TRUE.equals(st.get(0).get("saved")));
    state.put("confidence", st.isEmpty() ? null : st.get(0).get("confidence"));
    state.put("correctAnswer", solved ? q.get("correct_answer") : null);
    state.put("explanationAnswer", att.isEmpty() ? null : q.get("correct_answer"));
    state.put("explanationUnlocked", !att.isEmpty());
    m.put("state", state);
    return m;
  }

  @GetMapping("/questions/{id}")
  Map<String, Object> question(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = auth.require(a);
    requireQuestionAccess(u, id);
    return detail(uid(u), id);
  }

  @org.springframework.transaction.annotation.Transactional(rollbackFor = IOException.class)
  @PostMapping("/questions/{id}/check")
  Map<String, Object> check(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var cu = auth.require(a);
    requireQuestionAccess(cu, id);
    long userId = uid(cu);
    lockStudentProgress(userId);
    String answer = Objects.toString(in.get("answer"), "").trim();
    if (answer.isBlank() || answer.length() > 500) throw bad("Enter a valid answer");
    var rows =
        db.queryForList(
            "select answer_type,correct_answer,accepted_answers from test_questions where id=?",
            id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var q = rows.get(0);
    List<String> accepted =
        json.readValue(
            q.get("accepted_answers").toString(),
            json.getTypeFactory().constructCollectionType(List.class, String.class));
    if ("NUMERIC".equals(q.get("answer_type"))) AnswerChecker.requireShortAnswer(answer);
    boolean correct =
        AnswerChecker.answersMatch(answer, accepted, "NUMERIC".equals(q.get("answer_type")));
    Integer n =
        db.queryForObject(
            "select count(*) from qb_attempts where user_id=? and question_id=?",
            Integer.class,
            userId,
            id);
    int attemptNo = (n == null ? 0 : n) + 1;
    String conf = in.get("confidence") == null ? null : in.get("confidence").toString();
    if (conf != null && !Set.of("SURE", "UNSURE").contains(conf)) conf = null;
    db.update(
        "insert into qb_attempts(user_id,question_id,attempt_no,answer,correct,confidence) values(?,?,?,?,?,?)",
        userId,
        id,
        attemptNo,
        answer,
        correct,
        conf);
    saveState(userId, id, in.get("seconds"), null, conf);
    // keep the legacy per-question response so the explanation asset gate keeps working
    JdbcUpsert.write(
        db,
        "test_responses(question_id,user_id,answer,correct,checked_at)",
        "question_id,user_id",
        "?,?,?,?,current_timestamp",
        id,
        userId,
        answer,
        correct);
    var r = new LinkedHashMap<String, Object>();
    r.put("correct", correct);
    r.put("attempt", attemptNo);
    r.put("correctAnswer", correct ? q.get("correct_answer") : null);
    r.put("explanationUnlocked", true);
    org.slf4j.LoggerFactory.getLogger(QBankApi.class)
        .atInfo()
        .addKeyValue("event", "practice_question_answered")
        .addKeyValue("first_attempt", attemptNo == 1)
        .addKeyValue("correct", correct)
        .log("Practice answer recorded");
    return r;
  }

  private void lockStudentProgress(long userId) {
    db.queryForObject("select id from users where id=? for update", Long.class, userId);
  }

  private void saveState(long userId, long id, Object seconds, Boolean saved, String confidence) {
    Integer exists =
        db.queryForObject(
            "select count(*) from qb_state where user_id=? and question_id=?",
            Integer.class,
            userId,
            id);
    int sec = seconds instanceof Number x ? Math.max(0, x.intValue()) : -1;
    if (exists == null || exists == 0)
      db.update(
          "insert into qb_state(user_id,question_id,seconds,saved,confidence) values(?,?,?,?,?)",
          userId,
          id,
          Math.max(sec, 0),
          saved != null && saved,
          confidence);
    else {
      if (sec >= 0)
        db.update(
            "update qb_state set seconds=?,updated_at=current_timestamp where user_id=? and question_id=?",
            sec,
            userId,
            id);
      if (saved != null)
        db.update(
            "update qb_state set saved=?,updated_at=current_timestamp where user_id=? and question_id=?",
            saved,
            userId,
            id);
      if (confidence != null)
        db.update(
            "update qb_state set confidence=?,updated_at=current_timestamp where user_id=? and question_id=?",
            confidence,
            userId,
            id);
    }
  }

  @org.springframework.transaction.annotation.Transactional
  @PutMapping("/questions/{id}/state")
  Map<String, Object> state(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    requireQuestionAccess(user, id);
    long userId = uid(user);
    lockStudentProgress(userId);
    String conf = in.get("confidence") == null ? null : in.get("confidence").toString();
    if (conf != null && !Set.of("SURE", "UNSURE").contains(conf)) conf = null;
    saveState(userId, id, in.get("seconds"), in.get("saved") instanceof Boolean b ? b : null, conf);
    return Map.of("saved", true);
  }

  /**
   * The student says why their latest wrong answer was wrong (concept / slip / misread / time).
   * Feeds the teacher's "why they miss" view.
   */
  @PostMapping("/questions/{id}/mistake")
  Map<String, Object> mistake(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    requireQuestionAccess(user, id);
    String r = Objects.toString(in.get("reason"), "").toUpperCase();
    if (!Set.of("CONCEPT", "SLIP", "MISREAD", "TIME").contains(r)) throw bad("Unknown reason");
    db.update(
        "update qb_attempts set mistake=? where id=(select id from qb_attempts where user_id=? and question_id=? and correct=false order by id desc limit 1)",
        r,
        uid(user),
        id);
    return Map.of("saved", true);
  }

  @PostMapping("/questions/{id}/report")
  Map<String, Object> report(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    requireQuestionAccess(user, id);
    long userId = uid(user);
    String cat = Objects.toString(in.getOrDefault("category", "OTHER"));
    String note = Objects.toString(in.get("note"), "").trim();
    if (!Set.of("WRONG_KEY", "TYPO", "IMAGE", "OTHER").contains(cat)) cat = "OTHER";
    if (note.length() > 1000) note = note.substring(0, 1000);
    db.update(
        "insert into qb_reports(question_id,user_id,category,note) values(?,?,?,?)",
        id,
        userId,
        cat,
        note);
    return Map.of("saved", true);
  }

  // ---------- answer key editing (admin only; works without any report, and fixes practice tests
  // too because they use the same questions) ----------
  private Map<String, Object> adminOnly(String a) {
    var u = auth.require(a);
    if (!((List<?>) u.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only an admin can change an answer key");
    return u;
  }

  /**
   * The student's error notebook for one bank: every question they got wrong at least once, plus
   * the ones they marked, with the reason they gave.
   */
  @GetMapping("/notebook")
  List<Map<String, Object>> notebook(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "bank", required = false) Long bank) {
    var user = auth.require(a);
    long u = uid(user), bk = bankOf(bank);
    var out = new ArrayList<Map<String, Object>>();
    for (var r : rows(u, bk)) {
      long qid = ((Number) r.get("id")).longValue();
      var w =
          db.queryForList(
                  "select count(*) n,max(created_at) last from qb_attempts where user_id=? and question_id=? and correct=false",
                  u,
                  qid)
              .get(0);
      int wrong = ((Number) w.get("n")).intValue();
      boolean saved = Boolean.TRUE.equals(r.get("saved"));
      if (wrong == 0 && !saved) continue;
      var why =
          db.queryForList(
              "select mistake from qb_attempts where user_id=? and question_id=? and correct=false and mistake is not null order by id desc limit 1",
              u,
              qid);
      var m = new LinkedHashMap<String, Object>();
      m.put("id", qid);
      m.put("ordinal", r.get("ordinal"));
      m.put("domain", r.get("domain"));
      m.put("skill", r.get("skill"));
      m.put("difficulty", r.get("difficulty"));
      m.put("solved", r.get("solved"));
      m.put("saved", saved);
      m.put("wrongCount", wrong);
      m.put("attempts", r.get("attempts"));
      m.put("mistake", why.isEmpty() ? null : why.get(0).get("mistake"));
      m.put(
          "lastWrongAt",
          w.get("last") == null ? 0 : ((java.sql.Timestamp) w.get("last")).getTime());
      out.add(m);
    }
    out.sort((x, y) -> Long.compare((Long) y.get("lastWrongAt"), (Long) x.get("lastWrongAt")));
    return out;
  }

  @GetMapping("/questions/{id}/key")
  Map<String, Object> getKey(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id)
      throws IOException {
    adminOnly(a);
    var rows =
        db.queryForList(
            "select answer_type,correct_answer,accepted_answers from test_questions where id=?",
            id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var q = rows.get(0);
    var out = new LinkedHashMap<String, Object>();
    out.put("answerType", q.get("answer_type"));
    out.put("correctAnswer", q.get("correct_answer"));
    out.put(
        "acceptedAnswers",
        json.readValue(
            q.get("accepted_answers").toString(),
            json.getTypeFactory().constructCollectionType(List.class, String.class)));
    var h = new ArrayList<Map<String, Object>>();
    for (var e :
        db.queryForList(
            "select e.created_at,e.old_correct,e.new_correct,e.reason,u.name from question_edits e join users u on u.id=e.edited_by where e.question_id=? order by e.id desc limit 5",
            id)) {
      var m = new LinkedHashMap<String, Object>();
      m.put("at", ((java.sql.Timestamp) e.get("created_at")).getTime());
      m.put("by", e.get("name"));
      m.put("from", e.get("old_correct"));
      m.put("to", e.get("new_correct"));
      m.put("reason", e.get("reason") == null ? "" : e.get("reason"));
      h.add(m);
    }
    out.put("history", h);
    return out;
  }

  /**
   * Everything needed to edit a question in a form (admin only). Saving goes through the bank
   * import, keyed by the question's own id, so students' answers are kept.
   */
  @GetMapping("/questions/{id}/edit")
  Map<String, Object> editForm(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    adminOnly(a);
    var rows =
        db.queryForList(
            "select external_id,bank_id,test_name,domain,skill,difficulty,answer_type,correct_answer,accepted_answers from test_questions where id=?",
            id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var q = rows.get(0);
    var c = store.content(id);
    if (c == null) throw bad("This question has no editable content");
    var m = new LinkedHashMap<String, Object>();
    m.put("externalId", q.get("external_id"));
    m.put("bankId", q.get("bank_id"));
    m.put("test", q.get("test_name"));
    m.put("domain", q.get("domain"));
    m.put("skill", q.get("skill"));
    m.put("difficulty", q.get("difficulty"));
    m.put("correct", q.get("correct_answer"));
    m.put("answerType", q.get("answer_type"));
    m.put("accepted", q.get("accepted_answers"));
    m.put("content", c);
    m.put("rationale", store.rationale(id));
    return m;
  }

  @org.springframework.transaction.annotation.Transactional
  @DeleteMapping("/questions/{id}")
  Map<String, Object> deleteQuestion(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    adminOnly(a);
    var rows = db.queryForList("select external_id from test_questions where id=?", id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    Integer inTests =
        db.queryForObject(
            "select count(*) from pt_module_questions where question_id=?", Integer.class, id);
    if (inTests != null && inTests > 0)
      throw bad(
          "This question is part of a practice test, so it cannot be deleted. Edit it instead, or remove it from the test first.");
    for (String t :
        new String[] {
          "test_question_options",
          "test_responses",
          "qb_attempts",
          "qb_state",
          "qb_reports",
          "question_edits",
          "pt_answers"
        }) db.update("delete from " + t + " where question_id=?", id);
    db.update("delete from qb2_questions where external_id=?", rows.get(0).get("external_id"));
    db.update("delete from test_questions where id=?", id);
    store.refreshAfterCommit();
    return Map.of("deleted", true);
  }

  @org.springframework.transaction.annotation.Transactional
  @PutMapping("/questions/{id}/key")
  Map<String, Object> setKey(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in)
      throws IOException {
    var u = adminOnly(a);
    var rows =
        db.queryForList(
            "select answer_type,correct_answer,accepted_answers from test_questions where id=? for update",
            id);
    if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    if (db.queryForObject(
            "select count(*) from pt_module_questions where question_id=?", Integer.class, id)
        > 0)
      throw bad(
          "This question belongs to a practice test. Publish a new version to change its key");
    var q = rows.get(0);
    boolean numeric = "NUMERIC".equals(q.get("answer_type"));
    String correct = Objects.toString(in.get("correctAnswer"), "").trim();
    var acc = new LinkedHashSet<String>();
    acc.add(correct);
    if (in.get("acceptedAnswers") instanceof List<?> l)
      for (Object o : l) {
        String v = Objects.toString(o, "").trim();
        if (!v.isEmpty()) acc.add(v);
      }
    if (correct.isEmpty()) throw bad("Enter the correct answer");
    if (numeric) {
      for (String x : acc)
        if (AnswerChecker.answerTooLong(x))
          throw bad("“" + x + "” is too long: answers have at most 5 characters (6 if negative)");
    }
    if (!numeric) {
      if (!correct.matches("[A-D]")) throw bad("The correct choice must be A, B, C or D");
      acc.removeIf(x -> !x.equals(correct));
    } else
      for (String v : acc) {
        if (v.length() > 20 || !AnswerChecker.answersMatch(v, List.of(v), true))
          throw bad("“" + v + "” is not a valid number or fraction");
      }
    String reason = Objects.toString(in.get("reason"), "").trim();
    if (reason.length() > 500) throw bad("The note is too long");
    String newAcc = json.writeValueAsString(new ArrayList<>(acc));
    db.update(
        "insert into question_edits(question_id,edited_by,old_correct,old_accepted,new_correct,new_accepted,reason) values(?,?,?,?,?,?,?)",
        id,
        uid(u),
        q.get("correct_answer"),
        q.get("accepted_answers"),
        correct,
        newAcc,
        reason);
    db.update(
        "update test_questions set correct_answer=?,accepted_answers=? where id=?",
        correct,
        newAcc,
        id);
    // re-grade what students already answered; practice-test scores are computed from the key every
    // time, so they follow automatically
    var list = new ArrayList<>(acc);
    int changed = 0;
    for (var r :
        db.queryForList("select id,answer,correct from qb_attempts where question_id=?", id)) {
      boolean ok = AnswerChecker.answersMatch(Objects.toString(r.get("answer"), ""), list, numeric);
      if (ok != Boolean.TRUE.equals(r.get("correct"))) {
        db.update("update qb_attempts set correct=? where id=?", ok, r.get("id"));
        changed++;
      }
    }
    for (var r :
        db.queryForList("select user_id,answer from test_responses where question_id=?", id)) {
      boolean ok = AnswerChecker.answersMatch(Objects.toString(r.get("answer"), ""), list, numeric);
      db.update(
          "update test_responses set correct=? where question_id=? and user_id=?",
          ok,
          id,
          r.get("user_id"));
    }
    return Map.of("saved", true, "regraded", changed, "correctAnswer", correct);
  }

  @GetMapping("/reports")
  List<Map<String, Object>> reports(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "status", defaultValue = "OPEN") String status) {
    var user = auth.require(a);
    if (auth.isStudent(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only teachers can view reports");
    return db.query(
        "select r.id,r.question_id,r.category,r.note,r.status,r.created_at,u.name reporter,q.ordinal,q.skill from qb_reports r join users u on u.id=r.user_id join test_questions q on q.id=r.question_id where r.status=? order by r.created_at desc",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          m.put("id", rs.getLong("id"));
          m.put("questionId", rs.getLong("question_id"));
          m.put("ordinal", rs.getInt("ordinal"));
          m.put("skill", rs.getString("skill"));
          m.put("category", rs.getString("category"));
          m.put("note", Objects.toString(rs.getString("note"), ""));
          m.put("status", rs.getString("status"));
          m.put("reporter", rs.getString("reporter"));
          m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
          return m;
        },
        status);
  }

  @PutMapping("/reports/{id}")
  Map<String, Object> resolveReport(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.require(a);
    if (auth.isStudent(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only teachers can resolve reports");
    String st = Objects.toString(in.getOrDefault("status", "RESOLVED"));
    if (!Set.of("OPEN", "RESOLVED", "DISMISSED").contains(st)) throw bad("Unknown status");
    db.update("update qb_reports set status=? where id=?", st, id);
    return Map.of("saved", true);
  }

  /** The signed-in student's own summary for Home and the topic page. */
  @GetMapping("/me/summary")
  Map<String, Object> summary(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "bank", required = false) Long bank) {
    return stats(uid(auth.require(a)), bankOf(bank));
  }

  private Map<String, Object> stats(long userId, long bank) {
    var all = rows(userId, bank);
    int attempted = 0, first = 0, solved = 0, secs = 0;
    var bySkill = new TreeMap<String, int[]>();
    for (var r : all) {
      int att = (Integer) r.get("attempts");
      secs += (Integer) r.get("seconds");
      var arr = bySkill.computeIfAbsent(Objects.toString(r.get("skill")), k -> new int[5]);
      arr[0]++;
      if (att > 0) {
        attempted++;
        arr[1]++;
        if ((Boolean) r.get("firstTry")) {
          first++;
          arr[2]++;
        }
      }
      if ((Boolean) r.get("solved")) {
        solved++;
        arr[3]++;
      }
      arr[4] += (Integer) r.get("seconds");
    }
    var skills = new ArrayList<Map<String, Object>>();
    for (var e : bySkill.entrySet()) {
      var v = e.getValue();
      skills.add(
          Map.of(
              "skill",
              e.getKey(),
              "total",
              v[0],
              "attempted",
              v[1],
              "firstTryCorrect",
              v[2],
              "solved",
              v[3],
              "seconds",
              v[4]));
    }
    var weakest =
        skills.stream()
            .filter(s -> (Integer) s.get("attempted") >= 5)
            .sorted(
                Comparator.comparingDouble(
                    s ->
                        (double) (Integer) s.get("firstTryCorrect") / (Integer) s.get("attempted")))
            .limit(3)
            .toList();
    var last = db.queryForList("select max(created_at) m from qb_attempts where user_id=?", userId);
    var res = new LinkedHashMap<String, Object>();
    res.put("total", all.size());
    res.put("attempted", attempted);
    res.put("firstTryCorrect", first);
    res.put("solved", solved);
    res.put("seconds", secs);
    res.put("saved", all.stream().filter(r -> (Boolean) r.get("saved")).count());
    res.put("wrong", all.stream().filter(r -> "WRONG".equals(r.get("status"))).count());
    res.put("skills", skills);
    res.put("weakest", weakest);
    res.put(
        "lastActivity",
        last.isEmpty() || last.get(0).get("m") == null
            ? null
            : ((java.sql.Timestamp) last.get(0).get("m")).toInstant().toString());
    return res;
  }

  // ---- teacher / admin views
  /**
   * Staff only: clear the answers, saved marks and timings of the chosen students for ONE bank.
   * Other banks and practice tests are untouched.
   */
  @org.springframework.transaction.annotation.Transactional
  @PostMapping("/banks/{id}/reset")
  Map<String, Object> resetBank(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var user = auth.requireStaff(a);
    if (db.queryForObject("select count(*) from qb_banks where id=?", Integer.class, id) == 0)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    var ids = new ArrayList<Long>();
    if (in.get("studentIds") instanceof List<?> l)
      for (Object o : l) if (o instanceof Number n) ids.add(n.longValue());
    if (ids.isEmpty()) throw bad("Choose at least one student");
    var ok = new LinkedHashSet<Long>();
    for (long sid : ids) {
      boolean student =
          db.queryForObject(
                  "select count(*) from users where id=? and roles='STUDENT'", Integer.class, sid)
              > 0;
      boolean permitted =
          StaffScope.admin(user)
              || db.queryForObject(
                      "select count(*) from teacher_students where teacher_id=? and student_id=?",
                      Integer.class,
                      uid(user),
                      sid)
                  > 0;
      if (!student || !permitted)
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Student is outside your roster");
      ok.add(sid);
    }
    int answers = 0;
    for (long sid : ok) {
      answers +=
          db.update(
              "delete from qb_attempts where user_id=? and question_id in (select id from test_questions where bank_id=?)",
              sid,
              id);
      db.update(
          "delete from qb_state where user_id=? and question_id in (select id from test_questions where bank_id=?)",
          sid,
          id);
    }
    return Map.of("students", ok.size(), "answersRemoved", answers);
  }

  @GetMapping("/students")
  List<Map<String, Object>> students(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestParam(value = "bank", required = false) Long bank) {
    final long bk = bankOf(bank);
    var user = auth.requireStaff(a);
    boolean admin = StaffScope.admin(user);
    return db.query(
        "select u.id,u.name,u.email,coalesce(s.status,u.status) student_status from users u left join students s on s.user_id=u.id where u.roles='STUDENT'"
            + (admin
                ? ""
                : " and exists(select 1 from teacher_students t where t.student_id=u.id and t.teacher_id=?)")
            + " order by u.name",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          long id = rs.getLong("id");
          m.put("userId", id);
          m.put("name", rs.getString("name"));
          m.put("email", rs.getString("email"));
          m.put("studentStatus", rs.getString("student_status"));
          var s = stats(id, bk);
          m.put("attempted", s.get("attempted"));
          m.put("firstTryCorrect", s.get("firstTryCorrect"));
          m.put("solved", s.get("solved"));
          m.put("seconds", s.get("seconds"));
          m.put("lastActivity", s.get("lastActivity"));
          return m;
        },
        admin ? new Object[0] : new Object[] {uid(user)});
  }

  @GetMapping("/students/{userId}/stats")
  Map<String, Object> studentStats(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long userId,
      @RequestParam(value = "bank", required = false) Long bank) {
    var user = auth.requireStaff(a);
    if (!StaffScope.admin(user)
        && Integer.valueOf(0)
            .equals(
                db.queryForObject(
                    "select count(*) from teacher_students where teacher_id=? and student_id=?",
                    Integer.class,
                    uid(user),
                    userId))) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Student is outside your roster");
    }
    final long bk = bankOf(bank);
    var res = new LinkedHashMap<>(stats(userId, bk));
    res.put(
        "recentWrong",
        db.query(
            "select a.created_at,a.attempt_no,a.answer,q.id qid,q.ordinal,q.skill,q.difficulty from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=? and a.correct=false order by a.created_at desc limit 10",
            (rs, n) ->
                Map.of(
                    "questionId",
                    rs.getLong("qid"),
                    "ordinal",
                    rs.getInt("ordinal"),
                    "skill",
                    rs.getString("skill"),
                    "difficulty",
                    Objects.toString(rs.getString("difficulty"), ""),
                    "attempt",
                    rs.getInt("attempt_no"),
                    "answer",
                    rs.getString("answer"),
                    "at",
                    rs.getTimestamp("created_at").toInstant().toString()),
            userId,
            bk));
    var conf = new LinkedHashMap<String, Integer>();
    for (String k : List.of("sureRight", "sureWrong", "unsureRight", "unsureWrong")) conf.put(k, 0);
    for (var r :
        db.queryForList(
            "select confidence,correct,count(*) c from qb_attempts where user_id=? and confidence is not null and attempt_no=1 group by confidence,correct",
            userId)) {
      String k =
          ("SURE".equals(r.get("confidence")) ? "sure" : "unsure")
              + ((Boolean) r.get("correct") ? "Right" : "Wrong");
      conf.put(k, ((Number) r.get("c")).intValue());
    }
    res.put("confidence", conf);
    var why = new LinkedHashMap<String, Integer>();
    for (String k : List.of("CONCEPT", "SLIP", "MISREAD", "TIME")) why.put(k, 0);
    for (var r :
        db.queryForList(
            "select a.mistake,count(*) c from qb_attempts a join test_questions q on q.id=a.question_id where a.user_id=? and q.bank_id=? and a.mistake is not null group by a.mistake",
            userId,
            bk)) why.put(r.get("mistake").toString(), ((Number) r.get("c")).intValue());
    res.put("mistakes", why);
    Double avgAttempts =
        db.queryForObject(
            "select avg(cast(n as double precision)) from (select count(*) n from qb_attempts where user_id=? group by question_id)",
            Double.class,
            userId);
    res.put("avgAttemptsPerQuestion", avgAttempts);
    return res;
  }
}
