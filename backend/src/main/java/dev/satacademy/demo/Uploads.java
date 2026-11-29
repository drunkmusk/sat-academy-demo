package dev.satacademy.demo;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** Where uploaded files and book PDFs are kept on disk. */
final class Uploads {
  static final Path DIR = Path.of("local-data", "uploads");

  static {
    try {
      Files.createDirectories(DIR);
    } catch (IOException e) {
      throw new IllegalStateException("Cannot create the uploads folder", e);
    }
  }

  private Uploads() {}
}
