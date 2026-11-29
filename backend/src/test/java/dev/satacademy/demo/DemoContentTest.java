package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.util.HashSet;
import org.junit.jupiter.api.Test;

/** The generated demo content must stay importable: unique ids, complete options, valid answers. */
class DemoContentTest {
  private static JsonNode read(String name) throws Exception {
    try (InputStream in = DemoContentTest.class.getResourceAsStream("/demo-content/" + name)) {
      return new ObjectMapper().readTree(in);
    }
  }

  @Test
  void everyQuestionIsWellFormedAndIdsAreUnique() throws Exception {
    var ids = new HashSet<String>();
    int total = 0;
    for (JsonNode bank : read("banks.json")) {
      assertFalse(bank.path("name").asText().isBlank());
      for (JsonNode q : bank.path("questions")) {
        total++;
        String id = q.path("externalId").asText();
        assertTrue(ids.add(id), "duplicate id " + id);
        assertTrue(id.length() <= 60, id);
        assertFalse(q.path("stem").isEmpty(), id);
        assertFalse(q.path("rationale").isEmpty(), id);
        String correct = q.path("correct").asText();
        if (q.path("options").isEmpty()) {
          for (String part : correct.split(",")) {
            String s = part.trim();
            assertTrue(!s.isEmpty() && s.length() <= (s.startsWith("-") ? 6 : 5), id + " " + s);
          }
        } else {
          assertEquals(4, q.path("options").size(), id);
          assertTrue(q.path("options").has(correct), id + " answer " + correct);
        }
      }
    }
    assertTrue(total >= 100, "expected a full set of demo questions, found " + total);
  }

  @Test
  void practiceTestsOnlyUseQuestionsThatExist() throws Exception {
    var ids = new HashSet<String>();
    for (JsonNode bank : read("banks.json"))
      for (JsonNode q : bank.path("questions")) ids.add(q.path("externalId").asText());
    var used = new HashSet<String>();
    for (JsonNode test : read("tests.json")) {
      assertEquals(4, test.path("modules").size());
      for (JsonNode m : test.path("modules")) {
        assertTrue(m.path("durationSeconds").asInt() > 0);
        for (JsonNode e : m.path("externalIds")) {
          assertTrue(ids.contains(e.asText()), "missing question " + e.asText());
          assertTrue(used.add(e.asText()), "question reused across modules: " + e.asText());
        }
      }
    }
  }
}
