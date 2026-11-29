package dev.satacademy.demo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The structured question content (text, LaTeX math, SVG drawings) behind every question id. One
 * row per question in qb2_questions (stem + options as one JSON text, the explanation as another),
 * looked up by the College Board id. The data file is produced by backend/scripts/qb2. Questions
 * without content keep showing their old images.
 */
@Component
public class Qb2Store {
  private final JdbcTemplate db;
  private final ObjectMapper json;
  private volatile boolean loaded;
  private volatile Map<Long, String> externalOf = Map.of();
  private final Map<String, Object[]> cache =
      Collections.synchronizedMap(
          new LinkedHashMap<String, Object[]>(256, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Object[]> entry) {
              return size() > 256;
            }
          }); // external id -> {question part, explanation}

  public Qb2Store(JdbcTemplate db, ObjectMapper json) {
    this.db = db;
    this.json = json;
  }

  /** Loads local-data/qb2/questions.json into the database the first time it is needed. */
  public void ensureLoaded() {
    if (!loaded) load();
  }

  private synchronized void load() {
    if (loaded) return;
    Integer n = db.queryForObject("select count(*) from qb2_questions", Integer.class);
    if (n == null || n == 0) {
      Path file = Path.of("local-data", "qb2", "questions.json");
      if (!Files.exists(file)) return;
      try {
        JsonNode all = json.readTree(Files.readString(file, StandardCharsets.UTF_8));
        int ord = 0;
        for (JsonNode q : all) {
          ord++;
          var qpart = json.createObjectNode();
          qpart.set("stem", q.path("stem"));
          qpart.set("options", q.path("options"));
          String qj = json.writeValueAsString(qpart),
              rj = json.writeValueAsString(q.path("rationale"));
          String correct = q.path("correct").asText("").trim();
          boolean mc = correct.matches("[A-D]");
          var acc = new ArrayList<String>();
          if (mc) acc.add(correct);
          else
            for (String p : correct.split("[,;]")) {
              p = p.trim();
              if (!p.isEmpty()) acc.add(p);
            }
          db.update(
              "insert into qb2_questions(external_id,ordinal,section,domain,skill,difficulty,answer_type,correct_answer,accepted,q_json,r_json,q_bytes,r_bytes) values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
              q.path("externalId").asText(),
              ord,
              q.path("test").asText("Math"),
              q.path("domain").asText(),
              q.path("skill").asText(),
              q.path("difficulty").asText(),
              mc ? "MULTIPLE_CHOICE" : "NUMERIC",
              correct,
              json.writeValueAsString(acc),
              qj,
              rj,
              qj.getBytes(StandardCharsets.UTF_8).length,
              rj.getBytes(StandardCharsets.UTF_8).length);
        }
      } catch (IOException e) {
        throw new IllegalStateException("Could not read the question content: " + e.getMessage());
      }
    }
    refresh();
  }

  void refreshAfterCommit() {
    if (!org.springframework.transaction.support.TransactionSynchronizationManager
        .isSynchronizationActive()) {
      invalidate();
      return;
    }
    org.springframework.transaction.support.TransactionSynchronizationManager
        .registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
              @Override
              public void afterCommit() {
                invalidate();
              }
            });
  }

  private synchronized void invalidate() {
    cache.clear();
    loaded = false;
  }

  /** Publish the ID lookup as a single snapshot so concurrent reads see complete data. */
  public synchronized void refresh() {
    var rows = new HashMap<Long, String>();
    for (var r : db.queryForList("select id,external_id from test_questions"))
      rows.put(((Number) r.get("ID")).longValue(), String.valueOf(r.get("EXTERNAL_ID")));
    cache.clear();
    externalOf = Map.copyOf(rows);
    loaded = true;
  }

  private Object[] parts(long testQuestionId) {
    ensureLoaded();
    String ext = externalOf.get(testQuestionId);
    if (ext == null) return null;
    return cache.computeIfAbsent(
        ext,
        k -> {
          var r = db.queryForList("select q_json,r_json from qb2_questions where external_id=?", k);
          if (r.isEmpty()) return new Object[0];
          try {
            return new Object[] {
              json.readValue(r.get(0).get("Q_JSON").toString(), Object.class),
              json.readValue(r.get(0).get("R_JSON").toString(), Object.class)
            };
          } catch (IOException e) {
            return new Object[0];
          }
        });
  }

  /** {stem, options} for the question, or null when there is no structured content yet. */
  public Object content(long testQuestionId) {
    var p = parts(testQuestionId);
    return p == null || p.length == 0 ? null : p[0];
  }

  /** The explanation paragraphs, or null. */
  public Object rationale(long testQuestionId) {
    var p = parts(testQuestionId);
    return p == null || p.length == 0 ? null : p[1];
  }
}
