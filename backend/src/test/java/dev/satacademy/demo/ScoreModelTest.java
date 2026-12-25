package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.jdbc.core.JdbcTemplate;

class ScoreModelTest {
  private static final List<String> SECTIONS = List.of("READING_WRITING", "MATH");

  @Test
  void anchorsAndInterpolationMatchTheSourceEstimator() {
    assertArrayEquals(new int[] {550, 700}, ScoreModel.band("READING_WRITING", 44, 54));
    assertArrayEquals(new int[] {640, 720}, ScoreModel.band("MATH", 36, 44));
    assertArrayEquals(new int[] {600, 700}, ScoreModel.band("MATH", 35, 44));
    assertArrayEquals(new int[] {200, 200}, ScoreModel.band("MATH", 0, 44));
    assertArrayEquals(new int[] {800, 800}, ScoreModel.band("MATH", 44, 44));
  }

  @Test
  void everyCountGivesAnOrderedBandThatNeverFalls() {
    for (String section : SECTIONS) {
      int max = ScoreModel.questions(section);
      int[] before = {200, 200};
      for (int c = 0; c <= max; c++) {
        int[] b = ScoreModel.band(section, c, max);
        assertTrue(b[0] >= 200 && b[0] <= b[1] && b[1] <= 800, section + " " + c);
        assertTrue(b[0] >= before[0] && b[1] >= before[1], section + " falls at " + c);
        assertEquals(0, b[0] % 10);
        assertEquals(0, b[1] % 10);
        before = b;
      }
    }
  }

  @Test
  void shorterModulesAreScaledToTheRealSectionAndBadCountsAreClamped() {
    assertArrayEquals(ScoreModel.band("MATH", 22, 44), ScoreModel.band("MATH", 5, 10));
    assertArrayEquals(ScoreModel.band("MATH", 44, 44), ScoreModel.band("MATH", 50, 44));
    assertArrayEquals(ScoreModel.band("MATH", 0, 44), ScoreModel.band("MATH", -1, 44));
    assertArrayEquals(ScoreModel.band("MATH", 0, 44), ScoreModel.band("MATH", 3, 0));
  }

  @Test
  void percentilesCoverEveryScoreAndNeverFall() {
    assertEquals("99+", ScoreModel.totalPercentile(1600));
    assertEquals("<1", ScoreModel.totalPercentile(400));
    assertEquals("99+", ScoreModel.sectionPercentile("MATH", 800));
    assertEquals("<1", ScoreModel.sectionPercentile("READING_WRITING", 200));
    int before = 0;
    for (int s = 400; s <= 1600; s += 10) {
      String p = ScoreModel.totalPercentile(s);
      int v = "<1".equals(p) ? 0 : "99+".equals(p) ? 100 : Integer.parseInt(p);
      assertTrue(v >= before, "total percentile falls at " + s);
      before = v;
    }
  }

  @Test
  void theTablesSentToTheResultsScreenAreComplete() {
    var t = ScoreModel.tables();
    var sections = (List<?>) t.get("sections");
    assertEquals(55, ((List<?>) ((Map<?, ?>) sections.get(0)).get("rows")).size());
    assertEquals(45, ((List<?>) ((Map<?, ?>) sections.get(1)).get("rows")).size());
    assertEquals(6, ScoreModel.DISTRIBUTION.size());
    assertEquals(100, ScoreModel.DISTRIBUTION.stream().mapToInt(Integer::intValue).sum());
    assertEquals(1045, t.get("average"));
  }

  @Test
  void anOfficialScoreTableWinsOverTheEstimate() {
    var db = Mockito.mock(JdbcTemplate.class);
    Mockito.when(db.queryForList(anyString(), Mockito.eq(Integer.class), any(Object[].class)))
        .thenReturn(List.of(640));
    var api = new PracticeApi(db, null, null, null, null, null);
    assertArrayEquals(new int[] {640, 640}, api.scaled(1, "MATH", 36, 44));
  }
}
