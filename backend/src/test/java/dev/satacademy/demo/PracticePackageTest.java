package dev.satacademy.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import org.junit.jupiter.api.Test;

class PracticePackageTest {
  @Test
  void testsNamedAfterASittingArePackageTwo() {
    for (var name : List.of("Aug 2024 Real Test", "August 2024", "2025 March INT-A", "DEC-2023"))
      assertEquals(2, PracticeApi.packageOf(name, null), name);
    for (var name :
        List.of("Practice Test 87", "Sample Math Practice Test", "Marathon 2024", "Test 2024"))
      assertEquals(1, PracticeApi.packageOf(name, null), name);
  }

  @Test
  void aManifestMayNameThePackage() {
    assertEquals(1, PracticeApi.packageOf("Aug 2024", 1));
    assertThrows(RuntimeException.class, () -> PracticeApi.packageOf("Aug 2024", 3));
  }
}
