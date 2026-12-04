import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";

async function render() {
  const entry = new URL("../dist/server/index.js", import.meta.url);
  const { default: handler } = await import(entry.href);
  return handler(new Request("http://localhost/", { headers: { accept: "text/html" } }), {
    hostRuntime: "node",
    waitUntil(promise) {
      Promise.resolve(promise).catch(() => {});
    },
    passThroughOnException() {},
  });
}

test("server-renders the public landing page", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /Sample Prep Demo/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /apple-mobile-web-app-capable|mobile-web-app-capable/);
  assert.match(html, /viewport-fit=cover/);
});

test("ships the home-screen files at the site root", async () => {
  for (const f of ["manifest.webmanifest", "favicon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png"]) {
    await access(new URL(`../public/${f}`, import.meta.url));
  }
});
