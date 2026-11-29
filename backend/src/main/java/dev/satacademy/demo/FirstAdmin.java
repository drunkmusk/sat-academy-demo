package dev.satacademy.demo;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@Profile("production")
@ConditionalOnProperty(name = "app.bootstrap.enabled", havingValue = "true")
class FirstAdmin implements ApplicationRunner {
  private final JdbcTemplate db;
  private final AccountRegistry accounts;
  private final String email;
  private final String password;
  private final String name;

  FirstAdmin(
      JdbcTemplate db,
      AccountRegistry accounts,
      @Value("${spring.main.web-application-type:}") String webMode,
      @Value("${app.bootstrap.admin-email:}") String email,
      @Value("${app.bootstrap.admin-password:}") String password,
      @Value("${app.bootstrap.admin-name:}") String name) {
    if (!"none".equalsIgnoreCase(webMode))
      throw new IllegalStateException("First admin bootstrap must run without a web server");
    this.db = db;
    this.accounts = accounts;
    this.email = email.strip().toLowerCase(Locale.ROOT);
    this.password = password;
    this.name = name.strip();
  }

  @Override
  @Transactional
  public void run(ApplicationArguments args) {
    if (!email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")
        || email.length() > 200
        || name.length() < 2
        || name.length() > 200
        || password.length() < 18
        || password.getBytes(StandardCharsets.UTF_8).length > 72)
      throw new IllegalStateException(
          "Set a valid owner email, name, and generated bootstrap password");
    db.execute("lock table users in exclusive mode");
    if (db.queryForObject("select count(*) from users", Integer.class) != 0)
      throw new IllegalStateException("First admin bootstrap requires an empty account table");
    accounts.addUser(email, password, name, "ADMIN,TEACHER", "EN");
    LoggerFactory.getLogger(FirstAdmin.class)
        .atInfo()
        .addKeyValue("event", "first_admin_created")
        .log("First administrator created");
  }
}
