package dev.satacademy.demo;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;

/**
 * Builds one PDF out of the screenshots students sent in a questions session: one question per A4
 * page, numbered, in the order they were sent. Written by hand (no library): every picture is
 * stored as a JPEG, which PDF embeds as it is.
 */
final class QuestionsPdf {
  private QuestionsPdf() {}

  /** One screenshot and the line printed above it on its page. */
  record Shot(Path file, String caption) {}

  private static final int W = 595, H = 842, MARGIN = 36, HEADER = 34;

  /** Returns the finished PDF. Pictures that cannot be read get a page that says so. */
  static byte[] build(String title, List<Shot> shots) throws IOException {
    var out = new ByteArrayOutputStream();
    var offsets = new ArrayList<Integer>();
    write(out, "%PDF-1.4\n%âãÏÓ\n");

    // Object numbers: 1 catalog, 2 page tree, 3 font, then three per page (page, content, image).
    int pages = Math.max(1, shots.size());
    var kids = new StringBuilder();
    for (int i = 0; i < pages; i++) kids.append(4 + i * 3).append(" 0 R ");

    object(out, offsets, 1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(
        out,
        offsets,
        2,
        "<< /Type /Pages /Count " + pages + " /Kids [" + kids.toString().trim() + "] >>");
    object(out, offsets, 3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

    for (int i = 0; i < pages; i++) {
      int page = 4 + i * 3, content = page + 1, image = page + 2;
      Shot shot = shots.isEmpty() ? null : shots.get(i);
      byte[] jpeg = shot == null ? null : toJpeg(shot.file());
      int[] size = jpeg == null ? null : jpegSize(jpeg);
      String caption = ascii(shot == null ? title : (i + 1) + ". " + shot.caption());

      var draw = new StringBuilder();
      draw.append("BT /F1 12 Tf ")
          .append(MARGIN)
          .append(' ')
          .append(H - MARGIN - 8)
          .append(" Td (");
      draw.append(escape(caption)).append(") Tj ET\n");
      if (jpeg != null && size != null) {
        double maxW = W - 2.0 * MARGIN, maxH = H - 2.0 * MARGIN - HEADER;
        double scale = Math.min(Math.min(maxW / size[0], maxH / size[1]), 2.0);
        double w = size[0] * scale, h = size[1] * scale;
        double x = (W - w) / 2, y = H - MARGIN - HEADER - h;
        draw.append(
            String.format(
                java.util.Locale.ROOT, "q %.2f 0 0 %.2f %.2f %.2f cm /Im1 Do Q\n", w, h, x, y));
      } else if (shot != null) {
        draw.append("BT /F1 11 Tf ")
            .append(MARGIN)
            .append(' ')
            .append(H / 2)
            .append(" Td (This screenshot could not be converted.) Tj ET\n");
      }
      object(
          out,
          offsets,
          page,
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "
              + W
              + " "
              + H
              + "] /Resources << /Font << /F1 3 0 R >>"
              + (jpeg != null ? " /XObject << /Im1 " + image + " 0 R >>" : "")
              + " >> /Contents "
              + content
              + " 0 R >>");
      stream(out, offsets, content, "<< ", draw.toString().getBytes(StandardCharsets.ISO_8859_1));
      if (jpeg != null && size != null)
        stream(
            out,
            offsets,
            image,
            "<< /Type /XObject /Subtype /Image /Width "
                + size[0]
                + " /Height "
                + size[1]
                + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ",
            jpeg);
      else object(out, offsets, image, "<< >>");
    }

    int xref = out.size();
    int count = offsets.size() + 1;
    write(out, "xref\n0 " + count + "\n0000000000 65535 f \n");
    for (int off : offsets) write(out, String.format("%010d 00000 n \n", off));
    write(out, "trailer\n<< /Size " + count + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return out.toByteArray();
  }

  private static void write(ByteArrayOutputStream out, String s) {
    out.writeBytes(s.getBytes(StandardCharsets.ISO_8859_1));
  }

  /** Object numbers are written in order; offsets[i] belongs to object i+1. */
  private static void object(ByteArrayOutputStream out, List<Integer> offsets, int n, String body) {
    while (offsets.size() < n - 1) offsets.add(0);
    if (offsets.size() == n - 1) offsets.add(out.size());
    write(out, n + " 0 obj\n" + body + "\nendobj\n");
  }

  private static void stream(
      ByteArrayOutputStream out, List<Integer> offsets, int n, String dictStart, byte[] data) {
    while (offsets.size() < n - 1) offsets.add(0);
    if (offsets.size() == n - 1) offsets.add(out.size());
    write(out, n + " 0 obj\n" + dictStart + "/Length " + data.length + " >>\nstream\n");
    out.writeBytes(data);
    write(out, "\nendstream\nendobj\n");
  }

  /** Decodes any readable picture and re-encodes it as a plain JPEG on a white background. */
  private static byte[] toJpeg(Path file) {
    try {
      BufferedImage src = ImageIO.read(Files.newInputStream(file));
      if (src == null) return null;
      int w = src.getWidth(), h = src.getHeight();
      // Very large screenshots are scaled down: the page cannot show more than this anyway.
      double f = Math.min(1.0, 2200.0 / Math.max(w, h));
      int nw = Math.max(1, (int) Math.round(w * f)), nh = Math.max(1, (int) Math.round(h * f));
      BufferedImage rgb = new BufferedImage(nw, nh, BufferedImage.TYPE_INT_RGB);
      Graphics2D g = rgb.createGraphics();
      g.setColor(Color.WHITE);
      g.fillRect(0, 0, nw, nh);
      g.setRenderingHint(
          RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
      g.drawImage(src, 0, 0, nw, nh, null);
      g.dispose();
      ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
      ImageWriteParam p = writer.getDefaultWriteParam();
      p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
      p.setCompressionQuality(0.88f);
      var bytes = new ByteArrayOutputStream();
      try (var ios = ImageIO.createImageOutputStream(bytes)) {
        writer.setOutput(ios);
        writer.write(null, new IIOImage(rgb, null, null), p);
      } finally {
        writer.dispose();
      }
      return bytes.toByteArray();
    } catch (Exception | Error e) {
      return null;
    }
  }

  /** Width and height from a JPEG's start-of-frame marker. */
  private static int[] jpegSize(byte[] b) {
    int i = 2;
    while (i + 9 < b.length) {
      if ((b[i] & 0xFF) != 0xFF) {
        i++;
        continue;
      }
      int marker = b[i + 1] & 0xFF;
      if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC)
        return new int[] {
          ((b[i + 7] & 0xFF) << 8) | (b[i + 8] & 0xFF), ((b[i + 5] & 0xFF) << 8) | (b[i + 6] & 0xFF)
        };
      i += 2 + (((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF));
    }
    return null;
  }

  /** The built-in PDF font only covers Latin letters; anything else becomes a question mark. */
  private static String ascii(String s) {
    var sb = new StringBuilder();
    for (char c : s.toCharArray()) sb.append(c >= 32 && c < 127 ? c : '?');
    return sb.toString();
  }

  private static String escape(String s) {
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)");
  }
}
