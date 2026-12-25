// Pure UI logic, transpiled with the TypeScript compiler so the sources are tested as they are.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
// only for modules without runtime imports
async function load(file) {
  const source = readFileSync(resolve(root, file), "utf8");
  const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
  const code = ts.transpileModule(source, { compilerOptions: options }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}
const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
function sameShape(en, other, path) {
  assert.deepEqual(Object.keys(other).sort(), Object.keys(en).sort(), path);
  for (const [k, v] of Object.entries(en)) {
    if (typeof v === "string") {
      assert.ok(other[k].trim(), `${path}.${k} is empty`);
      assert.equal(holes(other[k]), holes(v), `${path}.${k} has different placeholders`);
    } else if (v && typeof v === "object" && !Array.isArray(v)) sameShape(v, other[k], `${path}.${k}`);
  }
}

test("score screen text is complete in Armenian and Russian", async () => {
  const { scoreCopy } = await load("app/practice/score-copy.ts");
  for (const lang of ["HY", "RU"]) sameShape(scoreCopy("EN"), scoreCopy(lang), lang);
});

test("student app text is complete in Armenian and Russian", async () => {
  const { copyFor } = await load("app/shell/student-copy.ts");
  for (const lang of ["HY", "RU"]) sameShape(copyFor("EN"), copyFor(lang), lang);
});

test("today is the date in Yerevan, not on the device", async (t) => {
  const { today } = await load("app/shared/today.ts");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T21:00:00Z") });
  assert.equal(today(), "2027-01-01");
});

// The highlight is drawn by CSS and placed by the script: a switch named in one and not the other would look broken.
test("every sliding switch has its highlight styled", () => {
  const script = readFileSync(resolve(root, "app/shared/SegmentSlide.tsx"), "utf8");
  const css = readFileSync(resolve(root, "app/shared/segment-slide.css"), "utf8");
  const trays = script.match(/const TRAYS =\s*"([^"]+)"/)[1].split(", ");
  assert.ok(trays.length >= 10);
  // these use the default charcoal highlight
  const plain = [".pay-seg", ".at-tabs", ".fin-tabs", ".pp-tabs"];
  for (const tray of trays) if (!plain.includes(tray)) assert.ok(css.includes(tray), `${tray} has no highlight style`);
});

// Decision: the results card leads with Math and keeps the total underneath.
test("the score card headline is Math", () => {
  const view = readFileSync(resolve(root, "app/practice/ScoreView.tsx"), "utf8");
  assert.match(view, /find\(\(s\) => s\.section === "MATH"\)/);
});
