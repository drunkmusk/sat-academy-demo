package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.jdbc.core.JdbcTemplate;

/** A scaled score needs both modules of a section, each submitted with at least one answer. */
class PracticeScoreTest {
  private final PracticeApi api =
      new PracticeApi(Mockito.mock(JdbcTemplate.class), null, null, null, null, null);

  private static Map<String, Object> module(String section, boolean submitted, int answered) {
    return Map.of(
        "section",
        section,
        "submitted",
        submitted,
        "answered",
        answered,
        "correct",
        answered,
        "total",
        22);
  }

  @Test
  void bothMathModulesGiveAScore() {
    var r = api.scoreReport(1, List.of(module("MATH", true, 22), module("MATH", true, 1)));
    assertEquals(true, r.get("eligible"));
    assertTrue(((Map<?, ?>) ((List<?>) r.get("sections")).get(0)).containsKey("scaled"));
    assertFalse(r.containsKey("total"));
  }

  @Test
  void oneModuleABlankModuleOrAnUnsubmittedOneGivesRawCountsOnly() {
    for (var mods :
        List.of(
            List.of(module("MATH", true, 22)),
            List.of(module("MATH", true, 22), module("MATH", true, 0)),
            List.of(module("MATH", true, 22), module("MATH", false, 5)))) {
      var r = api.scoreReport(1, mods);
      assertEquals(false, r.get("eligible"));
      assertFalse(((Map<?, ?>) ((List<?>) r.get("sections")).get(0)).containsKey("scaled"));
      assertFalse(r.containsKey("total"));
    }
  }

  @Test
  void aTotalNeedsBothSections() {
    var r =
        api.scoreReport(
            1,
            List.of(
                module("READING_WRITING", true, 9),
                module("READING_WRITING", true, 9),
                module("MATH", true, 9),
                module("MATH", true, 9)));
    assertTrue(r.containsKey("total"));
  }

  @Test
  void everyEstimateIsARangeAroundItsMidpointWithPercentiles() {
    var r =
        api.scoreReport(
            1,
            List.of(
                module("READING_WRITING", true, 9),
                module("READING_WRITING", true, 12),
                module("MATH", true, 15),
                module("MATH", true, 18)));
    int sum = 0;
    for (var o : (List<?>) r.get("sections")) {
      var s = (Map<?, ?>) o;
      int low = (int) s.get("low"), high = (int) s.get("high"), mid = (int) s.get("scaled");
      assertTrue(low <= mid && mid <= high);
      assertTrue(s.containsKey("percentileLow") && s.containsKey("percentileHigh"));
      sum += mid;
    }
    assertEquals(sum, r.get("total"));
    assertTrue((int) r.get("totalLow") <= sum && sum <= (int) r.get("totalHigh"));
    assertTrue(r.containsKey("percentileLow") && r.containsKey("percentileHigh"));
  }
}
