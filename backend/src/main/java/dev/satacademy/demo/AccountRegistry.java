package dev.satacademy.demo;

import java.util.Objects;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Creates users, chat rooms and room memberships. Shared by the demo seed and the "invite student"
 * action.
 */
@Component
public class AccountRegistry {
  private final JdbcTemplate db;
  private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();

  public AccountRegistry(JdbcTemplate db) {
    this.db = db;
  }

  void addUser(String email, String password, String name, String roles, String language) {
    db.update(
        "insert into users(email,password_hash,name,roles,language) values(?,?,?,?,?)",
        email,
        passwords.encode(password),
        name,
        roles,
        language);
  }

  long addChat(String name, String type, String creator) {
    db.update("insert into chats(name,chat_type,created_by) values(?,?,?)", name, type, creator);
    return Objects.requireNonNull(
        db.queryForObject("select id from chats where name=?", Long.class, name));
  }

  void addMember(long chatId, String name) {
    JdbcUpsert.write(
        db, "chat_members(chat_id,member_name)", "chat_id,member_name", "?,?", chatId, name);
  }
}
