import vinext from "vinext";
import { defineConfig, loadEnv } from "vite";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

// This demo uses no Cloudflare D1 or R2 bindings: the data lives in the Java backend.
const d1: string | null = null;
const r2: string | null = null;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ mode }) => {
  const { NEXT_PUBLIC_DESMOS_API_KEY } = loadEnv(mode, process.cwd(), "NEXT_PUBLIC_");
  const desmosKey = NEXT_PUBLIC_DESMOS_API_KEY?.trim();
  // No calculator key ships with this repository. Without NEXT_PUBLIC_DESMOS_API_KEY the calculator window explains how to add one.
  const define = { __SAT_DESMOS_API_KEY__: JSON.stringify(desmosKey || "") };
  if (process.env.SAT_RAILWAY_BUILD === "1") {
    return { define, plugins: [vinext()] };
  }

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    define,
    // /api is forwarded to the Java backend on this machine, so only this one port needs to be shared publicly.
    server: {
      host: "127.0.0.1",
      proxy: { "/api": { target: process.env.SAT_API_URL ?? "http://localhost:8080", changeOrigin: true } },
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
