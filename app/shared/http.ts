/**
 * Browser side of the API security model. Imported once, before anything calls the API.
 *
 * - Sign-in lives in an HttpOnly cookie, so this file never sees or stores a session id.
 *   Every call to the API is sent with credentials and with the header the server requires against forged cross-site requests.
 * - Question content arrives sealed (AES-GCM). It is opened here, in memory, so pages keep working with plain JSON
 *   while the Network tab of the developer tools only ever shows ciphertext.
 */
import { API } from "../config";
import { serverText } from "./server-text";

const SEALED_HEADER = "X-Enc";
let keyPromise: Promise<CryptoKey> | null = null;
const nativeFetch = typeof window !== "undefined" ? window.fetch.bind(window) : null;

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The per-session key, fetched once and kept as a non-extractable WebCrypto key (scripts cannot read its bytes back). */
function sessionKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = nativeFetch!(`${API}/auth/payload-key`, {
      credentials: "include",
      headers: { "X-Requested-With": "SATAcademy" },
    })
      .then((r) => {
        if (!r.ok) throw new Error("key");
        return r.json();
      })
      .then(({ key }) => crypto.subtle.importKey("raw", b64(key), "AES-GCM", false, ["decrypt"]))
      .catch((e) => {
        keyPromise = null;
        throw e;
      });
  }
  return keyPromise;
}

/** Forget the key (on sign-out or when the session ends). */
export function resetSessionKey() {
  keyPromise = null;
}

async function open(response: Response, url: string): Promise<Response> {
  const { iv, ct } = await response.json();
  const key = await sessionKey();
  const aad = new TextEncoder().encode(new URL(url, window.location.origin).pathname);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(iv), additionalData: aad }, key, b64(ct));
  const headers = new Headers(response.headers);
  headers.delete(SEALED_HEADER);
  return new Response(plain, { status: response.status, statusText: response.statusText, headers });
}

/** An error message in the page's language (server messages are written in English). */
async function localized(response: Response): Promise<Response> {
  const lang = document.documentElement.lang;
  if (response.ok || (lang !== "hy" && lang !== "ru")) return response;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (typeof body?.message !== "string") return response;
  return new Response(JSON.stringify({ ...body, message: serverText(body.message, lang) }), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

if (nativeFetch) {
  const apiUrl = new URL(API, window.location.origin);
  let sent = 0;

  const report = (event: "script_error" | "unhandled_rejection" | "api_offline" | "content_decode_failed") => {
    if (sent++ >= 10) return;
    void nativeFetch(`${API}/log/client`, {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json", "X-Requested-With": "SATAcademy" },
      body: JSON.stringify({ event }),
    }).catch(() => {});
  };

  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    if (url.origin !== apiUrl.origin || !url.pathname.startsWith(`${apiUrl.pathname}/`)) {
      return nativeFetch(input, init);
    }
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete("Authorization");
    headers.set("X-Requested-With", "SATAcademy");
    const response = await nativeFetch(input, { ...init, headers, credentials: "include" }).catch((error) => {
      if (error?.name !== "AbortError") report("api_offline");
      throw error;
    });
    if (response.headers.get(SEALED_HEADER) === "1") {
      try {
        return await open(response, url.href);
      } catch (error) {
        resetSessionKey();
        report("content_decode_failed");
        throw error;
      }
    }
    if (response.status === 401 || url.pathname === `${apiUrl.pathname}/auth/login`) resetSessionKey();
    return localized(response);
  };

  window.addEventListener("error", () => report("script_error"));
  window.addEventListener("unhandledrejection", () => report("unhandled_rejection"));
}
