/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

interface Env {
  /** Optional: address of the Java backend. Defaults to the Railway service below. */
  BACKEND_URL?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const DEFAULT_BACKEND = "http://localhost:8080";

/**
 * Forwards /api/* to the Java backend so the browser only ever talks to this website's own address.
 * That keeps the sign-in cookie first-party (Safari and Chrome block cookies between different sites),
 * hides the backend address, and lets the backend see the visitor's real IP through X-Forwarded-For.
 */
async function proxyToBackend(request: Request, env: Env, url: URL): Promise<Response> {
  const target = new URL(url.pathname + url.search, env.BACKEND_URL || DEFAULT_BACKEND);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") || "");
  headers.delete("X-SAT-Origin-Key");
  headers.delete("X-SAT-Client-IP");
  const init: RequestInit = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  try {
    return await fetch(new Request(target, init));
  } catch {
    return Response.json(
      { status: 502, message: "The server is not reachable right now. Please try again in a moment." },
      { status: 502 },
    );
  }
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(
        request,
        {
          fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
          transformImage: async (body, { width, format, quality }) => {
            const result = await env.IMAGES.input(body)
              .transform(width > 0 ? { width } : {})
              .output({ format, quality });
            return result.response();
          },
        },
        allowedWidths,
      );
    }

    if (url.pathname.startsWith("/api/")) return proxyToBackend(request, env, url);

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
