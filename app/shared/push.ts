"use client";
import { api } from "../account/lib";

/** Phone / tablet / browser push: registers the service worker and the device's subscription with the server. */

export type PushState = "unsupported" | "needs-install" | "blocked" | "off" | "on";

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** Registers /sw.js (safe to call often). */
export async function registerWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

const toKey = (b64: string) => {
  const s = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registerWorker();
  const sub = reg ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** Asks permission (must be called from a tap), subscribes this device and tells the server. */
export async function enablePush(token: string): Promise<PushState> {
  if (!pushSupported()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "blocked" : "off";
  await registerWorker();
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>(token, "/notify/push-key");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }));
  await api(token, "/notify/push-subscribe", "POST", sub.toJSON());
  return "on";
}

export async function disablePush(token: string): Promise<PushState> {
  const reg = await registerWorker();
  const sub = reg ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
  if (sub) {
    try {
      await api(token, "/notify/push-unsubscribe", "POST", { endpoint: sub.endpoint });
    } finally {
      await sub.unsubscribe();
    }
  }
  return "off";
}

/** After sign-in: if this device already allowed notifications, make sure the server knows it belongs to this person. */
export async function resyncPush(token: string): Promise<void> {
  try {
    if (!pushSupported() || Notification.permission !== "granted") return;
    await registerWorker();
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await api(token, "/notify/push-subscribe", "POST", sub.toJSON());
  } catch {
    /* ignore: the Notifications settings show the real state */
  }
}
