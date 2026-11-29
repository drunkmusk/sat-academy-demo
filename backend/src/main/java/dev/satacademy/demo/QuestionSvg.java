package dev.satacademy.demo;

import java.io.StringReader;
import java.util.Locale;
import java.util.Set;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;

/** Supports the drawing primitives used by question packages, with local references only. */
final class QuestionSvg {
  private static final String NAMESPACE = "http://www.w3.org/2000/svg";
  private static final Set<String> ELEMENTS =
      Set.of(
          "svg",
          "path",
          "text",
          "tspan",
          "line",
          "rect",
          "circle",
          "polyline",
          "polygon",
          "g",
          "ellipse",
          "clipPath",
          "defs",
          "title",
          "desc");
  private static final Set<String> ATTRIBUTES =
      Set.of(
          "d",
          "x",
          "y",
          "viewBox",
          "font-size",
          "font-family",
          "stroke",
          "stroke-width",
          "fill",
          "text-anchor",
          "x1",
          "y1",
          "x2",
          "y2",
          "font-style",
          "font-weight",
          "width",
          "height",
          "cx",
          "cy",
          "r",
          "transform",
          "points",
          "stroke-linecap",
          "stroke-linejoin",
          "stroke-dasharray",
          "fill-opacity",
          "stroke-opacity",
          "clip-path",
          "marker-end",
          "rx",
          "ry",
          "id",
          "opacity",
          "dx",
          "dy");

  private QuestionSvg() {}

  static boolean safe(String fragment) {
    if (fragment.isBlank() || fragment.length() > 300_000) return false;
    var factory = XMLInputFactory.newDefaultFactory();
    factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
    factory.setProperty("javax.xml.stream.isSupportingExternalEntities", false);
    try {
      var reader =
          factory.createXMLStreamReader(
              new StringReader("<svg xmlns=\"" + NAMESPACE + "\">" + fragment + "</svg>"));
      try {
        int depth = 0;
        while (reader.hasNext()) {
          switch (reader.next()) {
            case XMLStreamConstants.START_ELEMENT -> {
              if (++depth > 30
                  || !NAMESPACE.equals(reader.getNamespaceURI())
                  || !ELEMENTS.contains(reader.getLocalName())) return false;
              for (int i = 0; i < reader.getAttributeCount(); i++) {
                String name = reader.getAttributeLocalName(i);
                String value = reader.getAttributeValue(i);
                if (reader.getAttributeNamespace(i) != null || !ATTRIBUTES.contains(name))
                  return false;
                if ("clip-path".equals(name) || "marker-end".equals(name)) {
                  if (!value.matches("url\\(#[A-Za-z0-9_.-]+\\)")) return false;
                } else {
                  String lower = value.toLowerCase(Locale.ROOT);
                  if (lower.contains("url(") || lower.contains(":") || lower.contains("\\"))
                    return false;
                }
              }
            }
            case XMLStreamConstants.END_ELEMENT -> depth--;
            case XMLStreamConstants.DTD,
                XMLStreamConstants.PROCESSING_INSTRUCTION,
                XMLStreamConstants.ENTITY_REFERENCE -> {
              return false;
            }
            default -> {
              // Text, comments, and whitespace carry no drawing attributes.
            }
          }
        }
        return depth == 0;
      } finally {
        reader.close();
      }
    } catch (XMLStreamException e) {
      return false;
    }
  }
}
