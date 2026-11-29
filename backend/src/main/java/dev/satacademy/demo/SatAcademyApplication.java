package dev.satacademy.demo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class SatAcademyApplication {
  public static void main(String[] args) {
    var context = SpringApplication.run(SatAcademyApplication.class, args);
    if ("true".equals(context.getEnvironment().getProperty("app.bootstrap.enabled")))
      context.close();
  }
}
