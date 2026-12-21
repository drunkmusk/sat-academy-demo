package dev.satacademy.demo;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** A release credential can only add a reviewed new bank and optional test. */
@RestController
class ContentReleaseApi {
  private static final Logger log = LoggerFactory.getLogger(ContentReleaseApi.class);
  private static final String INITIAL_BANK = "Core Practice Bank";
  private static final String INITIAL_BANK_DESCRIPTION =
      "Original SAT-style math questions across the four content domains, written for this demo.";

  private final JdbcTemplate db;
  private final QBankImportApi banks;
  private final PracticeApi tests;
  private final ObjectMapper json;
  private final byte[] releaseKey;

  ContentReleaseApi(
      JdbcTemplate db,
      QBankImportApi banks,
      PracticeApi tests,
      ObjectMapper json,
      @Value("${app.content-release-key:}") String key) {
    this.db = db;
    this.banks = banks;
    this.tests = tests;
    this.json = json;
    this.releaseKey = key.getBytes(StandardCharsets.UTF_8);
  }

  @PostMapping("/api/ops/content")
  @Transactional(rollbackFor = IOException.class)
  Map<String, Object> release(
      @RequestHeader(value = "X-SAT-Release-Key", required = false) String supplied,
      @RequestParam(defaultValue = "true") boolean dryRun,
      @RequestBody JsonNode manifest)
      throws IOException, java.security.NoSuchAlgorithmException {
    if (releaseKey.length < 32
        || !MessageDigest.isEqual(
            releaseKey, Objects.toString(supplied, "").getBytes(StandardCharsets.UTF_8))) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    String id = manifest.path("release").asText("");
    String name = manifest.path("bank").path("name").asText("").strip();
    String description = manifest.path("bank").path("description").asText("");
    JsonNode questions = manifest.path("questions");
    JsonNode test = manifest.path("test");
    if (!id.matches("[a-z0-9][a-z0-9-]{2,31}")
        || name.isEmpty()
        || name.length() > 120
        || description.length() > 400
        || !questions.isArray()
        || questions.isEmpty()
        || questions.size() > 5000
        || (!test.isMissingNode() && !test.isObject())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid content release manifest");
    }

    boolean hasTest = test.isObject();
    var ids = new HashSet<String>();
    for (var question : questions) {
      String external = question.path("externalId").asText("");
      if (!external.startsWith(id + "-") || !ids.add(external))
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST, "Question IDs must be unique and prefixed by the release ID");
    }
    if (hasTest) {
      for (var module : test.path("modules")) {
        for (var question : module.path("externalIds")) {
          if (!ids.contains(question.asText()))
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "A released test can only use questions from its own package");
        }
      }
    }

    String digest =
        HexFormat.of()
            .formatHex(
                MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(manifest)));
    db.queryForObject("select id from content_release_lock where id=1 for update", Integer.class);
    var published =
        db.queryForList(
            "select digest,bank_id,test_id from content_releases where release_id=?", id);
    if (!published.isEmpty()) {
      var previous = published.get(0);
      if (!digest.equals(previous.get("digest")))
        throw new ResponseStatusException(
            HttpStatus.CONFLICT, "This release ID was already used for different content");
      var again =
          result(
              id,
              ((Number) previous.get("bank_id")).longValue(),
              (Long) previous.get("test_id"),
              true);
      if (previous.get("test_id") != null)
        again.put(
            "testPackage",
            db.queryForObject(
                "select package_no from pt_tests where id=?",
                Integer.class,
                previous.get("test_id")));
      return again;
    }
    long bankId = releaseBank(name, description, hasTest);
    var validation = banks.importQuestions(bankId, true, questions);
    if (((Number) validation.get("errorCount")).intValue() > 0) {
      TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
      return Map.of(
          "validated",
          false,
          "errorCount",
          validation.get("errorCount"),
          "errors",
          validation.get("errors"));
    }
    banks.importQuestions(bankId, false, questions);
    Long testId = null;
    if (hasTest) {
      var configuration = json.convertValue(test, new TypeReference<Map<String, Object>>() {});
      testId = ((Number) tests.writeTest(configuration).get("id")).longValue();
    }
    if (dryRun) {
      TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
      var checked = new LinkedHashMap<String, Object>();
      checked.put("validated", true);
      checked.put("questionCount", questions.size());
      if (hasTest) checked.put("testPackage", testPackage(test));
      return checked;
    }
    db.update(
        "insert into content_releases(release_id,digest,bank_id,test_id) values(?,?,?,?)",
        id,
        digest,
        bankId,
        testId);
    log.atInfo()
        .addKeyValue("event", "content_release_published")
        .addKeyValue("questions", questions.size())
        .addKeyValue("test", hasTest)
        .log("Content released");
    var response = result(id, bankId, testId, false);
    if (hasTest) response.put("testPackage", testPackage(test));
    return response;
  }

  private static int testPackage(JsonNode test) {
    Object requested = test.hasNonNull("package") ? test.path("package").numberValue() : null;
    return PracticeApi.packageOf(test.path("name").asText("").strip(), requested);
  }

  private long releaseBank(String name, String description, boolean hidden) {
    var existing =
        db.queryForList("select id,description,hidden from qb_banks where name=? for update", name);
    if (existing.isEmpty()) {
      return JdbcInserts.id(
          db,
          "insert into qb_banks(name,description,hidden) values(?,?,?)",
          name,
          description,
          hidden);
    }
    var bank = existing.getFirst();
    long id = ((Number) bank.get("id")).longValue();
    // The original schema creates an empty destination for the official question bank.
    boolean initial =
        !hidden
            && INITIAL_BANK.equals(name)
            && INITIAL_BANK_DESCRIPTION.equals(bank.get("description"))
            && Boolean.FALSE.equals(bank.get("hidden"));
    if (!initial
        || !db.queryForList("select id from test_questions where bank_id=? limit 1", id).isEmpty()
        || !db.queryForList("select release_id from content_releases where bank_id=? limit 1", id)
            .isEmpty()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "The bank name is already in use");
    }
    if (!description.isBlank())
      db.update("update qb_banks set description=? where id=?", description, id);
    return id;
  }

  private Map<String, Object> result(String id, long bank, Long test, boolean alreadyPublished) {
    var result = new LinkedHashMap<String, Object>();
    result.put("validated", true);
    result.put("alreadyPublished", alreadyPublished);
    result.put("release", id);
    result.put("bankId", bank);
    result.put("testId", test);
    return result;
  }
}
