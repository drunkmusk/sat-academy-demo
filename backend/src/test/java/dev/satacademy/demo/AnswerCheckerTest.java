package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class AnswerCheckerTest {

  @Test
  void multipleChoiceIgnoresCaseAndSpaces() {
    assertTrue(AnswerChecker.answersMatch(" b ", List.of("B"), false));
    assertFalse(AnswerChecker.answersMatch("C", List.of("B"), false));
  }

  @Test
  void fractionAndDecimalOfTheSameValueAreTheSameAnswer() {
    assertTrue(AnswerChecker.answersMatch("0.4", List.of("2/5"), true));
    assertTrue(AnswerChecker.answersMatch("2/5", List.of("0.4"), true));
    assertFalse(AnswerChecker.answersMatch("0.5", List.of("2/5"), true));
  }

  @Test
  void repeatingDecimalsMustFillTheAnswerSpace() {
    for (String ok : new String[] {".6666", ".6667", "0.666", "0.667", "2/3"})
      assertTrue(AnswerChecker.answersMatch(ok, List.of("2/3"), true), ok);
    assertFalse(
        AnswerChecker.answersMatch("0.67", List.of("2/3"), true),
        "0.67 does not fill the five characters");
    assertFalse(AnswerChecker.answersMatch(".66", List.of("2/3"), true));
  }

  @Test
  void typedAnswersHaveAtMostFiveCharactersSixWhenNegative() {
    assertFalse(AnswerChecker.answerTooLong("12345"));
    assertTrue(AnswerChecker.answerTooLong("123456"));
    assertFalse(AnswerChecker.answerTooLong("-1234"));
    assertFalse(AnswerChecker.answerTooLong("-12345"));
    assertTrue(AnswerChecker.answerTooLong("-123456"));
    assertTrue(AnswerChecker.answerTooLong("1.2345"), "the point counts as a character");
  }

  @Test
  void longFractionsAreOfferedAsTypeableForms() {
    List<String> forms = AnswerChecker.gridForms("203/50");
    assertFalse(forms.isEmpty());
    for (String f : forms) assertFalse(AnswerChecker.answerTooLong(f), f);
    assertEquals(List.of("3/2"), AnswerChecker.gridForms("3/2"));
  }
}
