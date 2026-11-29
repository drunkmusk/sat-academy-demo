// API location. Override with NEXT_PUBLIC_API_URL when deploying.
const fromEnv = typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_API_URL : undefined;
// On the live website the API is reached through the website's own address (the worker forwards /api to the backend),
// which keeps the sign-in cookie first-party. Only a local development page talks to the backend directly.
const onLocalhost = typeof window === "undefined" || ["localhost", "127.0.0.1"].includes(window.location.hostname);
export const API: string = onLocalhost ? fromEnv || "http://localhost:8080/api" : "/api";
export const API_ORIGIN: string = API.replace(/\/api\/?$/, "");
export const BRAND = "SAT Academy Demo";
// Vite embeds the public calculator key for the browser.
declare const __SAT_DESMOS_API_KEY__: string;
export const DESMOS_API_KEY = __SAT_DESMOS_API_KEY__;
