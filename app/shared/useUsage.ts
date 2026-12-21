"use client";
import { useEffect, useRef } from "react";
import { API } from "../config";

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

type Ev = {
  seq: number;
  type: "OPEN" | "PAGE" | "PLAY" | "PAUSE" | "SEEK" | "END";
  at: number;
  page?: number;
  position?: number;
  seconds?: number;
};

/**
 * Reports how a student uses a book or recording: one session per time it is opened, plus the events inside it
 * (page left with the seconds spent on it, play, pause, skip, end). "Open" time counts while the screen is visible;
 * "active" time only counts while the student is really using it: a touch, scroll, key or page turn in the last 30
 * seconds for books, the video playing for recordings. The server ignores staff and keeps what it receives in
 * `usage_sessions` and `activity_events`, which the assignment logs are built from.
 */
export function useUsage(kind: "book" | "recording", id: number, token: string, enabled = true) {
  const s = useRef({
    key: newKey(),
    open: 0,
    active: 0,
    pages: 0,
    page: 0,
    total: 0,
    pageSecs: 0,
    lastTouch: 0,
    playing: false,
    seen: new Set<number>(),
    seq: 0,
    events: [] as Ev[],
    pos: 0,
  });
  const sent = useRef("");
  const push = (e: Omit<Ev, "seq" | "at">) => {
    const u = s.current;
    u.events.push({ ...e, seq: u.seq++, at: Date.now() });
  };
  const leavePage = () => {
    const u = s.current;
    if (kind === "book" && u.page && u.pageSecs >= 1)
      push({ type: "PAGE", page: u.page, seconds: Math.round(u.pageSecs) });
    u.pageSecs = 0;
  };
  const leaveRef = useRef(leavePage);
  leaveRef.current = leavePage;
  useEffect(() => {
    if (!enabled) return;
    const u = s.current;
    u.lastTouch = Date.now();
    push({ type: "OPEN", page: u.page || undefined });
    let acked = 0; // events below this seq reached the server
    const send = (keepalive = false) => {
      const batch = u.events.filter((e) => e.seq >= acked).slice(0, 100);
      const body = JSON.stringify({
        key: u.key,
        openSeconds: Math.round(u.open),
        activeSeconds: Math.round(u.active),
        pagesViewed: u.pages,
        page: u.page || undefined,
        total: u.total || undefined,
        events: batch,
      });
      if (body === sent.current) return;
      sent.current = body;
      fetch(`${API}/usage/${kind}/${id}/ping`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body,
        credentials: "include",
        keepalive,
      })
        .then((r) => {
          if (r.ok && batch.length) acked = Math.max(acked, batch[batch.length - 1].seq + 1);
        })
        .catch(() => {});
    };
    const touch = () => (u.lastTouch = Date.now());
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchmove"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    let last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now(),
        dt = Math.min(2, (now - last) / 1000);
      last = now;
      if (document.visibilityState !== "visible") return;
      u.open += dt;
      const using = kind === "recording" ? u.playing : now - u.lastTouch < 30_000;
      if (using) {
        u.active += dt;
        u.pageSecs += dt;
      }
    }, 1000);
    const report = setInterval(() => send(), 15_000);
    const first = setTimeout(() => send(), 3000);
    const hide = () => {
      if (document.visibilityState === "hidden") {
        leaveRef.current();
        send(true);
      }
    };
    const leave = () => {
      leaveRef.current();
      send(true);
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
      clearInterval(tick);
      clearInterval(report);
      clearTimeout(first);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hide);
      leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- push/send only touch refs
  }, [kind, id, token, enabled]);
  return {
    /** Call when the visible page changes (books). */
    page(n: number, total?: number) {
      const u = s.current;
      u.lastTouch = Date.now();
      if (total) u.total = total;
      if (n === u.page) return;
      leavePage();
      u.page = n;
      if (!u.seen.has(n)) {
        u.seen.add(n);
        u.pages = u.seen.size;
      }
    },
    /** Recordings: the video started or stopped playing at this second. */
    playing(on: boolean, position = 0, duration = 0) {
      const u = s.current;
      if (duration) u.total = Math.round(duration);
      if (u.playing === on) return;
      u.playing = on;
      u.pos = position;
      push({ type: on ? "PLAY" : "PAUSE", position: Math.round(position) });
    },
    /** Recordings: the student jumped to this second. */
    seek(position: number) {
      s.current.pos = position;
      push({ type: "SEEK", position: Math.round(position) });
    },
    /** Recordings: the video reached its end. */
    ended(duration = 0) {
      const u = s.current;
      if (duration) u.total = Math.round(duration);
      u.playing = false;
      push({ type: "END", position: Math.round(duration || u.pos) });
    },
  };
}
