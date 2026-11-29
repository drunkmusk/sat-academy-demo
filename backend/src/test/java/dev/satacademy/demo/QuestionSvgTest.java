package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class QuestionSvgTest {
  @Test
  void acceptsLocalDrawingAndInternalClip() {
    assertTrue(
        QuestionSvg.safe(
            "<clipPath id=\"a\"><rect width=\"30\" height=\"10\"/></clipPath>"
                + "<g clip-path=\"url(#a)\"><path d=\"M1 2L4 8\" stroke=\"#333\" marker-end=\"url(#arrow)\"/></g>"));
  }

  @Test
  void rejectsUnsupportedOrMalformedMarkup() {
    assertFalse(QuestionSvg.safe("<foreignObject/>"));
    assertFalse(QuestionSvg.safe("<path style=\"opacity:1\"/>"));
    assertFalse(QuestionSvg.safe("<path d=\"M1 2\">"));
  }
}
