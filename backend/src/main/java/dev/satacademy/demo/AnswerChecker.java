package dev.satacademy.demo;

import com.fasterxml.jackson.databind.*;
import java.math.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Decides whether a typed or chosen answer is right, and enforces the answer-length rule. Pure
 * logic, no database.
 */
public final class AnswerChecker {
  private AnswerChecker() {}

  /**
   * Text answers must match a choice. Number answers: a fraction and a decimal of the same value
   * are the same answer (2/5 = 0.4). A decimal that cannot be exact must fill the whole answer
   * space (5 characters, 6 if negative) and be the true value rounded or cut at its last digit: 2/3
   * = .6666 = .6667 = 0.666 = 0.667, but 0.67 is not enough.
   */
  /**
   * Typed (grid-in) answers have at most 5 characters, 6 when negative. The point and the slash
   * count as characters.
   */
  static boolean answerTooLong(String a) {
    String t = a == null ? "" : a.trim();
    return t.length() > (t.startsWith("-") ? 6 : 5);
  }

  /**
   * The forms of one typed answer that a student can actually enter. An answer that already fits is
   * kept as it is; a longer one (203/50) becomes its decimal when that fits (4.06), otherwise the
   * decimal rounded and cut to fill the space (2/3 -> .6667, .6666, 0.667, 0.666).
   */
  static List<String> gridForms(String part) {
    String t = part.trim().replace(" ", "");
    if (t.isEmpty()) return List.of();
    if (!answerTooLong(t)) return List.of(t);
    var out = new LinkedHashSet<String>();
    try {
      BigDecimal v = parseNumber(t);
      boolean neg = v.signum() < 0;
      int lim = neg ? 6 : 5;
      BigDecimal ab = v.abs();
      for (int d = 0; d <= lim; d++) {
        for (var mode :
            new java.math.RoundingMode[] {
              java.math.RoundingMode.HALF_UP, java.math.RoundingMode.DOWN
            }) {
          String s = ab.setScale(d, mode).toPlainString();
          if (d > 0 && !s.contains(".")) continue;
          if (d > 0 && s.startsWith("0.") && (neg ? 1 : 0) + s.length() > lim) s = s.substring(1);
          s = (neg ? "-" : "") + s;
          if (s.length() == lim || (s.length() < lim && new BigDecimal(s).compareTo(v) == 0))
            out.add(s);
        }
      }
    } catch (Exception ignored) {
    }
    return new ArrayList<>(out);
  }

  static void requireShortAnswer(String a) {
    if (answerTooLong(a))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "Answers have at most 5 characters (6 if negative)");
  }

  static boolean answersMatch(String answer, List<String> accepted, boolean numeric) {
    if (!numeric) return accepted.stream().anyMatch(a -> a.equalsIgnoreCase(answer.trim()));
    try {
      BigDecimal actual = parseNumber(answer);
      boolean decimalForm = !answer.contains("/");
      BigDecimal tiny = new BigDecimal("0.000000001");
      for (String acceptedAnswer : accepted) {
        BigDecimal key = parseNumber(acceptedAnswer);
        if (actual.subtract(key).abs().compareTo(tiny) <= 0) return true;
        if (decimalForm && answer.trim().length() == (answer.trim().startsWith("-") ? 6 : 5)) {
          int d = Math.max(0, actual.scale());
          if (actual.compareTo(key.setScale(d, java.math.RoundingMode.HALF_UP)) == 0
              || actual.compareTo(key.setScale(d, java.math.RoundingMode.DOWN)) == 0) return true;
        }
      }
    } catch (Exception ignored) {
    }
    return false;
  }

  private static BigDecimal parseNumber(String value) {
    String cleaned = value.trim().replace(" ", "");
    if (cleaned.contains("/")) {
      String[] parts = cleaned.split("/", 2);
      return new BigDecimal(parts[0]).divide(new BigDecimal(parts[1]), MathContext.DECIMAL64);
    }
    return new BigDecimal(cleaned);
  }
}
