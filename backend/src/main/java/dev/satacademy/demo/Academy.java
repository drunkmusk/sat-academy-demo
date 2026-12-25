package dev.satacademy.demo;

import java.time.LocalDate;
import java.time.ZoneId;

/** The academy's own calendar: "today" is the day in Yerevan, wherever the server runs. */
final class Academy {
  static final ZoneId ZONE = ZoneId.of("Asia/Yerevan");

  static LocalDate today() {
    return LocalDate.now(ZONE);
  }

  private Academy() {}
}
