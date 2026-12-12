package dev.satacademy.demo;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * The only browser origins allowed to call the API, with cookies. List them exactly in {@code
 * app.allowed-origins} (comma-separated, scheme + host + port). There is deliberately no wildcard:
 * with cookie logins a wildcard would let any website act as the user.
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {
  private final String[] origins;

  public CorsConfig(
      @Value("${app.allowed-origins:http://localhost:3000,http://127.0.0.1:3000}") String origins) {
    this.origins =
        java.util.Arrays.stream(origins.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .toArray(String[]::new);
  }

  @Override
  public void addCorsMappings(CorsRegistry registry) {
    registry
        .addMapping("/api/**")
        .allowedOrigins(origins)
        .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
        .allowedHeaders("Content-Type", "X-Requested-With", "Authorization")
        .exposedHeaders("X-Enc", "Retry-After", "Content-Range", "Accept-Ranges", "Content-Length")
        .allowCredentials(true)
        .maxAge(3600);
  }
}
