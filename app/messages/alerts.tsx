"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Avatar } from "../account/lib";

/** Tiny shared state between the global alert watcher and the Chat screen. */
export const chatState = { activeRoom: null as number | null, onChat: false, pendingRoom: null as number | null };
export const openRoomEvent = "chat-open-room";

export type AlertPrefs = { notify: boolean; sound: boolean };
const KEY = "chat-alert-prefs";
export const loadPrefs = (): AlertPrefs => {
  try {
    return { notify: true, sound: true, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { notify: true, sound: true };
  }
};
export const savePrefs = (p: AlertPrefs) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
};

type Item = {
  id: number;
  roomId: number;
  group: boolean;
  title: string;
  sender: string;
  senderId: number;
  text: string;
};
export type Toast = Item & { key: number };

let ctx: AudioContext | null = null;
/** A short, soft two-note "pop" made with WebAudio (no file needed). */
export function ping() {
  try {
    ctx = ctx ?? new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    const t = ctx.currentTime;
    [
      [880, 0],
      [1320, 0.09],
    ].forEach(([f, d]) => {
      const o = ctx!.createOscillator(),
        g = ctx!.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.28);
      o.connect(g).connect(ctx!.destination);
      o.start(t + d);
      o.stop(t + d + 0.3);
    });
  } catch {
    /* audio not available */
  }
}

/**
 * Polls the server for new messages and alerts the person: in-app toast, desktop notification when the tab is
 * in the background, a soft sound, and a count in the browser tab title. Real push to a closed browser needs
 * Web Push (HTTPS + VAPID keys) and is a launch step.
 */
export function useChatAlerts(token: string, enabled: boolean, unread: number, onItems: () => void) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const after = useRef<number | null>(null),
    seen = useRef<Set<number>>(new Set()),
    busy = useRef(false);
  useEffect(() => {
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) Sample Prep Demo` : "Sample Prep Demo";
    return () => {
      document.title = "Sample Prep Demo";
    };
  }, [unread]);
  const dismiss = useCallback((key: number) => setToasts((t) => t.filter((x) => x.key !== key)), []);
  useEffect(() => {
    if (!enabled || !token) return;
    let stop = false;
    after.current = null;
    const tick = async () => {
      if (stop || busy.current) return; // never two checks at once: they would both announce the same message
      busy.current = true;
      try {
        const r = await api<{ latest: number; items: Item[] }>(
          token,
          `/chat/updates${after.current === null ? "" : `?after=${after.current}`}`,
        );
        const first = after.current === null;
        after.current = Math.max(after.current ?? 0, r.latest);
        if (first || !r.items.length) return;
        onItems();
        const prefs = loadPrefs(),
          seeing = !document.hidden && chatState.onChat;
        const fresh = r.items.filter((i) => !seen.current.has(i.id) && !(seeing && chatState.activeRoom === i.roomId));
        r.items.forEach((i) => seen.current.add(i.id));
        if (!fresh.length) return;
        if (prefs.sound) ping();
        const last = fresh[fresh.length - 1];
        const shown: Toast[] = fresh.slice(-3).map((i) => ({ ...i, key: i.id }));
        if (!document.hidden) {
          setToasts((t) => [...t.filter((x) => !shown.some((n) => n.key === x.key)), ...shown].slice(-3));
          shown.forEach((s) => setTimeout(() => dismiss(s.key), 6500));
        }
        if (prefs.notify && document.hidden && "Notification" in window && Notification.permission === "granted") {
          const n = new Notification(
            fresh.length > 1
              ? `${fresh.length} new messages`
              : last.group
                ? `${last.sender} · ${last.title}`
                : last.sender,
            {
              body: fresh.length > 1 ? `Latest from ${last.sender}: ${last.text}` : last.text,
              tag: `room-${last.roomId}`,
              icon: "/favicon.png",
            },
          );
          n.onclick = () => {
            window.focus();
            chatState.pendingRoom = last.roomId;
            window.dispatchEvent(new CustomEvent(openRoomEvent, { detail: last.roomId }));
            n.close();
          };
        }
      } catch {
        /* offline: try again next tick */
      } finally {
        busy.current = false;
      }
    };
    tick();
    const t = setInterval(tick, 3500);
    const vis = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [token, enabled, dismiss, onItems]);
  return { toasts, dismiss };
}

export function ChatToasts({
  toasts,
  dismiss,
  open,
}: {
  toasts: Toast[];
  dismiss: (k: number) => void;
  open: (t: Toast) => void;
}) {
  if (!toasts.length) return null;
  return (
    <div className="ct-toasts" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.key}
          className="ct-toast"
          onClick={() => {
            dismiss(t.key);
            open(t);
          }}
        >
          <Avatar name={t.group ? t.title : t.sender} size={40} />
          <span>
            <b>{t.group ? `${t.sender} · ${t.title}` : t.sender}</b>
            <small>{t.text}</small>
          </span>
          <i
            role="button"
            aria-label="Dismiss"
            onClick={(e) => {
              e.stopPropagation();
              dismiss(t.key);
            }}
          >
            ×
          </i>
        </button>
      ))}
    </div>
  );
}

/** Bell menu in the chat list header: sound and desktop notification switches. */
export function AlertSettings({ onClose }: { onClose: () => void }) {
  const [p, setP] = useState<AlertPrefs>({ notify: true, sound: true });
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    setP(loadPrefs());
    setPerm("Notification" in window ? Notification.permission : "unsupported");
  }, []);
  const set = (n: Partial<AlertPrefs>) => {
    const v = { ...p, ...n };
    setP(v);
    savePrefs(v);
  };
  async function ask() {
    if (!("Notification" in window)) return;
    const r = await Notification.requestPermission();
    setPerm(r);
    if (r === "granted") {
      set({ notify: true });
      new Notification("Notifications are on", {
        body: "You will see new messages here when this tab is in the background.",
        icon: "/favicon.png",
      });
    }
  }
  return (
    <div className="ct-alertmenu" role="dialog" aria-label="Alert settings">
      <div className="ct-am-head">
        <b>Message alerts</b>
        <button onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <label className="ct-sw">
        <span>
          Sound<small>A soft pop for new messages</small>
        </span>
        <input
          type="checkbox"
          checked={p.sound}
          onChange={(e) => {
            set({ sound: e.target.checked });
            if (e.target.checked) ping();
          }}
        />
        <i />
      </label>
      <label className="ct-sw">
        <span>
          Desktop notifications<small>When this tab is in the background</small>
        </span>
        <input
          type="checkbox"
          checked={p.notify && perm === "granted"}
          disabled={perm !== "granted"}
          onChange={(e) => set({ notify: e.target.checked })}
        />
        <i />
      </label>
      {perm === "default" && (
        <button className="primary ct-am-btn" onClick={ask}>
          Allow notifications
        </button>
      )}
      {perm === "denied" && (
        <p className="ct-am-note">Notifications are blocked in your browser settings for this site.</p>
      )}
      {perm === "unsupported" && <p className="ct-am-note">This browser does not support notifications.</p>}
      <p className="ct-am-note">
        If a message stays unseen for 30 minutes, we also email you. Choose which kinds of events alert you in{" "}
        <b>My account → Notifications</b>.
      </p>
    </div>
  );
}
