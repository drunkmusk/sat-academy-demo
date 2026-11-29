package dev.satacademy.demo;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * What each person wants to be told about, per kind of event and per channel. Pop-ups, the
 * unseen-message email and (later) phone push all ask this class first. Anything not set yet is ON.
 */
@RestController
@RequestMapping("/api/notify")
public class NotificationPrefs {
  /** type, label, description, who receives it (S = students, T = teachers and admins) */
  private static final List<String[]> TYPES =
      List.of(
          new String[] {
            "MESSAGE",
            "Messages",
            "Chat messages, stickers, files and books from teachers and classmates in your groups",
            "ST"
          },
          new String[] {"ASSIGNMENT", "New assignments", "A teacher gives you homework", "S"},
          new String[] {
            "DONE", "Assignment marked done", "A student says they finished an assignment", "T"
          },
          new String[] {
            "RESULT", "Practice test results", "A student finishes a practice test", "T"
          });

  private final JdbcTemplate db;
  private final AuthService auth;

  public NotificationPrefs(JdbcTemplate db, AuthService auth) {
    this.db = db;
    this.auth = auth;
  }

  /** The notification type of a chat message kind. */
  public static String typeOf(String kind) {
    return "HW".equals(kind)
        ? "ASSIGNMENT"
        : "DONE".equals(kind) ? "DONE" : "RESULT".equals(kind) ? "RESULT" : "MESSAGE";
  }

  /** Does this person want this type on this channel (IN_APP, EMAIL, PUSH)? */
  public boolean wants(long userId, String type, String channel) {
    var r =
        db.queryForList(
            "select in_app,email,push from notification_prefs where user_id=? and ntype=?",
            userId,
            type);
    if (r.isEmpty()) return true;
    String col = "IN_APP".equals(channel) ? "IN_APP" : "EMAIL".equals(channel) ? "EMAIL" : "PUSH";
    return !Boolean.FALSE.equals(r.get(0).get(col));
  }

  /** Types switched off for a channel, for filtering in bulk. */
  public Set<String> disabled(long userId, String channel) {
    String col = "IN_APP".equals(channel) ? "in_app" : "EMAIL".equals(channel) ? "email" : "push";
    var out = new HashSet<String>();
    for (var r :
        db.queryForList(
            "select ntype from notification_prefs where user_id=? and " + col + "=false", userId))
      out.add(r.get("NTYPE").toString());
    return out;
  }

  @GetMapping("/prefs")
  Map<String, Object> get(@RequestHeader(value = "Authorization", required = false) String a) {
    var u = auth.require(a);
    long me = ((Number) u.get("id")).longValue();
    boolean student = ((List<?>) u.get("roles")).contains("STUDENT");
    var list = new ArrayList<Map<String, Object>>();
    for (var t : TYPES) {
      if (!t[3].contains(student ? "S" : "T")) continue;
      var m = new LinkedHashMap<String, Object>();
      m.put("type", t[0]);
      m.put("label", t[1]);
      m.put("description", t[2]);
      m.put("inApp", wants(me, t[0], "IN_APP"));
      m.put("email", wants(me, t[0], "EMAIL"));
      m.put("push", wants(me, t[0], "PUSH"));
      list.add(m);
    }
    return Map.of("prefs", list, "pushAvailable", true);
  }

  @PutMapping("/prefs")
  Map<String, Object> put(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = auth.require(a);
    long me = ((Number) u.get("id")).longValue();
    Set<String> known = new HashSet<>();
    for (var t : TYPES) known.add(t[0]);
    if (!(in.get("prefs") instanceof List<?> l))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nothing to save");
    for (Object o : l) {
      if (!(o instanceof Map<?, ?> m)) continue;
      String type = String.valueOf(m.get("type"));
      if (!known.contains(type)) continue;
      JdbcUpsert.write(
          db,
          "notification_prefs(user_id,ntype,in_app,email,push)",
          "user_id,ntype",
          "?,?,?,?,?",
          me,
          type,
          !Boolean.FALSE.equals(m.get("inApp")),
          !Boolean.FALSE.equals(m.get("email")),
          !Boolean.FALSE.equals(m.get("push")));
    }
    return get(a);
  }
}
