import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const apiPort = 48801;
const frontendPort = 48800;
const origin = "https://sat-ci.local.test";
const apiUrl = `http://127.0.0.1:${apiPort}`;
const frontendUrl = `http://127.0.0.1:${frontendPort}`;

test("production frontend gateway and API run together on disposable PostgreSQL", { timeout: 180_000 }, async (t) => {
  // This test creates an account. Refuse databases other than the dedicated local CI database.
  const databaseUrl = process.env.SPRING_DATASOURCE_URL;
  assert.match(databaseUrl ?? "", /^jdbc:postgresql:\/\/(?:127\.0\.0\.1|localhost):\d+\/sat_stack_ci$/);
  const workspace = await mkdtemp(join(tmpdir(), "sat-stack-"));
  const processes = [];
  const logs = [];
  const ownerEmail = "owner@ci.example.test";
  const ownerPassword = randomBytes(24).toString("hex");
  const environment = {
    ...process.env,
    SPRING_PROFILES_ACTIVE: "production,json",
    SPRING_MAIN_WEB_APPLICATION_TYPE: "servlet",
    SPRING_FLYWAY_BASELINE_ON_MIGRATE: "false",
    APP_DEMO_SEED_ENABLED: "false",
    APP_DEMO_DATA: "false",
    APP_ALLOW_BEARER: "false",
    APP_BOOTSTRAP_ENABLED: "false",
    APP_PUBLIC_URL: origin,
    APP_ALLOWED_ORIGINS: origin,
    APP_ORIGIN_SECRET: randomBytes(32).toString("hex"),
    APP_OTP_KEY: randomBytes(32).toString("hex"),
    APP_CARD_KEY: randomBytes(32).toString("hex"),
    APP_FEATURES_TESTS_ONLY: "false",
    // No mail-producing action is exercised and no external service is contacted.
    APP_MAIL_RESEND_KEY: "ci-placeholder-unused",
    APP_MAIL_FROM: "accounts@ci.example.test",
    APP_MAIL_TEST_MODE: "false",
    APP_COOKIE_SECURE: "true",
    PORT: String(apiPort),
  };
  const javaArgs = ["-jar", resolve(root, "backend/target/sat-academy-demo-0.1.0.jar"), "--server.address=127.0.0.1"];

  function start(command, args, cwd, env, label) {
    const logfile = join(workspace, `${label}.log`);
    logs.push(logfile);
    const output = createWriteStream(logfile);
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(output, { end: false });
    child.stderr.pipe(output, { end: false });
    // Attach listeners immediately so an early exit or a missing executable cannot be missed.
    const exited = once(child, "exit").then(([code, signal]) => ({ code, signal }));
    exited.catch(() => {});
    const result = { child, exited, output };
    processes.push(result);
    return result;
  }

  async function stop(process) {
    if (process.child.exitCode === null && process.child.signalCode === null) {
      process.child.kill("SIGTERM");
      const timer = setTimeout(() => process.child.kill("SIGKILL"), 12_000);
      try {
        await process.exited;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  async function request(path, { method = "GET", body, rawBody, cookie, headers = {} } = {}) {
    // Railway terminates HTTPS at its edge. Exercise the same HTTP gateway hop locally,
    // while preserving the canonical HTTPS Host/Origin and inspecting Secure cookies.
    const options = {
      method,
      headers: {
        Host: new URL(origin).host,
        Origin: origin,
        "User-Agent": "Mozilla/5.0 SAT integration",
        "X-Requested-With": "SATAcademy",
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      signal: AbortSignal.timeout(5000),
    };
    return new Promise((resolveResponse, reject) => {
      const outgoing = httpRequest(frontendUrl + path, options, (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const responseHeaders = new Headers();
          for (let i = 0; i < response.rawHeaders.length; i += 2) {
            responseHeaders.append(response.rawHeaders[i], response.rawHeaders[i + 1]);
          }
          resolveResponse(
            new Response(Buffer.concat(chunks), {
              status: response.statusCode,
              headers: responseHeaders,
            }),
          );
        });
      });
      outgoing.on("error", reject);
      outgoing.end(rawBody ?? (body ? JSON.stringify(body) : undefined));
    });
  }

  async function ready(url, process) {
    for (let i = 0; i < 180; i++) {
      assert.equal(process.child.exitCode, null, "service exited before becoming ready");
      assert.equal(process.child.signalCode, null, "service was terminated before becoming ready");
      try {
        const response = await fetch(url + "/health/ready", { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        /* server not up yet: retry */
      }
      await delay(250);
    }
    assert.fail("service did not become ready");
  }

  try {
    await t.test("migrates an empty production database and bootstraps only a synthetic owner", async () => {
      const bootstrap = start(
        "java",
        javaArgs,
        workspace,
        {
          ...environment,
          SPRING_MAIN_WEB_APPLICATION_TYPE: "none",
          APP_BOOTSTRAP_ENABLED: "true",
          APP_BOOTSTRAP_ADMIN_EMAIL: ownerEmail,
          APP_BOOTSTRAP_ADMIN_NAME: "CI Owner",
          APP_BOOTSTRAP_ADMIN_PASSWORD: ownerPassword,
        },
        "bootstrap",
      );
      assert.equal((await bootstrap.exited).code, 0, "production bootstrap failed");
    });
    // A failed bootstrap is fatal even though node:test records subtest failures separately.
    assert.equal((await processes[0].exited).code, 0);
    let api = start("java", javaArgs, workspace, environment, "api");
    await ready(apiUrl, api);
    const frontend = start(
      process.execPath,
      ["deploy/frontend-server.mjs"],
      root,
      {
        ...environment,
        NODE_ENV: "production",
        PUBLIC_ORIGIN: origin,
        BACKEND_URL: apiUrl,
        PORT: String(frontendPort),
        FRONTEND_INTERNAL_PORT: "48802",
      },
      "frontend",
    );
    await ready(frontendUrl, frontend);

    await t.test("serves rendered HTML, a built JavaScript asset and home-screen files", async () => {
      const page = await request("/");
      assert.equal(page.status, 200);
      assert.match(page.headers.get("content-type"), /text\/html/);
      assert.equal(page.headers.get("x-content-type-options"), "nosniff");
      const html = await page.text();
      assert.match(html, /Sample Prep Demo/);
      const script = html.match(/(?:src|href)="([^"\s]+\.js(?:\?[^"\s]*)?)"/);
      assert.ok(script, "rendered page references a built JavaScript asset");
      assert.ok(script[1].startsWith("/"), "asset is served from the same origin");
      const asset = await request(script[1]);
      assert.equal(asset.status, 200);
      assert.match(asset.headers.get("content-type"), /javascript/);
      assert.ok((await asset.text()).length > 0);
      const manifest = await request("/manifest.webmanifest");
      assert.equal(manifest.status, 200);
      assert.equal((await manifest.json()).display, "standalone");
      const worker = await request("/sw.js");
      assert.equal(worker.status, 200);
      assert.match(worker.headers.get("content-type"), /javascript/);
      await worker.body.cancel();
    });

    let cookie;
    async function signIn() {
      const login = await request("/api/auth/login", {
        method: "POST",
        body: { email: ownerEmail, password: ownerPassword },
      });
      assert.equal(login.status, 200);
      const session = login.headers.get("set-cookie");
      assert.match(session, /;\s*HttpOnly/i);
      assert.match(session, /;\s*Secure/i);
      assert.match(session, /;\s*SameSite=Lax/i);
      cookie = session.split(";", 1)[0];
      const result = await login.json();
      assert.equal(result.token, "session");
      assert.ok(result.user.roles.includes("ADMIN"));
    }
    await t.test("proxies anonymous and authenticated API calls with production cookies", async () => {
      const anonymous = await request("/api/auth/session");
      assert.equal(anonymous.status, 200);
      assert.deepEqual(await anonymous.json(), { signedIn: false });
      assert.equal((await request("/api/acc/me")).status, 401);
      await signIn();
      const me = await request("/api/acc/me", { cookie });
      assert.equal(me.status, 200);
      assert.ok((await me.text()).includes(ownerEmail));
      const tests = await request("/api/pt/tests", { cookie });
      assert.equal(tests.status, 200);
      assert.deepEqual(await tests.json(), [], "production has no seeded demo tests");
      const banks = await request("/api/qb/banks", { cookie });
      assert.equal(banks.status, 200);
      for (const bank of await banks.json()) {
        assert.equal(bank.total, 0, "an empty bank shell contains no demo questions");
        assert.equal(bank.solved, 0);
        assert.equal(bank.attempted, 0);
      }
      const people = await request("/api/acc/users", { cookie });
      assert.equal(people.status, 200);
      assert.deepEqual(
        (await people.json()).map((person) => person.email),
        [ownerEmail],
      );
      const demo = await request("/api/auth/login", {
        method: "POST",
        body: { email: "admin@demo.test", password: "Admin123!" },
      });
      assert.equal(demo.status, 401, "demo credentials are disabled in production");
    });
    let bookId;
    let pushKey;
    const pdf = Buffer.from("%PDF-1.4\n% Synthetic storage fixture\n%%EOF\n");
    const card = "4111" + "1111".repeat(3);
    await t.test("enables every workspace module and stores uploads and encrypted card settings", async () => {
      const bootstrap = await request("/api/bootstrap", { cookie });
      assert.equal(bootstrap.status, 200);
      const state = await bootstrap.json();
      assert.equal(state.testsOnly ?? false, false);
      assert.deepEqual(state.students, []);
      assert.deepEqual(state.stats, { activeStudents: 0, unreadMessages: 0, paymentDueSoon: 0 });
      for (const path of [
        "/api/books",
        "/api/hw",
        "/api/att/day?date=2026-01-01",
        "/api/fin/summary?month=2026-01",
        "/api/chat/rooms",
        "/api/an/overview",
      ]) {
        assert.equal((await request(path, { cookie })).status, 200, path);
        assert.equal((await request(path)).status, 401, `anonymous ${path}`);
      }
      const push = await request("/api/notify/push-key", { cookie });
      assert.equal(push.status, 200);
      pushKey = (await push.json()).publicKey;
      assert.ok(pushKey.length > 50);
      const boundary = "sat-ci-upload-boundary";
      const rawBody = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nCI upload\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="ci.pdf"\r\nContent-Type: application/pdf\r\n\r\n`,
        ),
        pdf,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const upload = await request("/api/books", {
        method: "POST",
        cookie,
        rawBody,
        headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
      });
      assert.equal(upload.status, 200);
      bookId = (await upload.json()).id;
      const saved = await request("/api/acc/me/card", {
        method: "PUT",
        cookie,
        body: { number: card, holder: "CI Holder" },
      });
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).payCard, card);
    });
    await t.test("rejects cross-origin writes and direct API access without gateway authentication", async () => {
      const rejected = await request("/api/auth/logout", {
        method: "POST",
        cookie,
        headers: { Origin: "https://untrusted.example.test" },
      });
      assert.equal(rejected.status, 403);
      const direct = await fetch(apiUrl + "/api/auth/session", {
        headers: { "User-Agent": "Mozilla/5.0 SAT integration" },
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(direct.status, 404);
      await direct.body.cancel();
    });
    await t.test("reports an API outage and recovers after restart with the same owner", async () => {
      await stop(api);
      assert.equal((await request("/health/ready")).status, 503);
      api = start("java", javaArgs, workspace, environment, "api-restarted");
      await ready(apiUrl, api);
      await ready(frontendUrl, frontend);
      assert.equal((await request("/api/acc/me", { cookie })).status, 401);
      await signIn();
      const downloaded = await request(`/api/books/${bookId}/file`, { cookie });
      assert.equal(downloaded.status, 200);
      assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);
      const profile = await request("/api/acc/me", { cookie });
      assert.equal((await profile.json()).payCard, card);
      const push = await request("/api/notify/push-key", { cookie });
      assert.equal((await push.json()).publicKey, pushKey);
      const logout = await request("/api/auth/logout", { method: "POST", cookie });
      assert.equal(logout.status, 200);
      assert.equal((await request("/api/acc/me", { cookie })).status, 401);
    });
  } catch (error) {
    for (const logfile of logs) {
      console.error((await readFile(logfile, "utf8")).slice(-6000));
    }
    throw error;
  } finally {
    for (const process of processes.toReversed()) {
      await stop(process);
      process.output.end();
    }
    await rm(workspace, { recursive: true, force: true });
  }
});
