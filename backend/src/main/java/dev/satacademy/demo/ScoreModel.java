package dev.satacademy.demo;

import java.util.*;

/**
 * Planning estimates for Digital SAT scores. The College Board does not publish its scoring
 * formula, so each correct-answer count maps to a range, not one number. The bands are anchored to
 * PrepMaven's published observations of a Bluebook practice form and widened where the two Module 2
 * routes overlap. Percentiles are College Board's SAT user group; the distribution is the class of
 * 2026.
 */
final class ScoreModel {
  /** {correct, low, high}; counts between two rows are interpolated. */
  private static final int[][] READING_WRITING = {
    {0, 200, 200},
    {5, 200, 280},
    {10, 230, 340},
    {15, 280, 390},
    {20, 330, 440},
    {25, 360, 480},
    {30, 380, 520},
    {34, 400, 570},
    {38, 420, 620},
    {39, 430, 640},
    {41, 470, 660},
    {43, 520, 680},
    {44, 550, 700},
    {46, 610, 730},
    {48, 660, 760},
    {50, 700, 780},
    {52, 740, 800},
    {53, 770, 800},
    {54, 800, 800}
  };

  private static final int[][] MATH = {
    {0, 200, 200},
    {5, 200, 300},
    {10, 250, 350},
    {15, 320, 430},
    {20, 370, 480},
    {24, 410, 530},
    {26, 420, 570},
    {28, 430, 600},
    {29, 450, 620},
    {31, 460, 650},
    {34, 560, 680},
    {36, 640, 720},
    {38, 680, 750},
    {40, 730, 780},
    {41, 760, 790},
    {42, 770, 800},
    {43, 780, 800},
    {44, 800, 800}
  };

  /** One entry per 10 points, from 400 for the total and from 200 for a section. */
  private static final String[] TOTAL_PERCENTILES =
      "1- 1- 1- 1- 1- 1- 1- 1- 1- 1- 1 1 1 1 1 1 1 1 2 2 2 2 2 3 3 3 4 4 5 5 6 7 8 9 10 11 12 13 14 16 17 18 20 21 23 24 26 27 29 30 32 33 35 36 38 39 41 42 44 45 47 48 50 52 53 55 56 58 59 60 62 63 65 66 67 69 70 71 72 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 88 89 90 91 91 92 93 93 94 94 95 95 96 96 97 97 97 98 98 99 99 99 99+ 99+ 99+ 99+ 99+"
          .split(" ");

  private static final String[] RW_PERCENTILES =
      "1- 1 1 1 1 1 1 1 1 2 2 2 3 4 5 6 8 9 11 14 16 19 21 24 26 29 32 34 37 40 43 47 50 53 56 59 62 65 67 70 72 75 77 80 82 84 86 88 89 91 92 94 95 96 97 98 99 99 99+ 99+ 99+"
          .split(" ");

  private static final String[] MATH_PERCENTILES =
      "1- 1 1 1 1 1 1 1 2 2 2 3 4 5 6 8 10 12 15 18 21 24 28 31 34 37 40 42 45 48 50 53 56 59 61 64 66 69 71 73 75 77 79 81 82 84 85 87 88 90 91 92 93 94 95 95 96 97 98 99 99+"
          .split(" ");

  /** Share of the class of 2026 in each 200-point band from 400 to 1600, and their average. */
  static final List<Integer> DISTRIBUTION = List.of(2, 13, 29, 28, 19, 9);

  static final int AVERAGE = 1045;

  private static int[][] anchors(String section) {
    return "MATH".equals(section) ? MATH : READING_WRITING;
  }

  /** Number of questions in the real section. */
  static int questions(String section) {
    var a = anchors(section);
    return a[a.length - 1][0];
  }

  static int nearestTen(double score) {
    return (int) Math.round(score / 10.0) * 10;
  }

  /** {low, high} for a count out of a module pair of any length, scaled to the real section. */
  static int[] band(String section, int correct, int total) {
    var a = anchors(section);
    int max = questions(section);
    int raw = total <= 0 ? 0 : (int) Math.round((double) correct * max / total);
    raw = Math.max(0, Math.min(max, raw));
    int i = 0;
    while (a[i][0] < raw) i++;
    if (a[i][0] == raw) return new int[] {a[i][1], a[i][2]};
    double f = (double) (raw - a[i - 1][0]) / (a[i][0] - a[i - 1][0]);
    return new int[] {
      nearestTen(a[i - 1][1] + f * (a[i][1] - a[i - 1][1])),
      nearestTen(a[i - 1][2] + f * (a[i][2] - a[i - 1][2]))
    };
  }

  private static String percentile(String[] table, int base, int score) {
    String v = table[Math.max(0, Math.min(table.length - 1, (score - base) / 10))];
    return "1-".equals(v) ? "<1" : v;
  }

  static String sectionPercentile(String section, int score) {
    return percentile("MATH".equals(section) ? MATH_PERCENTILES : RW_PERCENTILES, 200, score);
  }

  static String totalPercentile(int score) {
    return percentile(TOTAL_PERCENTILES, 400, score);
  }

  /** Every count of both sections, for the score tables and the goal planner. */
  static Map<String, Object> tables() {
    var sections = new ArrayList<Map<String, Object>>();
    for (String key : List.of("READING_WRITING", "MATH")) {
      int max = questions(key);
      var rows = new ArrayList<Map<String, Object>>();
      for (int c = 0; c <= max; c++) {
        var b = band(key, c, max);
        rows.add(
            Map.of(
                "correct",
                c,
                "low",
                b[0],
                "high",
                b[1],
                "percentileLow",
                sectionPercentile(key, b[0]),
                "percentileHigh",
                sectionPercentile(key, b[1])));
      }
      sections.add(Map.of("section", key, "questions", max, "rows", rows));
    }
    return Map.of("sections", sections, "distribution", DISTRIBUTION, "average", AVERAGE);
  }

  private ScoreModel() {}
}
