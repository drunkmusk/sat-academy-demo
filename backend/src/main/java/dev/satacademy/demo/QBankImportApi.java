package dev.satacademy.demo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Imports a "bank package" into a question bank. The package is the JSON that backend/scripts/qb2
 * produces from a PDF, or that anyone can write by hand (see docs/QUESTION_BANK_FORMAT.md):
 * questions made of text, LaTeX math and small SVG drawings. A dry run checks everything and
 * reports what would happen; the real import is all or nothing, and re-importing the same ids
 * updates those questions without touching students' answers.
 */
@RestController
@RequestMapping("/api/qb")
public class QBankImportApi {
  private static final int MAX_QUESTIONS = 5000, MAX_QUESTION_BYTES = 400_000, MAX_ERRORS = 60;
  private static final Pattern ID = Pattern.compile("[A-Za-z0-9._-]{1,60}");
  private static final org.slf4j.Logger log =
      org.slf4j.LoggerFactory.getLogger(QBankImportApi.class);
  private final JdbcTemplate db;
  private final AuthService auth;
  private final ObjectMapper json;
  private final Qb2Store store;

  public QBankImportApi(JdbcTemplate db, AuthService auth, ObjectMapper json, Qb2Store store) {
    this.db = db;
    this.auth = auth;
    this.json = json;
    this.store = store;
  }

  private static final class Problems {
    final List<Map<String, Object>> list = new ArrayList<>();
    int total = 0;

    void add(int n, String id, String msg) {
      total++;
      if (list.size() < MAX_ERRORS)
        list.add(Map.of("n", n, "externalId", id == null ? "" : id, "message", msg));
    }
  }

  /** Checks the runs of one paragraph, row or display equation. */
  private void runs(JsonNode rs, String where, int n, String id, Problems p) {
    if (rs == null || !rs.isArray()) {
      p.add(n, id, where + ": expected a list of text and math pieces");
      return;
    }
    for (JsonNode r : rs) {
      boolean t = r.has("t"), m = r.has("m"), d = r.has("draw");
      if ((t ? 1 : 0) + (m ? 1 : 0) + (d ? 1 : 0) != 1) {
        p.add(n, id, where + ": each piece needs exactly one of t (text), m (math) or draw");
        return;
      }
      if (t && r.get("t").asText().length() > 20000)
        p.add(n, id, where + ": a text piece is too long");
      if (m && (r.get("m").asText().isBlank() || r.get("m").asText().length() > 3000))
        p.add(n, id, where + ": a math piece is empty or too long");
      if (d) svg(r.get("draw"), where, n, id, p);
    }
  }

  private void svg(JsonNode f, String where, int n, String id, Problems p) {
    if (f == null || !f.has("svg") || !f.has("w") || !f.has("h")) {
      p.add(n, id, where + ": a drawing needs svg, w and h");
      return;
    }
    String s = f.get("svg").asText();
    double w = f.get("w").asDouble(), h = f.get("h").asDouble();
    if (s.length() > 300_000) p.add(n, id, where + ": a drawing is too large");
    if (!(w > 0 && w < 2000 && h > 0 && h < 2000))
      p.add(n, id, where + ": a drawing has a strange size");
    if (!QuestionSvg.safe(s))
      p.add(n, id, where + ": the drawing contains invalid markup or unsupported SVG features");
  }

  @Transactional
  @PostMapping("/banks/{id}/import")
  Map<String, Object> importBank(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestParam(value = "dryRun", defaultValue = "true") boolean dryRun,
      @RequestBody JsonNode body) {
    var u = auth.require(a);
    if (!((List<?>) u.get("roles")).contains("ADMIN"))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only an admin can import questions");
    return importQuestions(id, dryRun, body);
  }

  Map<String, Object> importQuestions(long id, boolean dryRun, JsonNode body) {
    store.ensureLoaded();
    var bank = db.queryForList("select id,name from qb_banks where id=?", id);
    if (bank.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Bank not found");
    if (!dryRun) db.queryForObject("select id from qb_banks where id=? for update", Long.class, id);
    JsonNode all = body.isArray() ? body : body.path("questions");
    if (!all.isArray() || all.isEmpty())
      throw bad("The file has no questions. It should be a list of questions.");
    if (all.size() > MAX_QUESTIONS)
      throw bad("Import at most " + MAX_QUESTIONS + " questions at a time.");
    var p = new Problems();
    var seen = new HashSet<String>();
    var out = new ArrayList<ObjectNodeHolder>();
    int n = 0, added = 0, updated = 0;
    Integer existingInBank =
        db.queryForObject("select count(*) from test_questions where bank_id=?", Integer.class, id);
    int gen = existingInBank == null ? 0 : existingInBank;
    var bySkill = new TreeMap<String, TreeMap<String, Integer>>();
    var byDiff = new TreeMap<String, Integer>();
    for (JsonNode q : all) {
      n++;
      String ext = q.path("externalId").asText("").trim();
      if (ext.isEmpty()) ext = "b" + id + "-" + (++gen);
      if (!ID.matcher(ext).matches()) {
        p.add(n, ext, "The id may only use letters, numbers, dot, dash and underscore (up to 60)");
        continue;
      }
      if (!seen.add(ext)) {
        p.add(n, ext, "This id appears twice in the file");
        continue;
      }
      String domain = q.path("domain").asText("").trim(),
          skill = q.path("skill").asText("").trim(),
          diffIn = q.path("difficulty").asText("").trim(),
          test = q.path("test").asText("Math").trim(),
          correct = q.path("correct").asText("").trim();
      if (domain.isEmpty() || domain.length() > 200)
        p.add(n, ext, "domain is required (up to 200 characters)");
      if (skill.isEmpty() || skill.length() > 300)
        p.add(n, ext, "skill is required (up to 300 characters)");
      String diff =
          diffIn.isEmpty()
              ? ""
              : diffIn.substring(0, 1).toUpperCase() + diffIn.substring(1).toLowerCase();
      if (!Set.of("Easy", "Medium", "Hard").contains(diff))
        p.add(n, ext, "difficulty must be Easy, Medium or Hard");
      String section = test.toLowerCase().startsWith("read") ? "Reading and Writing" : "Math";
      if (correct.isEmpty() || correct.length() > 100)
        p.add(n, ext, "correct (the right answer) is required");
      boolean mc = correct.toUpperCase().matches("[A-D]");
      if (mc) correct = correct.toUpperCase();
      JsonNode stem = q.path("stem");
      if (!stem.isArray() || stem.isEmpty()) p.add(n, ext, "stem (the question) is required");
      else
        for (JsonNode b : stem) {
          int kinds = (b.has("p") ? 1 : 0) + (b.has("d") ? 1 : 0) + (b.has("fig") ? 1 : 0);
          if (kinds != 1) {
            p.add(
                n,
                ext,
                "stem: each block needs exactly one of p (paragraph), d (displayed equation) or fig (drawing)");
            break;
          }
          if (b.has("p")) runs(b.get("p"), "stem", n, ext, p);
          else if (b.has("d")) runs(b.get("d"), "stem", n, ext, p);
          else svg(b.get("fig"), "stem", n, ext, p);
        }
      JsonNode opts = q.path("options");
      if (mc) {
        for (String c : List.of("A", "B", "C", "D")) {
          JsonNode rows = opts.path(c);
          if (!rows.isArray() || rows.isEmpty()) {
            p.add(n, ext, "options: choice " + c + " is missing");
            continue;
          }
          for (JsonNode r : rows) {
            if (r.has("runs")) runs(r.get("runs"), "choice " + c, n, ext, p);
            else if (r.has("fig")) svg(r.get("fig"), "choice " + c, n, ext, p);
            else p.add(n, ext, "choice " + c + ": each row needs runs or fig");
          }
        }
      } else {
        if (opts.isObject() && opts.size() > 0)
          p.add(n, ext, "a typed-answer question must not have answer choices");
        var forms = new LinkedHashSet<String>();
        for (String part : correct.split("[,;]")) {
          part = part.trim();
          if (part.isEmpty() || !AnswerChecker.answersMatch(part, List.of(part), true)) {
            p.add(
                n, ext, "“" + part + "” is not a valid number or fraction for the correct answer");
            continue;
          }
          forms.addAll(AnswerChecker.gridForms(part));
        }
        if (forms.isEmpty())
          p.add(
              n,
              ext,
              "No form of the correct answer fits the answer space (5 characters, 6 if negative)");
        else correct = String.join(", ", forms);
      }
      JsonNode rat = q.path("rationale");
      if (!rat.isArray() || rat.isEmpty()) p.add(n, ext, "rationale (the explanation) is required");
      else for (JsonNode para : rat) runs(para, "explanation", n, ext, p);
      int size = q.toString().getBytes(StandardCharsets.UTF_8).length;
      if (size > MAX_QUESTION_BYTES)
        p.add(n, ext, "This question is too large (" + size / 1024 + " KB)");
      Integer elsewhere =
          db.queryForObject(
              "select count(*) from test_questions where external_id=? and bank_id<>?",
              Integer.class,
              ext,
              id);
      if (elsewhere != null && elsewhere > 0)
        p.add(n, ext, "This id already belongs to a different bank");
      Integer here =
          db.queryForObject(
              "select count(*) from test_questions where external_id=? and bank_id=?",
              Integer.class,
              ext,
              id);
      boolean exists = here != null && here > 0;
      if (exists) {
        var existing =
            db.queryForList(
                "select id from test_questions where external_id=? and bank_id=?"
                    + (dryRun ? "" : " for update"),
                Long.class,
                ext,
                id);
        if (!existing.isEmpty()
            && db.queryForObject(
                    "select count(*) from pt_module_questions where question_id=?",
                    Integer.class,
                    existing.get(0))
                > 0) {
          p.add(n, ext, "Question belongs to a practice test. Publish a new version to change it");
        }
        updated++;
      } else added++;
      bySkill.computeIfAbsent(domain, k -> new TreeMap<>()).merge(skill, 1, Integer::sum);
      byDiff.merge(diff.isEmpty() ? "?" : diff, 1, Integer::sum);
      out.add(new ObjectNodeHolder(q, ext, domain, skill, diff, section, correct, mc, exists));
    }
    var res = new LinkedHashMap<String, Object>();
    res.put("dryRun", dryRun);
    res.put("count", all.size());
    res.put("added", added);
    res.put("updated", updated);
    res.put("errorCount", p.total);
    res.put("errors", p.list);
    var sk = new ArrayList<Map<String, Object>>();
    bySkill.forEach(
        (d, m) -> {
          var l = new ArrayList<Map<String, Object>>();
          m.forEach((k, c) -> l.add(Map.of("skill", k, "count", c)));
          sk.add(Map.of("domain", d, "skills", l));
        });
    res.put("domains", sk);
    res.put("difficulty", byDiff);
    if (p.total > 0) {
      if (!dryRun)
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST,
            p.total
                + " problem"
                + (p.total == 1 ? "" : "s")
                + " found. Nothing was imported. Run the check first and fix them.");
      return res;
    }
    if (dryRun) return res;
    // ---- write
    var coll = db.queryForList("select id from test_collections where slug=?", "bank-" + id);
    long cid;
    if (coll.isEmpty()) {
      db.update(
          "insert into test_collections(slug,name,description,source_title) values(?,?,?,?)",
          "bank-" + id,
          String.valueOf(bank.get(0).get("NAME")),
          "Imported questions",
          "bank package");
      cid =
          db.queryForObject(
              "select id from test_collections where slug=?", Long.class, "bank-" + id);
    } else cid = ((Number) coll.get(0).get("ID")).longValue();
    Integer maxOrd =
        db.queryForObject(
            "select coalesce(max(ordinal),0) from test_questions where collection_id=?",
            Integer.class,
            cid);
    int ord = maxOrd == null ? 0 : maxOrd;
    for (var h : out) {
      try {
        var qpart = json.createObjectNode();
        qpart.set("stem", h.q.path("stem"));
        qpart.set("options", h.mc ? h.q.path("options") : json.createObjectNode());
        String qj = json.writeValueAsString(qpart),
            rj = json.writeValueAsString(h.q.path("rationale"));
        var acc = new ArrayList<String>();
        if (h.mc) acc.add(h.correct);
        else
          for (String part : h.correct.split("[,;]")) {
            part = part.trim();
            if (!part.isEmpty()) acc.add(part);
          }
        String accJson = json.writeValueAsString(acc), type = h.mc ? "MULTIPLE_CHOICE" : "NUMERIC";
        long qid;
        if (h.exists) {
          qid =
              db.queryForObject(
                  "select id from test_questions where external_id=? and bank_id=?",
                  Long.class,
                  h.ext,
                  id);
          db.update(
              "update test_questions set domain=?,skill=?,difficulty=?,answer_type=?,correct_answer=?,accepted_answers=?,test_name=? where id=?",
              h.domain,
              h.skill,
              h.diff,
              type,
              h.correct,
              accJson,
              h.section,
              qid);
          db.update("delete from test_question_options where question_id=?", qid);
        } else {
          db.update(
              "insert into test_questions(collection_id,ordinal,external_id,assessment,test_name,domain,skill,difficulty,answer_type,correct_answer,accepted_answers,source_page,problem_image,explanation_image,bank_id) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
              cid,
              ++ord,
              h.ext,
              "SAT",
              h.section,
              h.domain,
              h.skill,
              h.diff,
              type,
              h.correct,
              accJson,
              0,
              new byte[0],
              new byte[0],
              id);
          qid =
              db.queryForObject(
                  "select id from test_questions where external_id=? and bank_id=?",
                  Long.class,
                  h.ext,
                  id);
        }
        if (h.mc)
          for (String c : List.of("A", "B", "C", "D"))
            db.update(
                "insert into test_question_options(question_id,choice,option_text,render_mode,option_image) values(?,?,?,?,?)",
                qid,
                c,
                "",
                "TEXT",
                new byte[0]);
        int up =
            db.update(
                "update qb2_questions set section=?,domain=?,skill=?,difficulty=?,answer_type=?,correct_answer=?,accepted=?,q_json=?,r_json=?,q_bytes=?,r_bytes=? where external_id=?",
                h.section,
                h.domain,
                h.skill,
                h.diff,
                type,
                h.correct,
                accJson,
                qj,
                rj,
                qj.getBytes(StandardCharsets.UTF_8).length,
                rj.getBytes(StandardCharsets.UTF_8).length,
                h.ext);
        if (up == 0)
          db.update(
              "insert into qb2_questions(external_id,ordinal,section,domain,skill,difficulty,answer_type,correct_answer,accepted,q_json,r_json,q_bytes,r_bytes) values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
              h.ext,
              ord,
              h.section,
              h.domain,
              h.skill,
              h.diff,
              type,
              h.correct,
              accJson,
              qj,
              rj,
              qj.getBytes(StandardCharsets.UTF_8).length,
              rj.getBytes(StandardCharsets.UTF_8).length);
      } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
        throw new IllegalStateException(e);
      }
    }
    store.refreshAfterCommit();
    final int inserted = added, revised = updated;
    org.springframework.transaction.support.TransactionSynchronizationManager
        .registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
              @Override
              public void afterCommit() {
                log.atInfo()
                    .addKeyValue("event", "question_bank_imported")
                    .addKeyValue("bank_id", id)
                    .addKeyValue("added", inserted)
                    .addKeyValue("updated", revised)
                    .log("Question bank imported");
              }
            });
    return res;
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private record ObjectNodeHolder(
      JsonNode q,
      String ext,
      String domain,
      String skill,
      String diff,
      String section,
      String correct,
      boolean mc,
      boolean exists) {}
}
