package dev.satacademy.demo;

import java.util.Objects;
import org.springframework.jdbc.core.ArgumentPreparedStatementSetter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;

final class JdbcInserts {
  private JdbcInserts() {}

  static long id(JdbcTemplate db, String sql, Object... arguments) {
    var key = new GeneratedKeyHolder();
    db.update(
        connection -> {
          String column =
              "PostgreSQL".equals(connection.getMetaData().getDatabaseProductName()) ? "id" : "ID";
          var statement = connection.prepareStatement(sql, new String[] {column});
          new ArgumentPreparedStatementSetter(arguments).setValues(statement);
          return statement;
        },
        key);
    return Objects.requireNonNull(key.getKey(), "Insert did not return its id").longValue();
  }
}
