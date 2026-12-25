import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// The demo shows its shared sign-in accounts on purpose. Anything that is not one of them must not be in what is served.
test("the build ships only the public demo accounts", () => {
  const files = readdirSync("dist", { recursive: true }).filter((f) => /\.(m?js|html|json|css|txt)$/.test(f));
  assert.ok(files.length > 0, "dist/ exists: run the build first");
  const text = files.map((f) => readFileSync(`dist/${f}`, "utf8")).join("\n");
  const logins = text.match(/(admin|teacher|lilit|aram|mane|david)@[a-z0-9.-]+\.[a-z]+/gi) ?? [];
  assert.deepEqual(
    logins.filter((e) => !/@(demo|student)\.test$/i.test(e)),
    [],
  );
  assert.ok(logins.includes("admin@demo.test"), "the demo sign-in buttons are part of the build");
});
