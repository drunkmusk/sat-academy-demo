package dev.satacademy.demo;

import java.net.URI;
import java.nio.file.Files;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;

/** Reject unsafe overrides before a production application can accept requests. */
@Configuration(proxyBeanMethods = false)
@Profile("production")
class ProductionSettings {
  ProductionSettings(Environment environment) {
    require(environment, "spring.datasource.url", value -> value.startsWith("jdbc:postgresql://"));
    // A public portfolio demo has known demo accounts on purpose. Everything else stays strict.
    // Never set APP_DEMO_HOSTED on a deployment that holds real people's data.
    boolean demoHosted = environment.getProperty("app.demo-hosted", Boolean.class, false);
    if (!demoHosted) {
      require(environment, "app.demo-seed.enabled", "false"::equals);
      require(environment, "app.demo-data", "false"::equals);
    }
    require(environment, "app.allow-bearer", "false"::equals);
    require(environment, "app.cookie-secure", "true"::equals);
    require(environment, "app.cookie-samesite", "Lax"::equals);
    require(environment, "app.public-mode", "true"::equals);
    require(environment, "app.mail.test-mode", "false"::equals);
    require(environment, "app.mail.resend-key", value -> !value.isBlank());
    require(environment, "app.mail.from", value -> !value.isBlank());
    require(environment, "app.push.allow-local-endpoints", "false"::equals);
    require(environment, "spring.flyway.baseline-on-migrate", "false"::equals);
    require(environment, "app.origin-secret", value -> value.length() >= 32);
    require(environment, "app.otp-key", value -> value.length() >= 32);
    require(environment, "app.public-url", ProductionSettings::isHttpsOrigin);
    require(
        environment,
        "app.allowed-origins",
        value -> value.equals(environment.getProperty("app.public-url")));
    if (!environment.getProperty("app.features.tests-only", Boolean.class, false)) {
      require(environment, "app.card-key", value -> value.length() >= 32);
      if (!Files.isWritable(Uploads.DIR))
        throw new IllegalStateException("The uploads folder must be writable");
    }
  }

  private static void require(
      Environment environment, String key, java.util.function.Predicate<String> valid) {
    if (!valid.test(environment.getProperty(key, ""))) {
      throw new IllegalStateException("Set a valid production value for " + key);
    }
  }

  private static boolean isHttpsOrigin(String value) {
    try {
      URI uri = URI.create(value);
      return "https".equals(uri.getScheme())
          && uri.getHost() != null
          && uri.getRawUserInfo() == null
          && uri.getRawQuery() == null
          && uri.getRawFragment() == null
          && uri.getRawPath().isEmpty();
    } catch (IllegalArgumentException e) {
      return false;
    }
  }
}
