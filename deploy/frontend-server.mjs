import { spawn } from "node:child_process";
import http from "node:http";
import { readFileSync } from "node:fs";
import https from "node:https";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { Transform } from "node:stream";

const publicOrigin = new URL(process.env.PUBLIC_ORIGIN);
const backend = new URL(process.env.BACKEND_URL);
const originSecret = process.env.APP_ORIGIN_SECRET;
if (
  publicOrigin.protocol !== "https:" ||
  publicOrigin.pathname !== "/" ||
  publicOrigin.username ||
  publicOrigin.password ||
  publicOrigin.search ||
  publicOrigin.hash ||
  !["http:", "https:"].includes(backend.protocol) ||
  backend.username ||
  backend.password ||
  backend.pathname !== "/" ||
  backend.search ||
  backend.hash ||
  !originSecret ||
  originSecret.length < 32
) {
  throw new Error("Configure PUBLIC_ORIGIN, BACKEND_URL and APP_ORIGIN_SECRET");
}
const revision = (() => {
  try {
    const value = readFileSync("dist/release-sha.txt", "utf8").trim();
    return /^[a-f0-9]{40}$/.test(value) ? value : "local";
  } catch (error) {
    if (error.code === "ENOENT") return "local";
    throw error;
  }
})();
const maxJsonBytes = 1024 * 1024;
const maxImportBytes = 40 * 1024 * 1024;
const uiPort = Number(process.env.FRONTEND_INTERNAL_PORT || 3101);
const ui = new URL(`http://127.0.0.1:${uiPort}`);
const childEnv = { ...process.env };
delete childEnv.APP_ORIGIN_SECRET;
const frontend = spawn(
  process.execPath,
  [resolve("node_modules/vinext/dist/cli.js"), "start", "--hostname", ui.hostname, "--port", String(uiPort)],
  { env: childEnv, stdio: "inherit" },
);

function log(level, event, fields = {}) {
  const entry = JSON.stringify({ level, event, service: "frontend", ...fields });
  (level === "error" ? console.error : console.log)(entry);
}

const hopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

function end(res, status, message) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json" });
  res.end(JSON.stringify({ status, message }));
}

function relay(req, res, origin, path, api) {
  const headers = { ...req.headers };
  // Only the gateway sets trusted headers. Browser Origin travels unchanged for CSRF validation.
  for (const name of [
    ...hopHeaders,
    "x-forwarded-for",
    "x-forwarded-proto",
    "x-forwarded-host",
    "x-sat-origin-key",
    "x-sat-client-ip",
    "x-real-ip",
    "forwarded",
  ])
    delete headers[name];
  headers.host = api ? origin.host : publicOrigin.host;
  if (api) {
    delete headers.authorization;
    headers["x-sat-origin-key"] = originSecret;
    const clientIp = req.headers["x-real-ip"];
    if (typeof clientIp === "string" && isIP(clientIp)) headers["x-sat-client-ip"] = clientIp;
    else headers["x-sat-client-ip"] = req.socket.remoteAddress || "";
  }
  const contentType = String(headers["content-type"] || "");
  const contentJob = /^\/api\/ops\/content(?:\?|$)/.test(path);
  if (!contentJob) delete headers["x-sat-release-key"];
  // Book PDFs and class recordings have no size limit (the API streams them to disk) and may take a long time to
  // arrive; other uploads keep a 26 MB cap and a short timeout.
  const bookUpload = req.method === "POST" && /^\/api\/(?:books|recordings)(?:\?|$)/.test(path);
  const limit =
    contentJob || /^\/api\/qb\/banks\/\d+\/import(?:\?|$)/.test(path)
      ? maxImportBytes
      : bookUpload
        ? Number.POSITIVE_INFINITY
        : api && contentType.startsWith("multipart/form-data")
          ? 26 * maxJsonBytes
          : maxJsonBytes;
  if (Number(headers["content-length"] || 0) > limit) {
    req.resume();
    end(res, 413, "Request is too large");
    return;
  }
  // Phones stop reading a video or book for a while once they have enough buffered: that quiet must not cut it off.
  const media = req.method === "GET" && /^\/api\/(?:books|recordings)\/\d+\/file(?:\?|$)/.test(path);
  const transport = origin.protocol === "https:" ? https : http;
  const upstream = transport.request(
    {
      hostname: origin.hostname.replace(/^\[|\]$/g, ""),
      port: origin.port || undefined,
      path,
      method: req.method,
      headers,
      timeout: bookUpload ? 30 * 60_000 : media ? 10 * 60_000 : 50_000,
    },
    (response) => {
      const outgoing = { ...response.headers };
      for (const name of hopHeaders) delete outgoing[name];
      // Book page pictures never change and are marked private by the API: the reader's device may keep them.
      const bookPage = /^\/api\/books\/\d+\/pages\/\d+(?:\?|$)/.test(path) && response.statusCode === 200;
      if ((api && !bookPage) || path === "/health/ready") outgoing["cache-control"] = "no-store";
      outgoing["x-content-type-options"] = "nosniff";
      outgoing["x-frame-options"] = "DENY";
      outgoing["referrer-policy"] = "same-origin";
      outgoing["strict-transport-security"] = "max-age=31536000";
      res.writeHead(response.statusCode || 502, outgoing);
      response.pipe(res);
      response.on("error", () => res.destroy());
    },
  );
  upstream.on("timeout", () => upstream.destroy());
  upstream.on("error", () => {
    if (res.writableEnded || req.destroyed) return;
    log("error", "upstream_unavailable", { target: api ? "api" : "frontend" });
    end(res, 502, "Service temporarily unavailable");
  });
  let received = 0;
  const bounded = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (received > limit) {
        end(res, 413, "Request is too large");
        upstream.destroy();
        req.unpipe(this);
        req.resume();
        callback();
        return;
      }
      callback(null, chunk);
    },
  });
  res.on("close", () => upstream.destroy());
  req.on("error", () => upstream.destroy());
  req.pipe(bounded).pipe(upstream);
}

// Only the real site may appear in search results. Test and dev copies of the site tell search engines to skip them.
const indexable = /^(www\.)?satacademyarmenia\.com$/.test(publicOrigin.hostname);
const server = http.createServer((req, res) => {
  const path = req.url || "/";
  if (!indexable) res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (path === "/health/ready" && req.method === "GET") {
    const signal = AbortSignal.timeout(4000);
    Promise.all([fetch(ui, { signal }), fetch(new URL("/health/ready", backend), { signal })])
      .then(async ([front, api]) => {
        await front.body?.cancel();
        if (!front.ok || !api.ok) {
          await api.body?.cancel();
          end(res, 503, "Starting");
          return;
        }
        const state = await api.json();
        res.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ready", revision, apiRevision: state.revision }));
      })
      .catch(() => end(res, 503, "Starting"));
    return;
  }
  if (req.headers.host !== publicOrigin.host || !path.startsWith("/") || path.startsWith("//")) {
    end(res, 404, "Not found");
    return;
  }
  const api = path.startsWith("/api/");
  relay(req, res, api ? backend : ui, path, api);
});
server.requestTimeout = 30 * 60_000; // long enough for a large book upload on a slow connection
server.headersTimeout = 15_000;

frontend.on("error", () => {
  log("error", "frontend_start_failed");
  process.exit(1);
});
let stopping = false;
frontend.on("exit", (code) => {
  const exitCode = code ?? (stopping ? 0 : 1);
  log(exitCode === 0 ? "info" : "error", "frontend_stopped", { code: exitCode });
  server.close(() => process.exit(exitCode));
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    stopping = true;
    server.close();
    frontend.kill(signal);
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
server.listen(Number(process.env.PORT || 3000), "::", () => log("info", "frontend_gateway_ready"));
