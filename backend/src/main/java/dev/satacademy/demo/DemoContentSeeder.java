package dev.satacademy.demo;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Loads the original demo content into an empty database: question banks, two short practice tests
 * and the access each demo student has to them.
 *
 * <p>The JSON files under {@code demo-content/} are written by {@code
 * backend/scripts/demo/build_demo_content.py}. They go through the same code paths as an admin's
 * import and test creation, so the demo exercises the real validation, not a shortcut.
 *
 * <p>Access is deliberately uneven so each state can be shown: Lilit and David can open everything,
 * Aram only the first bank and test, and Mane nothing yet (ask for access, then approve it as the
 * admin).
 */
@Component
public class DemoContentSeeder {
  private static final Logger log = LoggerFactory.getLogger(DemoContentSeeder.class);
  private static final String FIRST_BANK = "Core Practice Bank";

  private final JdbcTemplate db;
  private final ObjectMapper json;
  private final QBankImportApi importer;
  private final PracticeApi practice;
  private final TransactionTemplate tx;
  private final boolean enabled;

  public DemoContentSeeder(
      JdbcTemplate db,
      ObjectMapper json,
      QBankImportApi importer,
      PracticeApi practice,
      TransactionTemplate tx,
      @Value("${app.demo-content:true}") boolean enabled) {
    this.db = db;
    this.json = json;
    this.importer = importer;
    this.practice = practice;
    this.tx = tx;
    this.enabled = enabled;
  }

  /**
   * Seeds once: does nothing when disabled, when the files are missing or banks already hold
   * questions.
   */
  public void seed() throws IOException {
    if (!enabled) return;
    Integer existing = db.queryForObject("select count(*) from test_questions", Integer.class);
    if (existing != null && existing > 0) return;
    var banksFile = new ClassPathResource("demo-content/banks.json");
    var testsFile = new ClassPathResource("demo-content/tests.json");
    if (!banksFile.exists() || !testsFile.exists()) {
      log.warn("demo-content/*.json not found: no demo questions were loaded");
      return;
    }
    JsonNode banks;
    List<Map<String, Object>> tests;
    try (InputStream in = banksFile.getInputStream()) {
      banks = json.readTree(in);
    }
    try (InputStream in = testsFile.getInputStream()) {
      tests = json.readValue(in, new TypeReference<>() {});
    }
    var bankIds = new ArrayList<Long>();
    for (JsonNode b : banks) {
      long id =
          bankId(
              b.path("name").asText(),
              b.path("description").asText(),
              b.path("hidden").asBoolean());
      tx.executeWithoutResult(status -> importer.importQuestions(id, false, b.path("questions")));
      if (!b.path("hidden").asBoolean()) bankIds.add(id);
    }
    var testIds = new ArrayList<Long>();
    for (var t : tests)
      testIds.add(tx.execute(status -> ((Number) practice.writeTest(t).get("id")).longValue()));
    grantAccess(bankIds, testIds);
    log.info("Loaded {} demo banks and {} demo practice tests", banks.size(), testIds.size());
  }

  /** The first bank is created by the schema; the others are created here. */
  private long bankId(String name, String description, boolean hidden) {
    if (FIRST_BANK.equals(name)) {
      var found = db.queryForList("select id from qb_banks where name=?", Long.class, name);
      if (!found.isEmpty()) {
        db.update("update qb_banks set description=? where id=?", description, found.get(0));
        return found.get(0);
      }
    }
    db.update(
        "insert into qb_banks(name,description,sort,hidden) values(?,?,(select coalesce(max(sort),0)+1 from qb_banks),?)",
        name,
        description,
        hidden);
    return db.queryForObject("select id from qb_banks where name=?", Long.class, name);
  }

  private void grantAccess(List<Long> banks, List<Long> tests) {
    var admin = db.queryForList("select id from users where email='admin@demo.test'", Long.class);
    Long by = admin.isEmpty() ? null : admin.get(0);
    grant("lilit@student.test", banks, tests, by);
    grant("david@student.test", banks, tests, by);
    grant(
        "aram@student.test",
        banks.subList(0, Math.min(1, banks.size())),
        tests.subList(0, Math.min(1, tests.size())),
        by);
    // mane@student.test gets nothing on purpose: the "ask for access" flow starts here.
  }

  private void grant(String email, List<Long> banks, List<Long> tests, Long by) {
    var user = db.queryForList("select id from users where email=?", Long.class, email);
    if (user.isEmpty()) return;
    for (long b : banks) insertGrant(user.get(0), "BANK", b, by);
    for (long t : tests) insertGrant(user.get(0), "TEST", t, by);
  }

  private void insertGrant(long user, String kind, long ref, Long by) {
    db.update(
        "insert into access_grants(user_id,kind,ref_id,status,decided_by,decided_at) values(?,?,?,'APPROVED',?,current_timestamp)",
        user,
        kind,
        ref,
        by);
  }
}
