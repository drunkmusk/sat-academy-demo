package dev.satacademy.demo;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Student groups. A teacher manages groups of their own students; an admin manages any group. Used
 * by People, Assignments and Messages.
 */
@RestController
@RequestMapping("/api/grp")
public class GroupsApi {
  private final JdbcTemplate db;
  private final AuthService auth;
  private final AccountsApi accounts;

  public GroupsApi(JdbcTemplate db, AuthService auth, AccountsApi accounts) {
    this.db = db;
    this.auth = auth;
    this.accounts = accounts;
  }

  private long uid(Map<String, Object> u) {
    return ((Number) u.get("id")).longValue();
  }

  private boolean admin(Map<String, Object> u) {
    return ((List<?>) u.get("roles")).contains("ADMIN");
  }

  private ResponseStatusException bad(String m) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, m);
  }

  private ResponseStatusException forbid(String m) {
    return new ResponseStatusException(HttpStatus.FORBIDDEN, m);
  }

  private Map<String, Object> staff(String a) {
    accounts.ensureSeed();
    accounts.seedGroups();
    var u = auth.require(a);
    if (!admin(u) && !((List<?>) u.get("roles")).contains("TEACHER"))
      throw forbid("Only teachers and admins can manage groups");
    return u;
  }

  private boolean teaches(long t, long s) {
    Integer n =
        db.queryForObject(
            "select count(*) from teacher_students where teacher_id=? and student_id=?",
            Integer.class,
            t,
            s);
    return n != null && n > 0;
  }

  /**
   * Members shown for a group: everyone for an admin, only the viewer's own students for a teacher.
   */
  private List<Map<String, Object>> members(long gid, Map<String, Object> viewer) {
    var out = new ArrayList<Map<String, Object>>();
    for (var m :
        db.queryForList(
            "select u.id,u.name,u.status from grp_members gm join users u on u.id=gm.user_id where gm.group_id=? order by u.name",
            gid)) {
      long id = ((Number) m.get("ID")).longValue();
      if (!admin(viewer) && !teaches(uid(viewer), id)) continue;
      out.add(Map.of("id", id, "name", m.get("NAME"), "active", "ACTIVE".equals(m.get("STATUS"))));
    }
    return out;
  }

  private Map<String, Object> shape(Map<String, Object> g, Map<String, Object> viewer) {
    long id = ((Number) g.get("ID")).longValue();
    var m = new LinkedHashMap<String, Object>();
    var mem = members(id, viewer);
    long owner = ((Number) g.get("OWNER_ID")).longValue();
    var o = db.queryForList("select name from users where id=?", owner);
    m.put("id", id);
    m.put("name", g.get("NAME"));
    m.put("ownerId", owner);
    m.put("ownerName", o.isEmpty() ? "" : o.get(0).get("NAME"));
    m.put("members", mem);
    m.put("count", mem.size());
    m.put("canEdit", admin(viewer) || owner == uid(viewer));
    return m;
  }

  @GetMapping
  List<Map<String, Object>> list(
      @RequestHeader(value = "Authorization", required = false) String a) {
    var u = staff(a);
    var out = new ArrayList<Map<String, Object>>();
    for (var g :
        admin(u)
            ? db.queryForList("select * from grp order by name")
            : db.queryForList("select * from grp where owner_id=? order by name", uid(u)))
      out.add(shape(g, u));
    return out;
  }

  private String cleanName(Object o, Long self) {
    String n = o == null ? "" : o.toString().trim();
    if (n.length() < 2) throw bad("Give the group a name (at least 2 letters)");
    if (n.length() > 80) throw bad("The group name is too long");
    Integer dup =
        self == null
            ? db.queryForObject(
                "select count(*) from grp where lower(name)=lower(?)", Integer.class, n)
            : db.queryForObject(
                "select count(*) from grp where lower(name)=lower(?) and id<>?",
                Integer.class,
                n,
                self);
    if (dup != null && dup > 0) throw bad("A group named “" + n + "” already exists");
    return n;
  }

  private Set<Long> ids(Object o) {
    var s = new LinkedHashSet<Long>();
    if (o instanceof List<?> l) for (Object x : l) s.add(((Number) x).longValue());
    return s;
  }

  private void checkMembers(Map<String, Object> u, Set<Long> want) {
    for (long id : want) {
      var r = db.queryForList("select roles,status,name from users where id=?", id);
      if (r.isEmpty() || !"STUDENT".equals(r.get(0).get("ROLES")))
        throw bad("Groups can only contain students");
      if (!"ACTIVE".equals(r.get(0).get("STATUS")))
        throw bad(r.get(0).get("NAME") + " is inactive");
      if (!admin(u) && !teaches(uid(u), id)) throw forbid("You can only add your own students");
    }
  }

  /**
   * Replaces the members the viewer is allowed to manage, leaving members of other teachers and
   * inactive students (whom the screen cannot list) untouched.
   */
  private void setMembers(Map<String, Object> u, long gid, Set<Long> want) {
    for (var m :
        db.queryForList(
            "select m.user_id from grp_members m join users x on x.id=m.user_id where m.group_id=? and x.status='ACTIVE'",
            gid)) {
      long id = ((Number) m.get("USER_ID")).longValue();
      if (!want.contains(id) && (admin(u) || teaches(uid(u), id)))
        db.update("delete from grp_members where group_id=? and user_id=?", gid, id);
    }
    for (long id : want)
      JdbcUpsert.write(db, "grp_members(group_id,user_id)", "group_id,user_id", "?,?", gid, id);
  }

  @Transactional
  @PostMapping
  Map<String, Object> create(
      @RequestHeader(value = "Authorization", required = false) String a,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    String name = cleanName(in.get("name"), null);
    var want = ids(in.get("memberIds"));
    checkMembers(u, want);
    db.update("insert into grp(name,owner_id) values(?,?)", name, uid(u));
    long id = db.queryForObject("select max(id) from grp", Long.class);
    setMembers(u, id, want);
    return shape(db.queryForList("select * from grp where id=?", id).get(0), u);
  }

  private Map<String, Object> editable(Map<String, Object> u, long id) {
    var r = db.queryForList("select * from grp where id=?", id);
    if (r.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Group not found");
    if (!admin(u) && ((Number) r.get(0).get("OWNER_ID")).longValue() != uid(u))
      throw forbid("Only the group's owner or an admin can change it");
    return r.get(0);
  }

  @Transactional
  @PutMapping("/{id}")
  Map<String, Object> update(
      @RequestHeader(value = "Authorization", required = false) String a,
      @PathVariable long id,
      @RequestBody Map<String, Object> in) {
    var u = staff(a);
    editable(u, id);
    String name = cleanName(in.get("name"), id);
    var want = ids(in.get("memberIds"));
    checkMembers(u, want);
    db.update("update grp set name=? where id=?", name, id);
    setMembers(u, id, want);
    return shape(db.queryForList("select * from grp where id=?", id).get(0), u);
  }

  @Transactional
  @DeleteMapping("/{id}")
  Map<String, Object> delete(
      @RequestHeader(value = "Authorization", required = false) String a, @PathVariable long id) {
    var u = staff(a);
    editable(u, id);
    db.update("delete from grp_members where group_id=?", id);
    db.update("delete from grp where id=?", id);
    return Map.of("deleted", true);
  }
}
