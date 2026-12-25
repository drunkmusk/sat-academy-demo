"use client";
import { plural, tr, uiLang } from "../shared/ui-text";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./chat.css";
import "./chat-staff.css";
import { Icon } from "../staff/icons";
import "../books/books.css";
import { createPortal } from "react-dom";
import PdfViewer from "../books/PdfViewer";
import { API } from "../config";
import { api, Avatar, Err, Modal, type Person } from "../account/lib";
import { AlertSettings, chatState, openRoomEvent } from "./alerts";
import { DoneButton } from "../assignments/Assignments";
import { copyFor, fmt, LOCALE, type Copy, type Lang } from "../shell/student-copy";

type Last = { id: number; mine: boolean; sender: string; text: string; kind: string; at: number; status?: string };
type Room = {
  id: number;
  kind: "DIRECT" | "GROUP";
  title: string;
  otherId?: number;
  otherRole?: string;
  otherActive?: boolean;
  otherLastSeen?: number;
  memberCount?: number;
  /** A class questions session: students send screenshots only, staff can turn them into one PDF. */
  questions?: boolean;
  last: Last | null;
  unread: number;
  canWrite: boolean;
  createdAt: number;
};
type Reaction = { emoji: string; count: number; mine: boolean };
type Attach = {
  kind: "FILE" | "BOOK" | "HW" | "RESULT";
  hw?: any;
  attemptId?: number;
  name: string;
  size?: number;
  type?: string;
  bookId?: number;
  pages?: number | null;
  available?: boolean;
};
type Msg = {
  id: number;
  mine: boolean;
  senderId: number;
  senderName: string;
  kind: "TEXT" | "STICKER" | "FILE" | "BOOK" | "HW" | "RESULT" | "DONE";
  attach?: Attach;
  body: string;
  deleted: boolean;
  at: number;
  status?: string;
  replyTo?: { id: number; senderName: string; text: string };
  reactions: Reaction[];
  pending?: boolean;
  failed?: boolean;
};
type Info = {
  id: number;
  kind: string;
  title: string;
  members: { id: number; name: string; owner: boolean; status: string; role: string }[];
  canManage: boolean;
  createdBy: string;
};

const REACTIONS = ["👍", "❤️", "✅", "🔥", "😂", "😮", "😢", "👏", "🎉", "🙏"];
const STICKERS = ["🎓", "🧮", "📚", "✅", "💪", "🧠", "⭐", "🚀", "🙌", "🥳", "😅", "😴", "☕", "🤯", "🏆", "📝"];
const EMOJI =
  "😀 😃 😄 😁 😆 😅 😂 🙂 😉 😊 😍 🥰 😘 😎 🤓 🤔 😐 😴 😢 😭 😡 🤯 😱 🥳 🙏 👍 👎 👏 🙌 💪 🤝 👀 🔥 ⭐ ✨ 🎉 🎯 💡 ✅ ❌ ❓ ❗ 📚 📖 📝 ✏️ 🧮 📐 📈 🧠 🎓 🏆 🥇 ⏰ 📅 ☕ 🍀 ❤️ 💙 💚 💛".split(
    " ",
  );
const COLORS = ["#c0562f", "#2c7a58", "#3f6a8a", "#7a4a62", "#8a5a07", "#4a6fa5"];
const colorOf = (id: number) => COLORS[id % COLORS.length];
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
type Ms = Copy["ms"];
const dayLabel = (ms: number, c: Ms, loc?: string) => {
  const t = Date.now();
  return sameDay(ms, t)
    ? c.msToday
    : sameDay(ms, t - 864e5)
      ? c.msYesterday
      : new Date(ms).toLocaleDateString(loc, { day: "numeric", month: "long" });
};
const listTime = (ms: number, c: Ms, loc?: string) =>
  !ms
    ? ""
    : sameDay(ms, Date.now())
      ? clock(ms)
      : sameDay(ms, Date.now() - 864e5)
        ? c.msYesterday
        : new Date(ms).toLocaleDateString(loc, { day: "numeric", month: "short" });
const seenLabel = (ms: number, c: Ms, loc?: string) => {
  if (!ms) return c.msSeenRecently;
  const d = Date.now() - ms;
  if (d < 45000) return c.msOnline;
  if (d < 3600000) return fmt(c.msSeenMin, { n: Math.max(1, Math.round(d / 60000)) });
  if (sameDay(ms, Date.now())) return fmt(c.msSeenToday, { t: clock(ms) });
  if (sameDay(ms, Date.now() - 864e5)) return fmt(c.msSeenYesterday, { t: clock(ms) });
  return fmt(c.msSeenOn, { d: new Date(ms).toLocaleDateString(loc, { day: "numeric", month: "short" }) });
};
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)"'])/g;
const linkify = (t: string) =>
  t.split(URL_RE).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
        {part}
      </a>
    ) : (
      part
    ),
  );
const fsize = (n = 0) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const blobCache = new Map<string, Promise<string>>();
const getBlob = (token: string, path: string, download = false) => {
  const k = path + (download ? "?d" : "");
  let p = blobCache.get(k);
  if (!p) {
    p = fetch(`${API}${path}${download ? "?download=true" : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (r) => {
      if (!r.ok) throw new Error("file");
      return URL.createObjectURL(await r.blob());
    });
    p.catch(() => blobCache.delete(k));
    blobCache.set(k, p);
  }
  return p;
};
const extOf = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase().slice(0, 4) : "file");
const extColor = (e: string) =>
  ["pdf"].includes(e)
    ? "#c0392b"
    : ["doc", "docx", "txt", "rtf"].includes(e)
      ? "#2f6db5"
      : ["xls", "xlsx", "csv"].includes(e)
        ? "#2c7a58"
        : ["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(e)
          ? "#8a5a07"
          : ["zip", "rar", "7z"].includes(e)
            ? "#7a4a62"
            : "#5b6b64";
const bigEmoji = (s: string) =>
  /^(?:\p{Extended_Pictographic}|️|‍|\s){1,8}$/u.test(s) && [...s.replace(/\s/g, "")].length <= 6;

/** Sent / delivered / seen ticks, like Telegram. */
export function Ticks({ status, pending }: { status?: string; pending?: boolean }) {
  if (pending)
    return (
      <svg className="ct-tick pend" viewBox="0 0 16 16" aria-label={tr("Sending")}>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 4.5V8l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  const two = status === "DELIVERED" || status === "SEEN";
  return (
    <svg
      className={`ct-tick ${status === "SEEN" ? "seen" : ""}`}
      viewBox="0 0 20 14"
      aria-label={status === "SEEN" ? tr("Seen") : status === "DELIVERED" ? tr("Delivered") : tr("Sent")}
    >
      <path
        d="M1.5 7.5l3.6 3.6L12 3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {two && (
        <path
          d="M8 10.9l.6.2L17.5 3.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
const RoomAvatar = ({ r, size = 48 }: { r: { kind: string; title: string }; size?: number }) =>
  r.kind === "GROUP" ? (
    <span className="ct-gav" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden>
      {r.title
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()}
    </span>
  ) : (
    <Avatar name={r.title} size={size} />
  );

export default function Chat({
  token,
  user,
  withId,
  onRead,
  onOpenBook,
  onOpenTest,
  onOpenResult,
  lang,
}: {
  token: string;
  user: { id: number; roles: string[] };
  withId?: number;
  onRead: () => void;
  onOpenBook: (id: number) => void;
  onOpenTest?: (id: number) => void;
  onOpenResult?: (id: number) => void;
  /** Set for students only; staff always see English and the browser's own date format. */
  lang?: Lang;
}) {
  const staff = !user.roles.includes("STUDENT");
  const [rooms, setRooms] = useState<Room[]>([]),
    [loaded, setLoaded] = useState(false),
    [sel, setSel] = useState<number | null>(null),
    [open, setOpen] = useState(false),
    [q, setQ] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]),
    [typing, setTyping] = useState<string[]>([]),
    [canWrite, setCanWrite] = useState(true),
    [pending, setPending] = useState<Msg[]>([]);
  const [text, setText] = useState(""),
    [reply, setReply] = useState<Msg | null>(null),
    [panel, setPanel] = useState<null | "emoji" | "stickers">(null),
    [menu, setMenu] = useState<number | null>(null);
  const [lastSeen, setLastSeen] = useState(0),
    [ready, setReady] = useState(false),
    [unreadFrom, setUnreadFrom] = useState<number | null>(null),
    [bell, setBell] = useState(false),
    [attachMenu, setAttachMenu] = useState(false),
    [booksPicker, setBooksPicker] = useState(false),
    [dragging, setDragging] = useState(false),
    [lightbox, setLightbox] = useState("");
  const [newGroup, setNewGroup] = useState(false),
    [info, setInfo] = useState(false),
    [err, setErr] = useState(""),
    [below, setBelow] = useState(0),
    [flash, setFlash] = useState<number | null>(null);
  const keyMap = useRef(new Map<number, number>()),
    act = useRef<{ react: (m: Msg, e: string) => void; del: (m: Msg) => void }>({ react: () => {}, del: () => {} }),
    [live, setLive] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null),
    drafts = useRef<Record<number, string>>({}),
    lastAction = useRef(0),
    sigRef = useRef(""),
    selRef = useRef<number | null>(null),
    didInitial = useRef(false),
    unreadEl = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null),
    stick = useRef(true),
    picked = useRef(false),
    lastTyping = useRef(0),
    ta = useRef<HTMLTextAreaElement>(null),
    seenIds = useRef<Set<number>>(new Set());

  const loadRooms = useCallback(async () => {
    try {
      setRooms(await api<Room[]>(token, "/chat/rooms"));
    } catch {
      /* keep list */
    }
    setLoaded(true);
  }, [token]);
  const loadThread = useCallback(
    async (id: number, first = false) => {
      const started = Date.now();
      try {
        const r = await api<{
          messages: Msg[];
          typing: string[];
          canWrite: boolean;
          lastRead?: number;
          otherLastSeen?: number;
        }>(token, `/chat/rooms/${id}/messages`);
        if (selRef.current !== id) return; // switched chats while loading
        if (started < lastAction.current && !first) return; // a local action happened meanwhile; the next poll applies
        if (first) {
          const fu = r.messages.find((m) => !m.mine && m.id > (r.lastRead ?? 0));
          setUnreadFrom(fu ? fu.id : null);
        }
        const sig = r.messages
          .map(
            (m) =>
              `${m.id}${m.status ?? ""}${m.deleted ? 1 : 0}${m.reactions.map((x) => x.emoji + x.count + (x.mine ? "m" : "")).join("")}`,
          )
          .join("|");
        if (sig !== sigRef.current) {
          sigRef.current = sig;
          setMsgs(r.messages);
        }
        setTyping((p) => (p.join() === r.typing.join() ? p : r.typing));
        setCanWrite(r.canWrite);
        setLastSeen(r.otherLastSeen ?? 0);
        setReady(true);
        onRead();
      } catch (e: any) {
        setErr(e.message);
      }
    },
    [token, onRead],
  );

  useEffect(() => {
    loadRooms();
    const t = setInterval(() => {
      if (!document.hidden) loadRooms();
    }, 5000);
    return () => clearInterval(t);
  }, [loadRooms]);
  const pick = useCallback((id: number, show = true) => {
    setSel((prev) => {
      if (prev !== null)
        drafts.current[prev] =
          (document.querySelector(".ct-row2 textarea") as HTMLTextAreaElement | null)?.value ??
          drafts.current[prev] ??
          "";
      return id;
    });
    setText(drafts.current[id] ?? "");
    if (show) setOpen(true);
  }, []);
  useEffect(() => {
    if (picked.current || !rooms.length) return;
    const wide = window.matchMedia("(min-width: 701px)").matches;
    const pend = chatState.pendingRoom ? rooms.find((r) => r.id === chatState.pendingRoom) : undefined;
    chatState.pendingRoom = null;
    const want = pend ?? (withId ? rooms.find((r) => r.kind === "DIRECT" && r.otherId === withId) : undefined);
    if (want) {
      picked.current = true;
      pick(want.id);
    } else if (wide || rooms.length === 1) {
      picked.current = true;
      pick(rooms[0].id, rooms.length === 1);
    }
  }, [rooms, withId, pick]);
  useEffect(() => {
    const h = (e: Event) => {
      const id = (e as CustomEvent).detail as number;
      chatState.pendingRoom = null;
      picked.current = true;
      pick(id);
      loadRooms();
    };
    window.addEventListener(openRoomEvent, h);
    chatState.onChat = true;
    return () => {
      window.removeEventListener(openRoomEvent, h);
      chatState.onChat = false;
      chatState.activeRoom = null;
    };
  }, [pick, loadRooms]);
  useEffect(() => {
    selRef.current = sel;
    chatState.activeRoom = sel;
    if (sel === null) return;
    setMsgs([]);
    setPending([]);
    setErr("");
    setReply(null);
    setPanel(null);
    setMenu(null);
    setBelow(0);
    setReady(false);
    setUnreadFrom(null);
    setLastSeen(0);
    stick.current = true;
    seenIds.current = new Set();
    sigRef.current = "";
    didInitial.current = false;
    keyMap.current = new Map();
    setLive(false);
    loadThread(sel, true);
    const t = setInterval(() => {
      if (!document.hidden) loadThread(sel);
    }, 1800);
    const vis = () => {
      if (!document.hidden) loadThread(sel);
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [sel, loadThread]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setLive(true), 450);
    return () => clearTimeout(t);
  }, [ready, sel]);
  useEffect(() => {
    if (ready && window.matchMedia("(min-width: 701px)").matches && !document.documentElement.dataset.ios)
      ta.current?.focus();
  }, [ready, sel]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu !== null) {
        setMenu(null);
        if (staff) scroller.current?.querySelector<HTMLElement>(`[data-mid="${menu}"] .ct-bubble`)?.focus();
      } else if (attachMenu) setAttachMenu(false);
      else if (panel) setPanel(null);
      else if (reply) setReply(null);
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [menu, panel, reply, attachMenu, staff]);

  const all = useMemo(() => {
    const used = new Set(keyMap.current.values());
    return [
      ...msgs,
      ...pending.filter(
        (p) =>
          !used.has(p.id) && !msgs.some((m) => m.mine && m.body === p.body && m.at >= p.at - 5000 && m.kind === p.kind),
      ),
    ];
  }, [msgs, pending]);
  // keep the view pinned to the newest message unless the reader scrolled up
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const last = all[all.length - 1];
    if (!didInitial.current && all.length) {
      didInitial.current = true;
      if (unreadFrom !== null && unreadEl.current) {
        stick.current = false;
        unreadEl.current.scrollIntoView({ block: "center" });
        if (el.scrollHeight - el.clientHeight < 40) {
          stick.current = true;
          all.forEach((m) => seenIds.current.add(m.id));
          setBelow(0);
        } else setBelow(all.filter((m) => !m.mine && m.id >= unreadFrom).length);
        return;
      }
    }
    if (stick.current || last?.mine) {
      el.scrollTo({ top: el.scrollHeight, behavior: seenIds.current.size ? "smooth" : "auto" });
      setBelow(0);
    } else {
      const fresh = all.filter((m) => !m.mine && !seenIds.current.has(m.id)).length;
      setBelow(fresh);
    }
    if (stick.current) all.forEach((m) => seenIds.current.add(m.id));
  }, [all, unreadFrom]);
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current && typing.length) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [typing.length]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    if (stick.current) {
      all.forEach((m) => seenIds.current.add(m.id));
      setBelow(0);
    }
  };
  const toBottom = () => {
    const el = scroller.current;
    if (el) {
      stick.current = true;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  };

  const cur = rooms.find((r) => r.id === sel) ?? null;
  const studentQuestions = !!cur?.questions && !staff;
  const [pdfBusy, setPdfBusy] = useState<"" | "download" | "post">("");
  const [pdfNote, setPdfNote] = useState("");
  const qInput = useRef<HTMLInputElement>(null);
  async function exportQuestions(post: boolean) {
    if (!cur) return;
    setPdfBusy(post ? "post" : "download");
    setPdfNote("");
    setErr("");
    try {
      const r = await fetch(`${API}/chat/rooms/${cur.id}/questions-pdf`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ post }),
      });
      if (!r.ok) {
        let m = tr("Could not create the PDF.");
        try {
          m = (await r.json()).message || m;
        } catch {
          /* keep */
        }
        throw new Error(m);
      }
      if (post) {
        const j = await r.json();
        setPdfNote(`PDF with ${j.pages} question${j.pages === 1 ? "" : "s"} posted to the chat.`);
        await loadThread(cur.id);
        loadRooms();
      } else {
        const pages = r.headers.get("X-Pages");
        const blob = await r.blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `Questions - ${cur.title}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        setPdfNote(`PDF downloaded${pages ? ` (${pages} question${pages === "1" ? "" : "s"})` : ""}.`);
      }
    } catch (e: any) {
      setErr(e.message);
    }
    setPdfBusy("");
  }
  // In a questions session a student can paste a screenshot straight from the clipboard.
  useEffect(() => {
    if (!studentQuestions) return;
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) {
        e.preventDefault();
        uploadFileRef.current(f);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [studentQuestions]);
  async function sendBook(b: { id: number; title: string; pageCount?: number | null }) {
    if (!cur) return;
    setBooksPicker(false);
    lastAction.current = Date.now();
    const rt = reply?.id;
    setReply(null);
    const tmp: Msg = {
      id: -Date.now(),
      mine: true,
      senderId: user.id,
      senderName: tr("You"),
      kind: "BOOK",
      body: b.title,
      attach: { kind: "BOOK", name: b.title, bookId: b.id, pages: b.pageCount, available: true },
      deleted: false,
      at: Date.now(),
      reactions: [],
      pending: true,
    };
    setPending((p) => [...p, tmp]);
    stick.current = true;
    try {
      const r = await api<{ id: number }>(token, `/chat/rooms/${cur.id}/messages`, "POST", {
        kind: "BOOK",
        bookId: b.id,
        replyTo: rt,
      });
      keyMap.current.set(r.id, tmp.id);
      await loadThread(cur.id);
      loadRooms();
    } catch (e: any) {
      setErr(e.message);
    }
    setPending((p) => p.filter((x) => x.id !== tmp.id));
  }
  const uploadFileRef = useRef<(f: File) => void>(() => {});
  useEffect(() => {
    uploadFileRef.current = uploadFile;
  });
  async function uploadFile(f: File) {
    if (!cur || !canWrite) return;
    if (f.size > 25 * 1024 * 1024) {
      setErr(tr("Files can be up to 25 MB."));
      return;
    }
    setErr("");
    lastAction.current = Date.now();
    const rt = reply?.id;
    setReply(null);
    stick.current = true;
    const tmp: Msg = {
      id: -Date.now(),
      mine: true,
      senderId: user.id,
      senderName: tr("You"),
      kind: "FILE",
      body: f.name,
      attach: { kind: "FILE", name: f.name, size: f.size, type: f.type },
      deleted: false,
      at: Date.now(),
      reactions: [],
      pending: true,
    };
    setPending((p) => [...p, tmp]);
    try {
      const fd = new FormData();
      fd.append("file", f);
      if (rt) fd.append("replyTo", String(rt));
      const r = await fetch(`${API}/chat/rooms/${cur.id}/files`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!r.ok) {
        let m = tr("Upload failed. Please try again.");
        try {
          m = (await r.json()).message || m;
        } catch {
          /* keep */
        }
        throw new Error(m);
      }
      try {
        const j = await r.json();
        if (j?.id) keyMap.current.set(j.id, tmp.id);
      } catch {
        /* ignore */
      }
      await loadThread(cur.id);
      loadRooms();
    } catch (e: any) {
      setErr(e.message);
    }
    setPending((p) => p.filter((x) => x.id !== tmp.id));
  }
  async function post(kind: "TEXT" | "STICKER", body: string, replyTo?: number) {
    if (!cur) return;
    const tmp: Msg = {
      id: -Date.now(),
      mine: true,
      senderId: user.id,
      senderName: tr("You"),
      kind,
      body,
      deleted: false,
      at: Date.now(),
      reactions: [],
      pending: true,
      replyTo:
        reply && replyTo
          ? {
              id: reply.id,
              senderName: reply.senderName,
              text: reply.kind === "STICKER" ? tr("Sticker {s}", { s: reply.body }) : reply.body,
            }
          : undefined,
    };
    setPending((p) => [...p, tmp]);
    setErr("");
    lastAction.current = Date.now();
    try {
      const r = await api<{ id: number }>(token, `/chat/rooms/${cur.id}/messages`, "POST", { kind, body, replyTo });
      keyMap.current.set(r.id, tmp.id);
      await loadThread(cur.id);
      loadRooms();
    } catch (e: any) {
      setErr(e.message);
    }
    setPending((p) => p.filter((x) => x.id !== tmp.id));
  }
  function sendText() {
    const body = text.trim();
    if (!body) return;
    const rt = reply?.id;
    setText("");
    setReply(null);
    setPanel(null);
    drafts.current[sel ?? 0] = "";
    if (ta.current) {
      ta.current.style.height = "auto";
      ta.current.focus();
    }
    stick.current = true;
    post("TEXT", body, rt);
  }
  function sendSticker(s: string) {
    const rt = reply?.id;
    setReply(null);
    setPanel(null);
    post("STICKER", s, rt);
  }
  function onType(v: string) {
    setText(v);
    const el = ta.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 130) + "px";
    }
    if (cur && v && Date.now() - lastTyping.current > 2500) {
      lastTyping.current = Date.now();
      api(token, `/chat/rooms/${cur.id}/typing`, "POST").catch(() => {});
    }
  }
  async function react(m: Msg, e: string) {
    setMenu(null);
    lastAction.current = Date.now();
    setMsgs((ms) => ms.map((x) => (x.id !== m.id ? x : { ...x, reactions: toggleLocal(x.reactions, e) })));
    try {
      await api(token, `/chat/messages/${m.id}/reaction`, "PUT", { emoji: e });
    } catch (x: any) {
      setErr(x.message);
    }
    if (cur) loadThread(cur.id);
  }
  async function del(m: Msg) {
    setMenu(null);
    lastAction.current = Date.now();
    try {
      await api(token, `/chat/messages/${m.id}`, "DELETE");
      if (cur) {
        loadThread(cur.id);
        loadRooms();
      }
    } catch (x: any) {
      setErr(x.message);
    }
  }
  act.current = { react, del };
  const jump = (id: number) => {
    const el = scroller.current?.querySelector(`[data-mid="${id}"]`);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      setFlash(id);
      setTimeout(() => setFlash(null), 1400);
    }
  };

  const c = copyFor(staff ? "EN" : (lang ?? "EN")).ms;
  const loc = staff || !lang ? undefined : LOCALE[lang];
  const shown = rooms.filter((r) => r.title.toLowerCase().includes(q.trim().toLowerCase()));
  const group = cur?.kind === "GROUP";
  const subtitle = typing.length ? (
    <span className="ct-typing">
      {typing.join(", ")} {uiLang() === "EN" ? `${typing.length > 1 ? "are" : "is"} typing` : tr("typing")}
      <i>.</i>
      <i>.</i>
      <i>.</i>
    </span>
  ) : cur ? (
    group ? (
      `${cur.memberCount} ${plural(cur.memberCount ?? 0, ["member", "members"], "անդամ", ["участник", "участника", "участников"])}`
    ) : cur.otherActive === false ? (
      `${tr(cur.otherRole ?? "")} · ${tr("inactive")}`
    ) : (
      <span className={seenLabel(lastSeen || cur.otherLastSeen || 0, c, loc) === c.msOnline ? "ct-online" : ""}>
        {seenLabel(lastSeen || cur.otherLastSeen || 0, c, loc)}
      </span>
    )
  ) : (
    ""
  );

  // On a phone the chat must end exactly where the bottom menu starts. Fixed rem guesses were wrong on real iPhones
  // (the menu is taller with the home-bar area), so measure the menu and the visible screen instead.
  const ctRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ctRef.current;
    if (!el) return;
    const mq = window.matchMedia("(max-width: 760px)");
    const fit = () => {
      if (!mq.matches) {
        el.style.height = "";
        return;
      }
      const vv = window.visualViewport;
      const nav = document.querySelector(".stf-dock, .st-tabs");
      const bottom = Math.min(
        nav ? nav.getBoundingClientRect().top : window.innerHeight,
        vv ? vv.offsetTop + vv.height : window.innerHeight,
      );
      el.style.height = `${Math.max(280, Math.floor(bottom - el.getBoundingClientRect().top - 8))}px`;
    };
    fit();
    const vv = window.visualViewport;
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    const nav = document.querySelector(".stf-dock, .st-tabs");
    const ro = nav && typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (nav) ro?.observe(nav);
    const t = setTimeout(fit, 300);
    // Focusing the message box makes iOS slide the whole page up; put it back.
    const settle = () => {
      if (!mq.matches) return;
      for (const ms of [50, 250, 600]) setTimeout(() => window.scrollTo(0, 0), ms);
    };
    el.addEventListener("focusin", settle);
    return () => {
      el.removeEventListener("focusin", settle);
      clearTimeout(t);
      ro?.disconnect();
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
    };
  }, [open]);

  return (
    <div className={`page ct-page ${open ? "tm" : ""}`}>
      <div ref={ctRef} className={`ct ${open ? "thread-open" : ""}`}>
        <aside className="ct-list" aria-label={c.msChats}>
          <div className="ct-lhead">
            <h1>{c.msTitle}</h1>
            <span className="ct-lbtns">
              <button
                className={`ct-icon ${bell ? "on" : ""}`}
                onClick={() => setBell((b) => !b)}
                aria-label={c.msAlerts}
                title={c.msAlerts}
              >
                {staff ? <Icon name="bell" /> : "🔔"}
              </button>
              {staff && (
                <button className="ct-icon" onClick={() => setNewGroup(true)} aria-label={c.msNew} title={c.msNew}>
                  {staff ? (
                    <>
                      <Icon name="plus" size={16} />
                      <Icon name="people" />
                    </>
                  ) : (
                    "＋👥"
                  )}
                </button>
              )}
            </span>
            {bell && <AlertSettings onClose={() => setBell(false)} />}
          </div>
          <div className="ct-search">
            <input
              type="search"
              placeholder={c.msSearch}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label={c.msSearch}
            />
          </div>
          {/* staff rows are plain buttons: a "listitem" role would hide that they can be pressed */}
          <div className="ct-rows" role={staff ? undefined : "list"}>
            {shown.map((r) => (
              <button
                key={r.id}
                role={staff ? undefined : "listitem"}
                aria-current={r.id === sel ? "true" : undefined}
                className={`ct-row ${r.id === sel ? "on" : ""}`}
                onClick={() => pick(r.id)}
              >
                <RoomAvatar r={r} />
                <span className="ct-rbody">
                  <b>
                    <span className="t">{r.title}</span>
                    <time>{listTime(r.last?.at ?? 0, c, loc)}</time>
                  </b>
                  <span className="ct-prev">
                    {r.id !== sel && drafts.current[r.id]?.trim() ? (
                      <span>
                        <em className="ct-draft">Draft: </em>
                        {drafts.current[r.id]}
                      </span>
                    ) : (
                      <>
                        {r.last?.mine && <Ticks status={r.last.status} />}
                        <span>
                          {r.last
                            ? `${r.kind === "GROUP" && !r.last.mine ? r.last.sender.split(" ")[0] + ": " : r.last.mine ? c.msYou : ""}${r.last.text}`
                            : r.kind === "GROUP"
                              ? tr("Group created")
                              : r.otherActive === false
                                ? tr("Inactive")
                                : tr("Say hello 👋")}
                        </span>
                      </>
                    )}
                    {r.unread > 0 && <em className="ct-badge">{r.unread}</em>}
                  </span>
                </span>
              </button>
            ))}
            {loaded && !shown.length && (
              <div className="ct-empty">
                <b>{q ? c.msNoResults : user.roles.includes("STUDENT") ? c.msNoTeacher : tr("No chats yet")}</b>
                {q
                  ? tr("Try another name.")
                  : user.roles.includes("STUDENT")
                    ? tr("Your administrator will connect you with your teacher. Your chat will appear here.")
                    : tr("Students attached to you appear here, and you can start a group.")}
              </div>
            )}
          </div>
        </aside>

        <section
          className={`ct-main ${dragging ? "drop" : ""}`}
          onDragOver={(e) => {
            if (cur && canWrite && e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) uploadFile(f);
          }}
        >
          {dragging && (
            <div className="ct-dropzone">
              <b>{tr("Drop to send")}</b>
              <span>{tr("Files up to 25 MB")}</span>
            </div>
          )}
          {!cur ? (
            <div className="ct-empty big">
              <b>{c.msSelect}</b>
              {c.msSelectSub}
            </div>
          ) : (
            <>
              <header className="ct-head">
                <button className="ct-back" onClick={() => setOpen(false)} aria-label={c.msBack}>
                  {staff ? <Icon name="left" /> : "‹"}
                </button>
                <button className="ct-hid" onClick={() => setInfo(true)}>
                  <RoomAvatar r={cur} size={42} />
                  <span>
                    <b>{cur.title}</b>
                    <small>
                      {cur.questions ? (
                        <>
                          {tr("Questions session")} · {subtitle}
                        </>
                      ) : (
                        subtitle
                      )}
                    </small>
                  </span>
                </button>
              </header>
              {cur.questions && staff && (
                <div className="ct-qstaff" role="region" aria-label="Questions session tools">
                  <span>
                    Students send screenshots here. Combine them into one PDF, one question per page, then send it back
                    to the class.
                  </span>
                  <button className="secondary" disabled={!!pdfBusy} onClick={() => exportQuestions(false)}>
                    {pdfBusy === "download" ? tr("Creating…") : "Extract PDF"}
                  </button>
                  <button className="primary" disabled={!!pdfBusy} onClick={() => exportQuestions(true)}>
                    {pdfBusy === "post" ? "Posting…" : "Post PDF to chat"}
                  </button>
                  {pdfNote && <small role="status">{pdfNote}</small>}
                </div>
              )}
              <div
                className={`ct-msgs ct-fade ${live ? "live" : ""} ${menu !== null ? "has-menu" : ""}`}
                key={cur.id}
                ref={scroller}
                onScroll={() => {
                  onScroll();
                  if (menu !== null) setMenu(null);
                }}
                onClick={() => menu !== null && setMenu(null)}
              >
                {!ready && !all.length && (
                  <div className="ct-skel" aria-busy="true">
                    <i className="l" />
                    <i className="r" />
                    <i className="l w" />
                    <i className="r s" />
                  </div>
                )}
                {ready && !all.length && (
                  <div className="ct-empty">
                    <span className="ct-empty-icon" aria-hidden="true">
                      ✉
                    </span>
                    <b>{tr("No messages yet")}</b>
                    {group
                      ? tr("Be the first to write to the group.")
                      : tr("Say hello to {name} 👋", { name: cur.title.split(" ")[0] })}
                  </div>
                )}
                {all.map((m, i) => {
                  const prev = all[i - 1],
                    next = all[i + 1],
                    newDay = !prev || !sameDay(prev.at, m.at);
                  const first = newDay || prev.senderId !== m.senderId || m.at - prev.at > 300000,
                    last = !next || next.senderId !== m.senderId || !sameDay(next.at, m.at) || next.at - m.at > 300000;
                  return (
                    <div key={keyMap.current.get(m.id) ?? m.id} style={{ display: "contents" }}>
                      {newDay && (
                        <div className="ct-day">
                          <span>{dayLabel(m.at, c, loc)}</span>
                        </div>
                      )}
                      {unreadFrom === m.id && (
                        <div className="ct-unread" ref={unreadEl}>
                          <span>{c.msNewMessages}</span>
                        </div>
                      )}
                      <Bubble
                        m={m}
                        first={first}
                        last={last}
                        group={group}
                        flash={flash === m.id}
                        menuOpen={menu === m.id}
                        canDelAny={false}
                        onMenu={() => !m.pending && !m.deleted && setMenu((cur) => (cur === m.id ? null : m.id))}
                        onReact={(e) => act.current.react(m, e)}
                        onReply={() => {
                          setReply(m);
                          setMenu(null);
                          ta.current?.focus();
                        }}
                        onDelete={() => act.current.del(m)}
                        onJump={jump}
                        token={token}
                        onOpenBook={onOpenBook}
                        onOpenTest={onOpenTest}
                        onOpenResult={onOpenResult}
                        onZoom={setLightbox}
                      />
                    </div>
                  );
                })}
                {typing.length > 0 && (
                  <div className="ct-line theirs first last">
                    <div className="ct-typingbubble" role="status" aria-label={`${typing.join(", ")} ${tr("typing")}`}>
                      <i />
                      <i />
                      <i />
                    </div>
                  </div>
                )}
              </div>
              {below > 0 && (
                <button
                  className="ct-down"
                  onClick={toBottom}
                  aria-label={tr("{n} new messages, scroll down", { n: below })}
                >
                  ↓<em>{below}</em>
                </button>
              )}
              {!below && !stick.current && (
                <button className="ct-down plain" onClick={toBottom} aria-label={c.msNewest}>
                  ↓
                </button>
              )}
              {err && (
                <div className="ct-err">
                  <Err msg={err} />
                </div>
              )}
              {!canWrite ? (
                <div className="ct-ro">
                  {tr("This chat is read-only because an account is inactive or no longer connected.")}
                </div>
              ) : studentQuestions ? (
                <footer className="ct-compose ct-qbar">
                  <input
                    ref={qInput}
                    type="file"
                    accept="image/png,image/jpeg"
                    multiple
                    hidden
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      files.forEach((f) => uploadFile(f));
                    }}
                  />
                  <button className="primary" onClick={() => qInput.current?.click()}>
                    {tr("📷 Send a screenshot of your question")}
                  </button>
                  <small>
                    {tr(
                      "You can also paste a screenshot here (Ctrl/⌘ + V). Only screenshots can be sent in this chat.",
                    )}
                  </small>
                </footer>
              ) : (
                <footer className="ct-compose">
                  {reply && (
                    <div className="ct-replybar">
                      <div>
                        <b>{reply.mine ? tr("You") : reply.senderName}</b>
                        <span>{reply.kind === "STICKER" ? tr("Sticker {s}", { s: reply.body }) : reply.body}</span>
                      </div>
                      <button onClick={() => setReply(null)} aria-label={tr("Cancel reply")}>
                        ×
                      </button>
                    </div>
                  )}
                  {panel && (
                    <div className="ct-panel">
                      <div className="ct-ptabs">
                        <button className={panel === "emoji" ? "on" : ""} onClick={() => setPanel("emoji")}>
                          {tr("Emoji")}
                        </button>
                        <button className={panel === "stickers" ? "on" : ""} onClick={() => setPanel("stickers")}>
                          {tr("Stickers")}
                        </button>
                      </div>
                      {panel === "emoji" ? (
                        <div className="ct-egrid">
                          {EMOJI.map((e) => (
                            <button
                              key={e}
                              onClick={() => {
                                onType(text + e);
                                ta.current?.focus();
                              }}
                            >
                              {e}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="ct-sgrid">
                          {STICKERS.map((s) => (
                            <button key={s} onClick={() => sendSticker(s)} aria-label={tr("Send sticker {s}", { s })}>
                              {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="ct-row2">
                    <div className="ct-attachwrap">
                      <button
                        className={`ct-icon ${attachMenu ? "on" : ""}`}
                        onClick={() => {
                          setAttachMenu((v) => !v);
                          setPanel(null);
                        }}
                        aria-label={c.msAttach}
                        aria-expanded={attachMenu}
                      >
                        {staff ? <Icon name="clip" /> : "📎"}
                      </button>
                      {attachMenu && (
                        <div className="ct-attachmenu" role="menu">
                          <button
                            role="menuitem"
                            onClick={() => {
                              setAttachMenu(false);
                              fileInput.current?.click();
                            }}
                          >
                            <span aria-hidden="true">{staff ? <Icon name="upload" size={18} /> : "💻"}</span>From
                            computer
                          </button>
                          <button
                            role="menuitem"
                            onClick={() => {
                              setAttachMenu(false);
                              setBooksPicker(true);
                            }}
                          >
                            <span aria-hidden="true">{staff ? <Icon name="books" size={18} /> : "📚"}</span>
                            {tr("From books")}
                          </button>
                        </div>
                      )}
                      <input
                        ref={fileInput}
                        type="file"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) uploadFile(f);
                        }}
                      />
                    </div>
                    <button
                      className={`ct-icon ${panel ? "on" : ""}`}
                      onClick={() => {
                        setPanel(panel ? null : "emoji");
                        setAttachMenu(false);
                      }}
                      aria-label={c.msEmoji}
                      aria-expanded={!!panel}
                    >
                      {staff ? <Icon name="smile" /> : "☺"}
                    </button>
                    <textarea
                      ref={ta}
                      rows={1}
                      value={text}
                      placeholder={c.msWrite}
                      aria-label={c.msWrite}
                      maxLength={4000}
                      onChange={(e) => onType(e.target.value)}
                      onPaste={(e) => {
                        const f = Array.from(e.clipboardData.files)[0];
                        if (f) {
                          e.preventDefault();
                          uploadFile(f);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendText();
                        }
                      }}
                    />
                    <button className="ct-send" onClick={sendText} disabled={!text.trim()} aria-label={c.msSend}>
                      <svg viewBox="0 0 24 24">
                        <path d="M3 11.5l17-8-6.5 17-2.8-7.2L3 11.5z" fill="currentColor" />
                      </svg>
                    </button>
                  </div>
                </footer>
              )}
            </>
          )}
        </section>
      </div>
      {booksPicker && <BooksPicker token={token} onClose={() => setBooksPicker(false)} onPick={sendBook} />}
      {lightbox && (
        <div className="ct-lightbox" onClick={() => setLightbox("")} role="dialog" aria-label={tr("Image preview")}>
          <button aria-label={tr("Close")}>×</button>
          <img src={lightbox} alt="" />
        </div>
      )}
      {newGroup && (
        <GroupCreate
          token={token}
          meId={user.id}
          onClose={() => setNewGroup(false)}
          onOpen={async (id) => {
            setNewGroup(false);
            await loadRooms();
            pick(id);
          }}
        />
      )}
      {info && cur && (
        <GroupInfo
          token={token}
          room={cur}
          meId={user.id}
          onClose={() => setInfo(false)}
          onChanged={loadRooms}
          onLeft={() => {
            setInfo(false);
            setSel(null);
            setOpen(false);
            picked.current = true;
            loadRooms();
          }}
        />
      )}
    </div>
  );
}

function toggleLocal(rs: Reaction[], e: string): Reaction[] {
  const mineNow = rs.find((r) => r.mine);
  let out = rs.map((r) => (r.mine ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0);
  if (!mineNow || mineNow.emoji !== e) {
    const ex = out.find((r) => r.emoji === e);
    out = ex
      ? out.map((r) => (r.emoji === e ? { ...r, count: r.count + 1, mine: true } : r))
      : [...out, { emoji: e, count: 1, mine: true }];
  }
  return out;
}

const Bubble = memo(
  function Bubble({
    m,
    first,
    last,
    group,
    flash,
    menuOpen,
    onMenu,
    onReact,
    onReply,
    onDelete,
    onJump,
    token,
    onOpenBook,
    onOpenTest,
    onOpenResult,
    onZoom,
  }: {
    m: Msg;
    first: boolean;
    last: boolean;
    group: boolean;
    flash: boolean;
    menuOpen: boolean;
    canDelAny: boolean;
    onMenu: () => void;
    onReact: (e: string) => void;
    onReply: () => void;
    onDelete: () => void;
    onJump: (id: number) => void;
    token: string;
    onOpenTest?: (id: number) => void;
    onOpenResult?: (id: number) => void;
    onOpenBook: (id: number) => void;
    onZoom: (url: string) => void;
  }) {
    const wrap = useRef<HTMLDivElement>(null),
      [down, setDown] = useState(false);
    // open the menu below the bubble when there is no room above it
    useLayoutEffect(() => {
      if (!menuOpen || !wrap.current) return;
      const sc = wrap.current.closest(".ct-msgs");
      if (!sc) return;
      const r = wrap.current.getBoundingClientRect(),
        v = sc.getBoundingClientRect(),
        above = r.top - v.top,
        below = v.bottom - r.bottom;
      setDown(above < 215 && below > above);
    }, [menuOpen]);
    const [dx, setDx] = useState(0),
      touch = useRef<{ x: number; y: number; on: boolean } | null>(null);
    const ts = (e: React.TouchEvent) => {
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false };
    };
    const tm = (e: React.TouchEvent) => {
      const t = touch.current;
      if (!t || m.deleted || m.pending) return;
      const x = e.touches[0].clientX - t.x,
        y = e.touches[0].clientY - t.y;
      if (!t.on && Math.abs(x) > 12 && Math.abs(x) > Math.abs(y) * 1.5 && x < 0) t.on = true;
      if (t.on) setDx(Math.max(-76, x));
    };
    const te = () => {
      const t = touch.current;
      touch.current = null;
      if (t?.on && dx <= -56) {
        onReply();
        if (navigator.vibrate) navigator.vibrate(8);
      }
      setDx(0);
    };
    const lineRef = useRef<HTMLDivElement>(null),
      replyRef = useRef(onReply);
    replyRef.current = onReply;
    // two-finger trackpad swipe (horizontal wheel) on a message starts a reply, like Telegram
    useEffect(() => {
      const el = lineRef.current;
      if (!el || m.deleted || m.pending) return;
      let acc = 0,
        fired = false,
        timer: ReturnType<typeof setTimeout> | undefined;
      const h = (e: WheelEvent) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.2) return;
        e.preventDefault();
        acc = Math.min(92, acc + Math.abs(e.deltaX));
        setDx(-acc);
        if (acc >= 64 && !fired) {
          fired = true;
          replyRef.current();
        }
        clearTimeout(timer);
        timer = setTimeout(() => {
          acc = 0;
          fired = false;
          setDx(0);
        }, 150);
      };
      el.addEventListener("wheel", h, { passive: false });
      return () => {
        el.removeEventListener("wheel", h);
        clearTimeout(timer);
      };
    }, [m.deleted, m.pending]);
    const sticker = m.kind === "STICKER" && !m.deleted,
      big = !m.deleted && m.kind === "TEXT" && bigEmoji(m.body);
    const side = m.mine ? "mine" : "theirs";
    return (
      <div
        ref={lineRef}
        className={`ct-line ${side} ${first ? "first" : ""} ${last ? "last" : ""} ${menuOpen ? "mo" : ""}`}
        data-mid={m.id}
        onTouchStart={ts}
        onTouchMove={tm}
        onTouchEnd={te}
        onTouchCancel={te}
      >
        {dx < -8 && (
          <span
            className="ct-swipe"
            style={{ opacity: Math.min(1, -dx / 56), transform: `scale(${Math.min(1, -dx / 56)})` }}
            aria-hidden
          >
            ↩
          </span>
        )}
        {!m.mine && group && <span className="ct-lav">{last ? <Avatar name={m.senderName} size={30} /> : null}</span>}
        <div
          ref={wrap}
          className={`ct-bwrap ${flash ? "flash" : ""}`}
          style={dx ? { transform: `translateX(${dx}px)`, transition: "none" } : undefined}
        >
          <div
            className={`ct-bubble ${sticker || big ? "bare" : ""} ${m.deleted ? "del" : ""} ${m.pending ? "pend" : ""}`}
            onClick={(e) => {
              if (window.getSelection()?.toString()) return;
              e.stopPropagation();
              onMenu();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter") onMenu();
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!m.pending && !m.deleted) onReact("❤️");
            }}
            aria-label={tr("Message options")}
          >
            {!m.mine && group && first && !sticker && (
              <span className="ct-sender" style={{ color: colorOf(m.senderId) }}>
                {m.senderName}
              </span>
            )}
            {m.replyTo && !m.deleted && (
              <button
                className="ct-quote"
                onClick={(e) => {
                  e.stopPropagation();
                  onJump(m.replyTo!.id);
                }}
              >
                <b>{m.replyTo.senderName}</b>
                <span>{m.replyTo.text}</span>
              </button>
            )}
            {m.deleted ? (
              <span className="ct-deleted">{tr("🚫 Message deleted")}</span>
            ) : m.attach ? (
              <Attachment
                m={m}
                token={token}
                onOpenBook={onOpenBook}
                onOpenTest={onOpenTest}
                onOpenResult={onOpenResult}
                onZoom={onZoom}
                onMenu={onMenu}
              />
            ) : sticker ? (
              <span className="ct-sticker">{m.body}</span>
            ) : (
              <span className={big ? "ct-bigemoji" : "ct-text"}>{linkify(m.body)}</span>
            )}
            <span className="ct-meta">
              <time>{clock(m.at)}</time>
              {m.mine && !m.deleted && <Ticks status={m.status} pending={m.pending} />}
            </span>
          </div>
          {m.reactions.length > 0 && (
            <div className="ct-reacts">
              {m.reactions.map((r) => (
                <button
                  key={r.emoji}
                  className={r.mine ? "mine" : ""}
                  onClick={(e) => {
                    e.stopPropagation();
                    onReact(r.emoji);
                  }}
                  aria-label={`${r.emoji} ${r.count}`}
                >
                  <span>{r.emoji}</span>
                  {r.count > 1 && <i>{r.count}</i>}
                </button>
              ))}
            </div>
          )}
          {menuOpen && (
            <div className={`ct-menu ${down ? "down" : ""}`} onClick={(e) => e.stopPropagation()}>
              <div className="ct-mre">
                {REACTIONS.map((e) => (
                  <button
                    key={e}
                    className={m.reactions.some((r) => r.mine && r.emoji === e) ? "on" : ""}
                    onClick={() => onReact(e)}
                    aria-label={tr("React {e}", { e })}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <div className="ct-mact">
                <button onClick={onReply}>{tr("↩ Reply")}</button>
                {m.kind === "TEXT" && (
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(m.body);
                      onMenu();
                    }}
                  >
                    {tr("⧉ Copy")}
                  </button>
                )}
                {m.mine && (
                  <button className="danger" onClick={onDelete}>
                    {tr("🗑 Delete")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  },
  (a, b) =>
    a.m === b.m &&
    a.first === b.first &&
    a.last === b.last &&
    a.group === b.group &&
    a.flash === b.flash &&
    a.menuOpen === b.menuOpen,
);

/** File / image / book card inside a bubble. */
function Attachment({
  m,
  token,
  onOpenBook,
  onOpenTest,
  onOpenResult,
  onZoom,
  onMenu,
}: {
  m: Msg;
  token: string;
  onOpenBook: (id: number) => void;
  onOpenTest?: (id: number) => void;
  onOpenResult?: (id: number) => void;
  onZoom: (url: string) => void;
  onMenu: () => void;
}) {
  const a = m.attach!;
  const [url, setUrl] = useState(""),
    [reading, setReading] = useState(false),
    [busy, setBusy] = useState(false),
    real = m.id > 0;
  const image = a.kind === "FILE" && (a.type ?? "").startsWith("image/");
  useEffect(() => {
    if (image && real)
      getBlob(token, `/chat/files/${m.id}`)
        .then(setUrl)
        .catch(() => {});
  }, [image, real, token, m.id]);
  async function download() {
    if (!real || busy) return;
    setBusy(true);
    try {
      const u = await getBlob(token, `/chat/files/${m.id}`, true);
      const el = document.createElement("a");
      el.href = u;
      el.download = a.name;
      document.body.appendChild(el);
      el.click();
      el.remove();
    } catch {
      /* ignore */
    }
    setBusy(false);
  }
  if (a.kind === "HW") return <HwCard hw={a.hw} token={token} onOpenBook={onOpenBook} onOpenTest={onOpenTest} />;
  if (a.kind === "RESULT") return <ResultCard body={m.body} attemptId={a.attemptId} onOpenResult={onOpenResult} />;
  if (a.kind === "BOOK")
    return (
      <div className="ct-book">
        <span className="ct-bcover" aria-hidden>
          📖
        </span>
        <span className="ct-binfo">
          <small>BOOK</small>
          <b>{a.name}</b>
          <i>{a.pages ? `${a.pages} pages` : "PDF"}</i>
        </span>
        {a.available === false ? (
          <em>{tr("No longer available")}</em>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenBook(a.bookId!);
            }}
          >
            Open
          </button>
        )}
      </div>
    );
  if (image)
    return (
      <div className="ct-img">
        {url ? (
          <img
            src={url}
            alt={a.name}
            onClick={(e) => {
              e.stopPropagation();
              onZoom(url);
            }}
          />
        ) : (
          <div className="ct-imgph">{m.pending ? tr("Uploading…") : tr("Loading…")}</div>
        )}
        <small>
          {a.name} · {fsize(a.size)}
        </small>
      </div>
    );
  const e = extOf(a.name);
  const isPdf = e === "pdf" && real && !m.pending;
  return (
    <div className="ct-filewrap">
      <button
        className="ct-file"
        onClick={(ev) => {
          ev.stopPropagation();
          if (isPdf) setReading(true);
          else download();
        }}
        aria-label={tr(isPdf ? "Open {name}" : "Download {name}", { name: a.name })}
      >
        <span className="ct-ficon" style={{ background: extColor(e) }}>
          {m.pending ? <i className="ct-spin" /> : e.toUpperCase()}
        </span>
        <span className="ct-finfo">
          <b>{a.name}</b>
          <small>
            {m.pending
              ? tr("Uploading…")
              : busy
                ? tr("Downloading…")
                : tr(isPdf ? "{size} · tap to open" : "{size} · tap to download", { size: fsize(a.size) })}
          </small>
        </span>
      </button>
      {!m.pending && (
        <span className="ct-fbtns">
          {isPdf && (
            <button
              className="ct-fbtn"
              onClick={(ev) => {
                ev.stopPropagation();
                download();
              }}
              aria-label={tr("Download {name}", { name: a.name })}
              title={tr("Download")}
            >
              ⬇
            </button>
          )}
          <button
            className="ct-fbtn"
            onClick={(ev) => {
              ev.stopPropagation();
              onMenu();
            }}
            aria-label={tr("Message options")}
            title={tr("More")}
          >
            ⋯
          </button>
        </span>
      )}
      {reading &&
        createPortal(
          <div onClick={(ev) => ev.stopPropagation()}>
            <PdfViewer
              title={a.name}
              initialPage={1}
              load={async () => {
                const r = await fetch(`${API}/chat/files/${m.id}`, { headers: { Authorization: `Bearer ${token}` } });
                if (!r.ok) throw new Error("file");
                return r.arrayBuffer();
              }}
              onPage={() => {}}
              onClose={() => setReading(false)}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

function BooksPicker({
  token,
  onClose,
  onPick,
}: {
  token: string;
  onClose: () => void;
  onPick: (b: { id: number; title: string; pageCount?: number | null }) => void;
}) {
  const [books, setBooks] = useState<
      { id: number; title: string; description: string; pageCount?: number | null; sizeBytes: number }[] | null
    >(null),
    [q, setQ] = useState(""),
    [err, setErr] = useState("");
  useEffect(() => {
    api(token, "/books")
      .then(setBooks)
      .catch((e) => setErr(e.message));
  }, [token]);
  const list = (books ?? []).filter((b) =>
    `${b.title} ${b.description}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <Modal title={tr("Send a book")} onClose={onClose}>
      <input
        className="ct-psearch"
        type="search"
        placeholder={tr("Search books")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label={tr("Search books")}
        autoFocus
      />
      <Err msg={err} />
      <div className="ct-booklist">
        {list.map((b) => (
          <button key={b.id} onClick={() => onPick(b)}>
            <span className="ct-bcover" aria-hidden>
              📖
            </span>
            <span>
              <b>{b.title}</b>
              <small>
                {b.pageCount ? `${b.pageCount} pages · ` : ""}
                {fsize(b.sizeBytes)}
              </small>
            </span>
          </button>
        ))}
        {books && !list.length && (
          <p className="ac-muted" style={{ padding: 12 }}>
            {books.length ? tr("No book matches your search.") : tr("There are no books available to send yet.")}
          </p>
        )}
        {!books && !err && (
          <p className="ac-muted" style={{ padding: 12 }}>
            {tr("Loading books…")}
          </p>
        )}
      </div>
      <p className="ac-muted" style={{ marginBottom: 0 }}>
        {tr("Sending a book also lets the students in this chat open it.")}
      </p>
    </Modal>
  );
}

function usePeople(token: string, meId: number) {
  const [people, setPeople] = useState<Person[] | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    api<Person[]>(token, "/acc/users?status=ACTIVE")
      .then((p) => setPeople(p.filter((x) => x.id !== meId && x.activated)))
      .catch((e) => setErr(e.message));
  }, [token, meId]);
  return { people, err };
}
function Picker({ people, value, onChange }: { people: Person[]; value: number[]; onChange: (v: number[]) => void }) {
  const [q, setQ] = useState("");
  const list = people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <input
        className="ct-psearch"
        type="search"
        placeholder={tr("Search people")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label={tr("Search people")}
      />
      <div className="ac-picker" style={{ maxHeight: 250 }}>
        {list.map((p) => (
          <label className="ac-pick" key={p.id}>
            <input
              type="checkbox"
              checked={value.includes(p.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))}
            />
            <Avatar name={p.name} size={28} />
            {p.name}
            <small>{p.role === "STUDENT" ? tr("Student") : p.role === "ADMIN" ? tr("Admin") : tr("Teacher")}</small>
          </label>
        ))}
        {!list.length && (
          <p className="ac-muted" style={{ padding: 10 }}>
            {people.length ? tr("No one matches.") : tr("No people available to add.")}
          </p>
        )}
      </div>
    </>
  );
}
function GroupCreate({
  token,
  meId,
  onClose,
  onOpen,
}: {
  token: string;
  meId: number;
  onClose: () => void;
  onOpen: (id: number) => void;
}) {
  const { people, err: perr } = usePeople(token, meId);
  const [groups, setGroups] = useState<{ name: string; userIds: number[]; count: number }[]>([]);
  const [title, setTitle] = useState(""),
    [sel, setSel] = useState<number[]>([]),
    [found, setFound] = useState<{ id: number; kind: string; title: string } | null>(null),
    [qmode, setQmode] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    api(token, "/acc/student-groups")
      .then(setGroups)
      .catch(() => {});
  }, [token]);
  // ask the server whether a chat with exactly these people already exists (the direct chat for one person, or an identical group)
  useEffect(() => {
    setFound(null);
    if (!sel.length || qmode) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await api(token, "/chat/lookup", "POST", { memberIds: sel });
        if (live) setFound(r.found ? r : null);
      } catch {
        /* ignore */
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [sel, token, qmode]);
  const known = new Set((people ?? []).map((p) => p.id));
  const toggleGroup = (ids: number[]) => {
    const usable = ids.filter((i) => known.has(i));
    const all = usable.every((i) => sel.includes(i));
    setSel(all ? sel.filter((i) => !usable.includes(i)) : [...new Set([...sel, ...usable])]);
  };
  const names = (people ?? []).filter((p) => sel.includes(p.id));
  async function go() {
    if (found) {
      onOpen(found.id);
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ id: number }>(token, "/chat/groups", "POST", {
        title,
        memberIds: sel,
        mode: qmode ? "QUESTIONS" : "CHAT",
      });
      onOpen(r.id);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={tr("New chat")} onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        {tr("Pick one person to open your chat with them, or several people to start a group.")}
      </p>
      {groups.length > 0 && (
        <div className="ct-sgroups" role="group" aria-label={tr("Student groups")}>
          <span>{tr("Student groups")}</span>
          {groups.map((g) => {
            const usable = g.userIds.filter((i) => known.has(i));
            const on = usable.length > 0 && usable.every((i) => sel.includes(i));
            return (
              <button
                key={g.name}
                className={on ? "on" : ""}
                onClick={() => toggleGroup(g.userIds)}
                disabled={!usable.length}
                title={tr("Add everyone in {name}", { name: g.name })}
              >
                {g.name} <i>{usable.length}</i>
              </button>
            );
          })}
        </div>
      )}
      {names.length > 0 && (
        <div className="ct-selchips">
          {names.map((p) => (
            <span key={p.id}>
              <Avatar name={p.name} size={22} />
              {p.name.split(" ")[0]}
              <button
                onClick={() => setSel(sel.filter((i) => i !== p.id))}
                aria-label={tr("Remove {name}", { name: p.name })}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="ac-field">
        <span>
          {tr("People")} <small>{tr("{n} selected", { n: sel.length })}</small>
        </span>
        {people ? (
          <Picker people={people} value={sel} onChange={setSel} />
        ) : (
          <p className="ac-muted">{perr || tr("Loading…")}</p>
        )}
      </div>
      {found && (
        <div className="ct-found" role="status">
          <b>
            {found.kind === "DIRECT"
              ? tr("You already have a chat with {name}.", { name: found.title })
              : tr("A group with exactly these people already exists: “{name}”.", { name: found.title })}
          </b>
          <span>{tr("We will open it instead of creating a duplicate.")}</span>
        </div>
      )}
      {sel.length > 1 && (
        <label className="ct-qopt">
          <input type="checkbox" checked={qmode} onChange={(e) => setQmode(e.target.checked)} />
          <span>
            <b>{tr("Questions session")}</b>
            <small>
              {tr(
                "For a class: students can only send screenshots of their problems. You combine them into one PDF and send it back.",
              )}
            </small>
          </span>
        </label>
      )}
      {sel.length > 0 && !found && (
        <label className="ac-field">
          <span>{qmode ? "Session name" : "Group name"}</span>
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={qmode ? "e.g. Class 12 Dec: questions" : "e.g. Tue/Thu SAT Math"}
            maxLength={80}
          />
        </label>
      )}
      <Err msg={err} />
      <div className="ac-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          {tr("Cancel")}
        </button>
        <button className="primary" onClick={go} disabled={busy || !sel.length || (!found && title.trim().length < 2)}>
          {busy
            ? tr("Creating…")
            : found
              ? found.kind === "DIRECT"
                ? tr("Open chat")
                : tr("Open group")
              : qmode
                ? tr("Start questions session")
                : tr("Create group")}
        </button>
      </div>
    </Modal>
  );
}
function GroupInfo({
  token,
  room,
  meId,
  onClose,
  onChanged,
  onLeft,
}: {
  token: string;
  room: Room;
  meId: number;
  onClose: () => void;
  onChanged: () => void;
  onLeft: () => void;
}) {
  const [info, setInfo] = useState<Info | null>(null),
    [err, setErr] = useState(""),
    [title, setTitle] = useState(room.title),
    [adding, setAdding] = useState(false),
    [sel, setSel] = useState<number[]>([]);
  const { people } = usePeople(token, meId);
  const load = useCallback(async () => {
    try {
      const i = await api<Info>(token, `/chat/rooms/${room.id}/info`);
      setInfo(i);
      setTitle(i.title);
    } catch (e: any) {
      setErr(e.message);
    }
  }, [token, room.id]);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (fn: () => Promise<unknown>) => {
    setErr("");
    try {
      await fn();
      await load();
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const candidates = (people ?? []).filter((p) => !info?.members.some((m) => m.id === p.id));
  return (
    <Modal title={room.kind === "GROUP" ? tr("Group info") : tr("Chat info")} onClose={onClose}>
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
        <RoomAvatar r={room} size={64} />
        <div style={{ flex: 1 }}>
          {info?.canManage ? (
            <div style={{ display: "flex", gap: 8 }}>
              <input
                className="ct-psearch"
                style={{ margin: 0 }}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                aria-label={tr("Group name")}
              />
              <button
                className="secondary"
                disabled={title.trim() === room.title || title.trim().length < 2}
                onClick={() => run(() => api(token, `/chat/rooms/${room.id}`, "PUT", { title }))}
              >
                {tr("Save")}
              </button>
            </div>
          ) : (
            <h3 style={{ margin: 0, fontFamily: "var(--font-serif)", fontSize: 22 }}>{info?.title ?? room.title}</h3>
          )}
          <small className="ac-muted">
            {info
              ? `${info.members.length} ${plural(info.members.length, ["member", "members"], "անդամ", ["участник", "участника", "участников"])}${info.createdBy ? ` · ${tr("created by {name}", { name: info.createdBy })}` : ""}`
              : ""}
          </small>
        </div>
      </div>
      <Err msg={err} />
      <div className="ac-picker" style={{ maxHeight: 280, background: "#fff" }}>
        {info?.members.map((m) => (
          <div className="ac-pick" key={m.id} style={{ cursor: "default" }}>
            <Avatar name={m.name} size={30} />
            <span>
              {m.name}
              {m.id === meId ? " " + tr("(you)") : ""}
              {m.status !== "ACTIVE" ? " · " + tr("inactive") : ""}
            </span>
            <small>{m.owner ? tr("Owner") : tr(m.role)}</small>
            {info.canManage && m.id !== meId && room.kind === "GROUP" && (
              <button
                className="ac-link danger"
                onClick={() => run(() => api(token, `/chat/rooms/${room.id}/members/${m.id}`, "DELETE"))}
              >
                {tr("Remove")}
              </button>
            )}
          </div>
        ))}
      </div>
      {info?.canManage &&
        room.kind === "GROUP" &&
        (adding ? (
          <div style={{ marginTop: 14 }}>
            <Picker people={candidates} value={sel} onChange={setSel} />
            <div className="ac-actions" style={{ marginTop: 10 }}>
              <button
                className="secondary"
                onClick={() => {
                  setAdding(false);
                  setSel([]);
                }}
              >
                {tr("Cancel")}
              </button>
              <button
                className="primary"
                disabled={!sel.length}
                onClick={() =>
                  run(async () => {
                    await api(token, `/chat/rooms/${room.id}/members`, "POST", { userIds: sel });
                    setAdding(false);
                    setSel([]);
                  })
                }
              >
                {tr("Add {n}", { n: sel.length || "" })}
              </button>
            </div>
          </div>
        ) : (
          <div className="ac-actions" style={{ justifyContent: "flex-start", marginTop: 12 }}>
            <button className="secondary" onClick={() => setAdding(true)}>
              {tr("＋ Add people")}
            </button>
          </div>
        ))}
      {room.kind === "GROUP" && (
        <div className="ac-actions" style={{ justifyContent: "flex-start", marginTop: 14 }}>
          <button
            className="ac-link danger"
            onClick={async () => {
              try {
                await api(token, `/chat/rooms/${room.id}/members/${meId}`, "DELETE");
                onLeft();
              } catch (e: any) {
                setErr(e.message);
              }
            }}
          >
            {tr("Leave group")}
          </button>
        </div>
      )}
    </Modal>
  );
}

/** Assignment card: items are clickable; a student can mark it done and the teacher is told in this chat. */
/** The assignment card's own words. Students read them in their language; the staff screens are English. */
const HW_TEXT = {
  en: {
    kind: "ASSIGNMENT",
    due: "DUE",
    finished: "Finished",
    progress: "In progress",
    test: "Practice test",
    opened: "Opened",
    rec: "Recording",
    book: "Book",
    open: "Open",
    undo: "✓ Done · undo",
    done: { mark: "Mark as done", confirm: "Done with everything?", notYet: "Not yet", yes: "Yes, done" },
    from: "From",
  },
  hy: {
    kind: "ԱՌԱՋԱԴՐԱՆՔ",
    due: "ՎԵՐՋՆԱԺԱՄԿԵՏ",
    finished: "Ավարտված",
    progress: "Ընթացքի մեջ",
    test: "Փորձնական թեստ",
    opened: "Բացված",
    rec: "Տեսագրություն",
    book: "Գիրք",
    open: "Բացել",
    undo: "✓ Արված է · հետարկել",
    done: { mark: "Նշել որպես կատարված", confirm: "Ամեն ինչ արե՞լ եք", notYet: "Դեռ ոչ", yes: "Այո, արված է" },
    from: "Ուսուցիչ՝",
  },
  ru: {
    kind: "ЗАДАНИЕ",
    due: "СРОК",
    finished: "Завершено",
    progress: "В процессе",
    test: "Пробный тест",
    opened: "Открыто",
    rec: "Запись",
    book: "Книга",
    open: "Открыть",
    undo: "✓ Готово · отменить",
    done: { mark: "Отметить выполненным", confirm: "Всё сделано?", notYet: "Ещё нет", yes: "Да, сделано" },
    from: "От:",
  },
};

function HwCard({
  hw,
  token,
  onOpenBook,
  onOpenTest,
}: {
  hw: any;
  token: string;
  onOpenBook: (id: number) => void;
  onOpenTest?: (id: number) => void;
}) {
  const [local, setLocal] = useState<boolean | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setLocal(null);
  }, [hw?.done]);
  if (!hw || hw.removed)
    return (
      <div className="ct-hw">
        <small className="k">ASSIGNMENT</small>
        <em className="ac-muted">This assignment was removed.</em>
      </div>
    );
  const done = local ?? !!hw.done;
  async function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    setBusy(true);
    try {
      await api(token, `/hw/${hw.id}/done`, "POST", { done: !done });
      setLocal(!done);
    } catch {
      /* the next refresh shows the truth */
    }
    setBusy(false);
  }
  const lang = document.documentElement.lang;
  const w = HW_TEXT[lang === "hy" || lang === "ru" ? lang : "en"];
  const note = (i: any) =>
    i.kind === "TEST"
      ? i.done
        ? i.pct != null
          ? `${w.finished} · ${i.pct}%`
          : w.finished
        : i.inProgress
          ? w.progress
          : w.test
      : i.kind === "REC"
        ? i.done
          ? w.opened
          : w.rec
        : i.done
          ? w.opened
          : w.book;
  return (
    <div className="ct-hw">
      <small className="k">
        {w.kind}
        {hw.due
          ? ` · ${w.due} ${new Date(hw.due).toLocaleDateString(lang === "en" ? [] : lang, { day: "numeric", month: "short" }).toUpperCase()}`
          : ""}
      </small>
      <b className="t">{hw.title}</b>
      {hw.instructions && <span className="ct-text">{hw.instructions}</span>}
      {hw.items.map((i: any, k: number) => (
        <button
          key={k}
          className={`hw-item ${i.done ? "ok" : ""}`}
          disabled={i.available === false}
          onClick={(e) => {
            e.stopPropagation();
            if (i.kind === "BOOK") onOpenBook(i.refId);
            else if (i.kind === "BANK") location.hash = "#/qbank";
            else if (i.kind === "REC") location.hash = "#/recordings";
            else onOpenTest?.(i.refId);
          }}
        >
          <span className={`hw-ico ${i.kind.toLowerCase()}`} aria-hidden>
            {i.kind === "BOOK" ? "📖" : i.kind === "BANK" ? "🗂" : i.kind === "REC" ? "🎬" : "⏱"}
          </span>
          <span>
            <b>{i.title}</b>
            <small>{note(i)}</small>
          </span>
          <i>{i.done ? "✓" : w.open}</i>
        </button>
      ))}
      {hw.mine && (
        <div className="ct-hwfoot">
          {done ? (
            <button type="button" className="hw-donebtn" onClick={toggle} disabled={busy}>
              {w.undo}
            </button>
          ) : (
            <DoneButton
              labels={w.done}
              busy={busy}
              onConfirm={() => toggle({ stopPropagation() {} } as React.MouseEvent)}
            />
          )}
        </div>
      )}
      {!hw.mine && <small className="ac-muted">{hw.teacher ? `${w.from} ${hw.teacher}` : ""}</small>}
    </div>
  );
}

/** Practice-test result for the teacher, with the main numbers. */
function ResultCard({
  body,
  attemptId,
  onOpenResult,
}: {
  body: string;
  attemptId?: number;
  onOpenResult?: (id: number) => void;
}) {
  let r: any = null;
  try {
    r = JSON.parse(body);
  } catch {
    /* ignore */
  }
  if (!r) return <span className="ct-text">{tr("Practice test finished.")}</span>;
  const mins = Math.max(1, Math.round((r.seconds || 0) / 60));
  return (
    <div className="ct-res">
      <small className="k">{tr("PRACTICE TEST FINISHED")}</small>
      <b className="t">
        {r.student} · {r.test}
      </b>
      <div className="big">
        <strong>{r.pct}%</strong>
        <span>{tr("{a} of {b} correct", { a: r.correct, b: r.total })}</span>
      </div>
      <ul>
        {r.sections?.map((s: any) => (
          <li key={s.name}>
            <span>{s.name}</span>
            <b>
              {s.correct}/{s.total}
            </b>
          </li>
        ))}
        <li>
          <span>{tr("Time")}</span>
          <b>{tr("{n} min", { n: mins })}</b>
        </li>
        {r.unanswered > 0 && (
          <li>
            <span>{tr("Left blank")}</span>
            <b>{r.unanswered}</b>
          </li>
        )}
      </ul>
      {r.weak?.length > 0 && (
        <div className="weak">
          {tr("Most missed:")}{" "}
          {r.weak.map((w: any, i: number) => (
            <span key={i}>
              {i ? ", " : ""}
              <em>{w.skill}</em> ({w.wrong}/{w.total})
            </span>
          ))}
        </div>
      )}
      {r.assignments?.length > 0 && (
        <div className="weak">
          {tr("For assignment:")} <em>{r.assignments[0]}</em>
        </div>
      )}
      {attemptId && onOpenResult && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpenResult(attemptId);
          }}
        >
          {tr("See every question")}
        </button>
      )}
    </div>
  );
}
