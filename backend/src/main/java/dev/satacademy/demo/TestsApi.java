package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * The original 50-question test collections: questions, progress, checking answers, explanations
 * and images.
 */
@RestController
@RequestMapping("/api")
public class TestsApi {
  private final JdbcTemplate db;
  private final ObjectMapper json;
  private final Qb2Store store;
  private final AuthService auth;
  private final AccessApi access;

  public TestsApi(
      JdbcTemplate db, ObjectMapper json, Qb2Store store, AuthService auth, AccessApi access) {
    this.access = access;
    this.db = db;
    this.json = json;
    this.store = store;
    this.auth = auth;
  }

  /**
   * Per-user progress for one test collection: status, selected/checked/correct counts, elapsed
   * time.
   */
  private Map<String, Object> progressSummary(long userId, long collectionId) {
    int total =
        Objects.requireNonNullElse(
            db.queryForObject(
                "select count(*) from test_questions where collection_id=?",
                Integer.class,
                collectionId),
            0);
    int checked =
        Objects.requireNonNullElse(
            db.queryForObject(
                "select count(*) from test_responses r join test_questions q on q.id=r.question_id where r.user_id=? and q.collection_id=?",
                Integer.class,
                userId,
                collectionId),
            0);
    int correct =
        Objects.requireNonNullElse(
            db.queryForObject(
                "select count(*) from test_responses r join test_questions q on q.id=r.question_id where r.user_id=? and q.collection_id=? and r.correct=true",
                Integer.class,
                userId,
                collectionId),
            0);
    int answered = 0;
    String status = "NOT_STARTED";
    long elapsed = 0;
    String updated = null, completed = null;
    var rows =
        db.queryForList(
            "select state,elapsed_seconds,status,updated_at,completed_at from test_progress where user_id=? and collection_id=?",
            userId,
            collectionId);
    if (!rows.isEmpty()) {
      var r = rows.get(0);
      status = r.get("status").toString();
      elapsed = ((Number) r.get("elapsed_seconds")).longValue();
      updated =
          r.get("updated_at") == null
              ? null
              : ((java.sql.Timestamp) r.get("updated_at")).toInstant().toString();
      completed =
          r.get("completed_at") == null
              ? null
              : ((java.sql.Timestamp) r.get("completed_at")).toInstant().toString();
      try {
        for (var it = json.readTree(r.get("state").toString()).path("answers").elements();
            it.hasNext(); ) if (!it.next().asText("").isBlank()) answered++;
      } catch (Exception ignored) {
      }
    }
    answered = Math.max(answered, checked);
    var m = new LinkedHashMap<String, Object>();
    m.put("status", status);
    m.put("total", total);
    m.put("answered", answered);
    m.put("checked", checked);
    m.put("correct", correct);
    m.put("elapsedSeconds", elapsed);
    m.put("updatedAt", updated);
    m.put("completedAt", completed);
    return m;
  }

  @GetMapping("/tests")
  List<Map<String, Object>> tests(
      @RequestHeader(value = "Authorization", required = false) String authz) {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    return db.query(
        "select c.*,count(q.id) question_count from test_collections c left join test_questions q on q.collection_id=c.id group by c.id,c.slug,c.name,c.description,c.source_title,c.created_at order by c.id",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          long id = rs.getLong("id");
          m.put("id", id);
          m.put("slug", rs.getString("slug"));
          m.put("name", rs.getString("name"));
          m.put("description", rs.getString("description"));
          m.put("sourceTitle", rs.getString("source_title"));
          m.put("questionCount", rs.getInt("question_count"));
          m.put("progress", progressSummary(userId, id));
          return m;
        });
  }

  @GetMapping("/tests/{collectionId}/questions")
  Map<String, Object> testQuestions(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long collectionId)
      throws IOException {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    var questions =
        db.query(
            "select q.id,q.ordinal,q.external_id,q.assessment,q.test_name,q.domain,q.skill,q.difficulty,q.answer_type,q.source_page,r.answer response_answer,r.correct response_correct,case when r.answer is null then null else q.correct_answer end response_correct_answer from test_questions q left join test_responses r on r.question_id=q.id and r.user_id=? where q.collection_id=? order by q.ordinal",
            (rs, n) -> {
              var m = new LinkedHashMap<String, Object>();
              long id = rs.getLong("id");
              m.put("id", id);
              m.put("ordinal", rs.getInt("ordinal"));
              m.put("externalId", rs.getString("external_id"));
              m.put("assessment", rs.getString("assessment"));
              m.put("testName", rs.getString("test_name"));
              m.put("domain", rs.getString("domain"));
              m.put("skill", rs.getString("skill"));
              m.put("difficulty", rs.getString("difficulty"));
              m.put("answerType", rs.getString("answer_type"));
              m.put("sourcePage", rs.getInt("source_page"));
              m.put("problemImageUrl", "/api/tests/questions/" + id + "/asset/problem");
              m.put(
                  "options",
                  db.query(
                      "select choice,option_text,render_mode from test_question_options where question_id=? order by choice",
                      (ors, on) ->
                          Map.of(
                              "choice",
                              ors.getString("choice"),
                              "text",
                              Objects.toString(ors.getString("option_text"), ""),
                              "renderMode",
                              ors.getString("render_mode"),
                              "imageUrl",
                              "/api/tests/questions/"
                                  + id
                                  + "/asset/option/"
                                  + ors.getString("choice")),
                      id));
              m.put("answered", rs.getString("response_answer") != null);
              m.put("responseAnswer", rs.getString("response_answer"));
              m.put("responseCorrect", rs.getObject("response_correct"));
              m.put("responseCorrectAnswer", rs.getString("response_correct_answer"));
              return m;
            },
            userId,
            collectionId);
    var rows =
        db.queryForList(
            "select state from test_progress where user_id=? and collection_id=?",
            userId,
            collectionId);
    var result = new LinkedHashMap<String, Object>();
    result.put("questions", questions);
    result.put("progress", progressSummary(userId, collectionId));
    result.put("state", rows.isEmpty() ? null : json.readTree(rows.get(0).get("state").toString()));
    return result;
  }

  @PutMapping("/tests/{collectionId}/progress")
  Map<String, Object> saveTestProgress(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long collectionId,
      @RequestBody Map<String, Object> input)
      throws IOException {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    String status = Objects.toString(input.getOrDefault("status", "IN_PROGRESS"));
    if (!Set.of("IN_PROGRESS", "COMPLETED").contains(status))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown status");
    long elapsed = input.get("elapsedSeconds") instanceof Number n ? Math.max(0, n.longValue()) : 0;
    String state = json.writeValueAsString(input.getOrDefault("state", Map.of()));
    var now = new java.sql.Timestamp(System.currentTimeMillis());
    var completedAt = "COMPLETED".equals(status) ? now : null;
    Integer exists =
        db.queryForObject(
            "select count(*) from test_progress where user_id=? and collection_id=?",
            Integer.class,
            userId,
            collectionId);
    if (exists != null && exists > 0)
      db.update(
          "update test_progress set state=?,elapsed_seconds=?,status=?,updated_at=?,completed_at=? where user_id=? and collection_id=?",
          state,
          elapsed,
          status,
          now,
          completedAt,
          userId,
          collectionId);
    else
      db.update(
          "insert into test_progress(user_id,collection_id,state,elapsed_seconds,status,started_at,updated_at,completed_at) values(?,?,?,?,?,?,?,?)",
          userId,
          collectionId,
          state,
          elapsed,
          status,
          now,
          now,
          completedAt);
    return Map.of("saved", true);
  }

  @PostMapping("/tests/{collectionId}/reset")
  Map<String, Object> resetTest(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long collectionId) {
    var user = auth.require(authz);
    long userId = ((Number) user.get("id")).longValue();
    db.update(
        "delete from test_responses where user_id=? and question_id in (select id from test_questions where collection_id=?)",
        userId,
        collectionId);
    db.update(
        "delete from test_progress where user_id=? and collection_id=?", userId, collectionId);
    return Map.of("reset", true);
  }

  @GetMapping("/tests/{collectionId}/results")
  List<Map<String, Object>> testResults(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long collectionId) {
    var user = auth.require(authz);
    if (auth.isStudent(user))
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "Only teachers can view student progress");
    return db.query(
        "select u.id,u.name,u.email,s.status student_status from students s join users u on u.id=s.user_id order by u.name",
        (rs, n) -> {
          var m = new LinkedHashMap<String, Object>();
          m.put("userId", rs.getLong("id"));
          m.put("name", rs.getString("name"));
          m.put("email", rs.getString("email"));
          m.put("studentStatus", rs.getString("student_status"));
          m.put("progress", progressSummary(rs.getLong("id"), collectionId));
          return m;
        });
  }

  @PostMapping("/tests/questions/{questionId}/check")
  Map<String, Object> checkTestAnswer(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long questionId,
      @RequestBody Map<String, Object> input)
      throws IOException {
    var user = auth.require(authz);
    access.requireQuestion(user, questionId);
    String answer = Objects.toString(input.get("answer"), "").trim();
    if (answer.isBlank())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select or enter an answer first");
    if (!answer.matches("[A-Da-d]")) AnswerChecker.requireShortAnswer(answer);
    var rows =
        db.queryForList(
            "select answer_type,correct_answer,accepted_answers from test_questions where id=?",
            questionId);
    if (rows.isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Question not found");
    var q = rows.get(0);
    List<String> accepted =
        json.readValue(
            q.get("accepted_answers").toString(),
            json.getTypeFactory().constructCollectionType(List.class, String.class));
    boolean correct =
        AnswerChecker.answersMatch(answer, accepted, "NUMERIC".equals(q.get("answer_type")));
    long userId = ((Number) user.get("id")).longValue();
    JdbcUpsert.write(
        db,
        "test_responses(question_id,user_id,answer,correct,checked_at)",
        "question_id,user_id",
        "?,?,?,?,current_timestamp",
        questionId,
        userId,
        answer,
        correct);
    return Map.of(
        "correct",
        correct,
        "correctAnswer",
        q.get("correct_answer"),
        "explanationImageUrl",
        "/api/tests/questions/" + questionId + "/asset/explanation");
  }

  /** The question itself (stem and answer choices) as structured content, when it exists. */
  @GetMapping("/tests/questions/{questionId}/content")
  Object questionContent(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long questionId) {
    var user = auth.require(authz);
    access.requireQuestion(user, questionId);
    Object c = store.content(questionId);
    if (c == null)
      throw new ResponseStatusException(
          HttpStatus.NOT_FOUND, "No structured content for this question");
    return c;
  }

  /**
   * The explanation as text, math and drawings. Students get it after checking an answer or
   * finishing the test, like the old explanation image.
   */
  @GetMapping("/tests/questions/{questionId}/rationale")
  Object rationale(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long questionId) {
    var user = auth.require(authz);
    access.requireQuestion(user, questionId);
    if (((List<?>) user.get("roles")).contains("STUDENT")) {
      long uid = ((Number) user.get("id")).longValue();
      Integer checked =
          db.queryForObject(
              "select count(*) from test_responses where question_id=? and user_id=?",
              Integer.class,
              questionId,
              uid);
      if (checked == null || checked == 0) {
        Integer done =
            db.queryForObject(
                "select count(*) from pt_attempts a join pt_module_questions mq on mq.question_id=? where a.user_id=? and a.status='COMPLETED' and regexp_like(a.module_ids,concat('(\\[|,)',mq.module_id,'(\\]|,)'))",
                Integer.class,
                questionId,
                uid);
        if (done == null || done == 0)
          throw new ResponseStatusException(
              HttpStatus.FORBIDDEN, "Check an answer before viewing the explanation");
      }
    }
    Object r = store.rationale(questionId);
    if (r == null)
      throw new ResponseStatusException(
          HttpStatus.NOT_FOUND, "No written explanation for this question");
    return Map.of("rationale", r);
  }

  @GetMapping("/tests/questions/{questionId}/asset/{kind}")
  ResponseEntity<byte[]> testAsset(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long questionId,
      @PathVariable String kind) {
    var user = auth.require(authz);
    access.requireQuestion(user, questionId);
    if (!Set.of("problem", "explanation", "problem-m", "explanation-m").contains(kind))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    if (kind.startsWith("explanation") && ((List<?>) user.get("roles")).contains("STUDENT")) {
      Integer checked =
          db.queryForObject(
              "select count(*) from test_responses where question_id=? and user_id=?",
              Integer.class,
              questionId,
              ((Number) user.get("id")).longValue());
      if (checked == null || checked == 0) {
        Integer done =
            db.queryForObject(
                "select count(*) from pt_attempts a join pt_module_questions mq on mq.question_id=? where a.user_id=? and a.status='COMPLETED' and regexp_like(a.module_ids,concat('(\\[|,)',mq.module_id,'(\\]|,)'))",
                Integer.class,
                questionId,
                ((Number) user.get("id")).longValue());
        if (done == null || done == 0)
          throw new ResponseStatusException(
              HttpStatus.FORBIDDEN, "Check an answer before viewing the explanation");
      }
    }
    String base = kind.startsWith("problem") ? "problem_image" : "explanation_image";
    String column = kind.endsWith("-m") ? "coalesce(" + base + "_m," + base + ")" : base;
    var assets =
        db.query(
            "select " + column + " asset from test_questions where id=?",
            (rs, n) -> rs.getBytes("asset"),
            questionId);
    if (assets.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("image/webp"))
        .cacheControl(CacheControl.noCache())
        .body(assets.get(0));
  }

  @GetMapping("/tests/questions/{questionId}/asset/option/{choice}")
  ResponseEntity<byte[]> testOptionAsset(
      @RequestHeader(value = "Authorization", required = false) String authz,
      @PathVariable long questionId,
      @PathVariable String choice) {
    var user = auth.require(authz);
    access.requireQuestion(user, questionId);
    var assets =
        db.query(
            "select option_image from test_question_options where question_id=? and choice=?",
            (rs, n) -> rs.getBytes(1),
            questionId,
            choice.toUpperCase());
    if (assets.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("image/webp"))
        .cacheControl(CacheControl.noCache())
        .body(assets.get(0));
  }
}
