"""Exercise content publication and exam recovery through real local HTTP requests."""

from contextlib import contextmanager
import http.cookiejar
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

RELEASE_KEY = "local-integration-release-key-only"
PORT = int(os.environ.get("SAT_TEST_PORT", "48739"))
ORIGIN = f"http://127.0.0.1:{PORT}"

DECODE = """
const crypto = require("node:crypto");
const v = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const content = Buffer.from(v.ct, "base64");
const cipher = crypto.createDecipheriv("aes-256-gcm", Buffer.from(v.key, "base64"), Buffer.from(v.iv, "base64"));
cipher.setAAD(Buffer.from(v.path));
cipher.setAuthTag(content.subarray(-16));
process.stdout.write(Buffer.concat([cipher.update(content.subarray(0, -16)), cipher.final()]));
"""


class Client:
    def __init__(self):
        self.client = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
        )

    def request(self, method, path, body=None, expected=200, headers=None):
        request = urllib.request.Request(
            ORIGIN + "/api" + path, method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 integration",
                "X-Requested-With": "SATAcademy",
                **(headers or {}),
            },
        )
        try:
            with self.client.open(request, timeout=8) as response:
                status, response_headers, content = response.status, response.headers, response.read()
        except urllib.error.HTTPError as failure:
            status, response_headers, content = failure.code, failure.headers, failure.read()
        assert status == expected, f"{method} {path}: expected HTTP {expected}, got {status}"
        decoded = json.loads(content) if content else None
        if response_headers.get("X-Enc") == "1":
            key = self.request("GET", "/auth/payload-key")["key"]
            raw = subprocess.check_output(
                ["node", "-e", DECODE],
                input=json.dumps({**decoded, "key": key, "path": "/api" + path.split("?", 1)[0]}).encode(),
            )
            decoded = json.loads(raw)
        return decoded

    def login(self, email, password):
        result = self.request("POST", "/auth/login", {"email": email, "password": password})
        assert result["token"] == "session"
        return result["user"]["id"]


@contextmanager
def backend(jar, workspace, label):
    environment = {
        **os.environ,
        "APP_ALLOW_BEARER": "false",
        "APP_CONTENT_RELEASE_KEY": RELEASE_KEY,
        "PORT": str(PORT),
    }
    with (workspace / (label + ".log")).open("wb") as output:
        process = subprocess.Popen(
            ["java", "-jar", str(jar), "--server.address=127.0.0.1"],
            cwd=workspace, env=environment, stdout=output, stderr=subprocess.STDOUT,
        )
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError("Local backend exited during startup")
                try:
                    with urllib.request.urlopen(ORIGIN + "/health/ready", timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.25)
            else:
                raise RuntimeError("Local backend did not become ready")
            yield
        except Exception:
            output.flush()
            print((workspace / (label + ".log")).read_text()[-6000:], file=sys.stderr)
            raise
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    jar = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory(prefix="sat-progress-") as temp:
        workspace = Path(temp)
        with backend(jar, workspace, "before"):
            if "--smoke" in sys.argv:
                script = Path(__file__).with_name("smoke_test.py")
                original_args = sys.argv
                try:
                    sys.argv = [str(script), ORIGIN]
                    try:
                        runpy.run_path(str(script), run_name="__main__")
                    except SystemExit as result:
                        if result.code not in (None, 0):
                            raise
                finally:
                    sys.argv = original_args
            admin = Client()
            admin.login("admin@demo.test", "Admin123!")
            teacher = Client()
            teacher.login("teacher@demo.test", "Teacher123!")
            student = Client()
            student_id = student.login("lilit@student.test", "Student123!")
            teacher.request("GET", f"/qb/students/{student_id}/stats", expected=403)
            teacher.request("POST", "/qb/banks/1/reset", {"studentIds": [student_id]}, expected=403)
            assert teacher.request("GET", "/bootstrap")["students"] == []
            Client().request("POST", "/log/client", {"event": "script_error"}, expected=401)
            student.request("POST", "/log/client", {"event": "script_error"})

            manifest = {
                "release": "recovery-test-v1",
                "bank": {"name": "A synthetic test for recovery"},
                "questions": [{
                    "externalId": "recovery-test-v1-1", "domain": "Algebra", "skill": "Linear equations",
                    "difficulty": "Easy", "correct": "5", "stem": [{"p": [{"t": "Solve x+2=7."}]}],
                    "rationale": [[{"t": "Subtract two from both sides."}]],
                }],
                "test": {
                    "name": "Synthetic practice test",
                    "modules": [{
                        "name": "Module 1", "section": "MATH", "durationSeconds": 600,
                        "externalIds": ["recovery-test-v1-1"],
                    }],
                },
            }
            request_headers = {"X-SAT-Release-Key": RELEASE_KEY}
            # The demo school already has its sample tests: validating must not add one.
            tests_before = sorted(t["id"] for t in admin.request("GET", "/pt/tests"))
            Client().request("POST", "/ops/content", manifest, expected=404)
            assert Client().request("POST", "/ops/content", manifest, headers=request_headers)["validated"]
            assert not any(t["name"] == manifest["test"]["name"] for t in admin.request("GET", "/pt/tests"))
            release = Client().request("POST", "/ops/content?dryRun=false", manifest, headers=request_headers)
            assert release["validated"] and not release["alreadyPublished"]
            repeated = Client().request("POST", "/ops/content?dryRun=false", manifest, headers=request_headers)
            assert repeated["alreadyPublished"] and repeated["testId"] == release["testId"]
            altered = {**manifest, "bank": {"name": "A different release"}}
            Client().request("POST", "/ops/content?dryRun=false", altered, expected=409, headers=request_headers)
            student.request("POST", "/access/request", {"kind": "TEST", "refId": release["testId"]})
            asked = next(r for r in admin.request("GET", "/access/requests")
                         if r["kind"] == "TEST" and r.get("refId", release["testId"]) == release["testId"])
            admin.request("POST", f"/access/requests/{asked['id']}/decide", {"approve": True})
            attempt_id = student.request("POST", "/pt/attempts", {"testId": release["testId"]})["id"]
            path = f"/pt/attempts/{attempt_id}"
            state = student.request("POST", path + "/begin")
            question_id = state["current"]["questions"][0]["id"]
            module_id = state["current"]["moduleId"]
            student.request("PUT", path + "/answers", {"questionId": question_id, "answer": "5", "marked": True})
            start_deadline = state["current"]["deadlineAt"]

        with backend(jar, workspace, "after"):
            student.login("lilit@student.test", "Student123!")
            state = student.request("GET", path)
            assert state["current"]["answers"][str(question_id)]["answer"] == "5"
            assert state["current"]["answers"][str(question_id)]["marked"] is True
            assert state["current"]["deadlineAt"] == start_deadline
            assert student.request("POST", path + "/submit", {"moduleId": module_id + 1})[
                "attempt"
            ]["phase"] == "MODULE"
            assert student.request("POST", path + "/submit", {"moduleId": module_id})[
                "attempt"
            ]["phase"] == "DONE"
            assert student.request("POST", path + "/submit", {"moduleId": module_id})[
                "attempt"
            ]["phase"] == "DONE"
    print("PASS release validation, authorization, retry and answer recovery after backend restart")


if __name__ == "__main__":
    main()
