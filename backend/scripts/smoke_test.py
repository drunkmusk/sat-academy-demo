"""End-to-end safety net for refactors: signs in as each role against a running backend and checks that
the main endpoints answer, that roles are enforced, and that question content is sealed.
Usage: python3 backend/scripts/smoke_test.py [http://localhost:8080]   (needs the demo accounts)"""
import http.cookiejar, json, sys, urllib.request, urllib.error
from pathlib import Path

ORIGIN = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
BASE = ORIGIN + "/api"
failures = []


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def call(self, method, path, body=None):
        req = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0 smoke", "X-Requested-With": "SATAcademy"})
        try:
            with self.opener.open(req, timeout=30) as r:
                raw = r.read()
                return r.status, (json.loads(raw) if raw[:1] in (b"{", b"[") else raw), r.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers


def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok: failures.append(name)


def login(email, password):
    c = Client()
    status, body, _ = c.call("POST", "/auth/login", {"email": email, "password": password})
    check("login " + email, status == 200)
    return c

admin, teacher, student = login("admin@demo.test", "Admin123!"), login("teacher@demo.test", "Teacher123!"), login("lilit@student.test", "Student123!")

st, bk, _ = student.call("GET", "/books")
check("student has shared demo books", st == 200 and isinstance(bk, list) and len(bk) >= 2)
for who, c in (("admin", admin), ("teacher", teacher), ("student", student)):
    check(who + " bootstrap", c.call("GET", "/bootstrap")[0] == 200)
    check(who + " question banks", c.call("GET", "/qb/banks")[0] == 200)
    check(who + " practice tests", c.call("GET", "/pt/tests")[0] == 200)
    check(who + " books", c.call("GET", "/books")[0] == 200)
    check(who + " /acc/me", c.call("GET", "/acc/me")[0] == 200)

s, boot, _ = student.call("GET", "/bootstrap")
check("student bootstrap hides other students", s == 200 and boot["students"] == [] and boot["payments"] == [])
check("student cannot record payments", student.call("POST", "/pay/4/paid", {"date": "2026-01-01", "amount": "1"})[0] == 403)
check("student cannot delete payments", student.call("DELETE", "/pay/payments/1")[0] == 403)
check("student cannot delete groups", student.call("DELETE", "/grp/1")[0] == 403)
check("student cannot read audit log", student.call("GET", "/security/events")[0] == 403)
check("admin reads audit log", admin.call("GET", "/security/events")[0] == 200)
check("anonymous session check answers 200 (signed out)", (lambda r: r[0] == 200 and r[1] == {"signedIn": False})(Client().call("GET", "/auth/session")))
status, flags, _ = student.call("GET", "/flags")
check("tour flag round trip", status == 200 and student.call("PUT", "/flags/qb-tour-v1")[0] == 200 and "qb-tour-v1" in student.call("GET", "/flags")[1])
check("anonymous is refused", Client().call("GET", "/bootstrap")[0] == 401)
try:
    urllib.request.urlopen(urllib.request.Request(BASE + "/auth/login", method="POST", data=b"{}", headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}))
    csrf_status = 200
except urllib.error.HTTPError as e:
    csrf_status = e.code
check("write without CSRF header is refused", csrf_status == 403)

s, _, h = admin.call("GET", "/qb/questions/1")
check("question content is sealed", s == 200 and h.get("X-Enc") == "1")
s, body, _ = admin.call("GET", "/qb/questions?bank=1")
check("question list is plain JSON", s == 200 and isinstance(body, list))
check("logout works", admin.call("POST", "/auth/logout")[0] == 200 and admin.call("GET", "/bootstrap")[0] == 401)


# --- access control: a student without approval must not get content through ANY endpoint ---
admin = login("admin@demo.test", "Admin123!")  # the earlier logout check ended the first admin session
mane = login("mane@student.test", "Student123!")
MANE_ID = 5  # seeded demo student
_, banks, _ = admin.call("GET", "/qb/banks")
visible = next(b for b in banks if not b.get("hidden") and b["total"] > 0)
_, qlist, _ = admin.call("GET", "/qb/questions?bank=%d" % visible["id"])
qid = qlist[0]["id"]
admin.call("POST", "/access/revoke", {"studentId": MANE_ID, "all": True})
check("locked student cannot read a question", mane.call("GET", "/qb/questions/%d" % qid)[0] == 403)
check("locked student cannot read content via /tests", mane.call("GET", "/tests/questions/%d/content" % qid)[0] == 403)
check("locked student cannot check an answer", mane.call("POST", "/tests/questions/%d/check" % qid, {"answer": "A"})[0] == 403)
check("locked student cannot list a bank", mane.call("GET", "/qb/questions?bank=%d" % visible["id"])[0] == 403)
check("locked student can request access", mane.call("POST", "/access/request", {"kind": "BANK", "refId": visible["id"]})[0] == 200)
_, reqs, _ = admin.call("GET", "/access/requests")
check("admin sees the request", any(r.get("kind") == "BANK" for r in reqs))
rid = next(r["id"] for r in reqs if r.get("kind") == "BANK")
check("admin approves", admin.call("POST", "/access/requests/%d/decide" % rid, {"approve": True})[0] == 200)
check("approved student can read the question", mane.call("GET", "/qb/questions/%d" % qid)[0] == 200)

check("only an admin can grant access directly", teacher.call("POST", "/access/grant", {"studentId": MANE_ID, "all": True})[0] == 403)
check("admin grants access directly", admin.call("POST", "/access/grant", {"studentId": MANE_ID, "all": True})[0] == 200)

# --- decisions: only an admin deletes or moves library items ---
for kind in ("books", "book-folders", "recordings"):
    check("teacher cannot delete " + kind, teacher.call("DELETE", "/%s/999999" % kind)[0] == 403)
    check("admin gets past the delete rule for " + kind, admin.call("DELETE", "/%s/999999" % kind)[0] == 404)
check("teacher cannot move a book", teacher.call("PUT", "/books/999999", {"folderId": None})[0] == 403)
check("admin gets past the move rule", admin.call("PUT", "/books/999999", {"folderId": None})[0] == 404)

# --- decisions: a teacher only learns about shares with their own students ---
_, people, _ = admin.call("GET", "/acc/users")
everyone = sorted(p["id"] for p in people if "STUDENT" in str(p.get("roles")) and "ADMIN" not in str(p.get("roles")))
_, mine, _ = teacher.call("GET", "/acc/students/active")
_, folder, _ = admin.call("POST", "/book-folders", {"name": "Smoke folder"})
fid = folder["id"]
check("admin shares a folder", admin.call("PUT", "/acc/book-folders/%d/shares" % fid, {"userIds": everyone})[0] == 200)
_, seen_by_admin, _ = admin.call("GET", "/acc/book-folders/%d/shares" % fid)
_, seen_by_teacher, _ = teacher.call("GET", "/acc/book-folders/%d/shares" % fid)
_, counts, _ = teacher.call("GET", "/acc/book-folders/share-counts")
own = {s["id"] for s in mine}
# the teacher's own list also holds inactive students, which the "active" list above leaves out
check("teacher sees only their own students' shares", own & set(seen_by_admin) <= set(seen_by_teacher) < set(seen_by_admin))
check("teacher share counts match what they see", counts.get(str(fid), 0) == len(seen_by_teacher))
check("admin deletes the folder", admin.call("DELETE", "/book-folders/%d" % fid)[0] == 200)

# --- decisions: a score needs both modules of a section, answered and submitted; it is a range ---
check("anonymous cannot read the score model", Client().call("GET", "/pt/score-model")[0] == 401)
_, model, _ = student.call("GET", "/pt/score-model")
check("score model lists every count", [len(s["rows"]) for s in model["sections"]] == [55, 45])
# the first question seeded: the only one on a clean checkout, the first of the test bank where that is installed
_, bank_list, _ = admin.call("GET", "/qb/questions")
first = min(q["id"] for q in bank_list)
external = None
# the licensed test bank is not in git; where it is installed its first question stands in for the demo one
bank = Path(__file__).parents[1] / "src/main/resources/testbank/collegeboard-official/manifest.json"
candidates = ["demo-math-1"] + ([json.loads(bank.read_text())["questions"][0]["externalId"]] if bank.exists() else [])
for candidate in candidates:
    modules = [{"section": sec, "name": "M%d" % i, "durationSeconds": 600, "externalIds": [candidate]}
               for i, sec in enumerate(["READING_WRITING", "READING_WRITING", "MATH", "MATH"])]
    status, made, _ = admin.call("POST", "/pt/tests", {"name": "Smoke score test", "modules": modules})
    if status == 200:
        external = candidate
        break
if external:
    tid = made["id"]
    _, tests, _ = admin.call("GET", "/pt/tests")
    rows = tests if isinstance(tests, list) else tests.get("tests", [])
    module_ids = [m["id"] for t in rows if t["id"] == tid for m in t["modules"]]
    lilit_id = next(p["id"] for p in people if p["email"] == "lilit@student.test")
    student.call("POST", "/access/request", {"kind": "TEST", "refId": tid})
    _, reqs, _ = admin.call("GET", "/access/requests")
    for r in reqs:
        if r.get("kind") == "TEST" and r.get("studentId", lilit_id) == lilit_id and r.get("status", "PENDING") == "PENDING":
            admin.call("POST", "/access/requests/%d/decide" % r["id"], {"approve": True})
    status, attempt, _ = student.call("POST", "/pt/attempts", {"testId": tid, "mode": "UNTIMED"})
    check("student starts the approved test", status == 200)
    aid = attempt["id"]
    student.call("POST", "/pt/attempts/%d/begin" % aid, {})
    for i, mid in enumerate(module_ids):
        student.call("PUT", "/pt/attempts/%d/answers" % aid, {"questionId": first, "answer": "5"})
        check("module %d submits" % (i + 1), student.call("POST", "/pt/attempts/%d/submit" % aid, {"moduleId": mid})[0] == 200)
        student.call("POST", "/pt/attempts/%d/continue" % aid, {})
        student.call("POST", "/pt/attempts/%d/begin" % aid, {})
    status, _, h = student.call("GET", "/pt/attempts/%d/results" % aid)
    check("results are sealed", status == 200 and h.get("X-Enc") == "1")
    _, attempts, _ = admin.call("GET", "/pt/attempts")
    done = next(a for a in attempts if a["id"] == aid)
    check("all four modules are submitted", done["status"] == "COMPLETED" and [m["submitted"] for m in done["modules"]] == [True] * 4)
else:
    print("SKIP score flow: no known seeded question")

print("\n%d failure(s)" % len(failures)); sys.exit(1 if failures else 0)
