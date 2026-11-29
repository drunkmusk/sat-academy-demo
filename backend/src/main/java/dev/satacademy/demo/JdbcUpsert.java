package dev.satacademy.demo;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.ArgumentPreparedStatementSetter;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;

/** Uses the same conflict keys for PostgreSQL production and existing local H2 databases. */
final class JdbcUpsert {
  private JdbcUpsert() {}

  /** Table, columns, keys and values are SQL literals from the caller. Bind all request data. */
  static int write(JdbcTemplate db, String target, String keys, String values, Object... args) {
    return db.execute(
        (ConnectionCallback<Integer>)
            connection -> {
              String sql;
              if ("PostgreSQL".equals(connection.getMetaData().getDatabaseProductName())) {
                Set<String> conflicts = Set.copyOf(Arrays.asList(keys.split("\\s*,\\s*")));
                String changes =
                    Arrays.stream(
                            target
                                .substring(target.indexOf('(') + 1, target.length() - 1)
                                .split("\\s*,\\s*"))
                        .filter(column -> !conflicts.contains(column))
                        .map(column -> column + "=excluded." + column)
                        .collect(Collectors.joining(","));
                sql =
                    "insert into "
                        + target
                        + " values("
                        + values
                        + ") on conflict ("
                        + keys
                        + ") "
                        + (changes.isEmpty() ? "do nothing" : "do update set " + changes);
              } else {
                sql = "merge into " + target + " key(" + keys + ") values(" + values + ")";
              }
              try (var statement = connection.prepareStatement(sql)) {
                new ArgumentPreparedStatementSetter(args).setValues(statement);
                return statement.executeUpdate();
              }
            });
  }
}
