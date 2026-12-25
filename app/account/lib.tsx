"use client";
import { tr } from "../shared/ui-text";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { API } from "../config";
import "./account.css";

export type Teacher = { id: number; name: string; status?: string; email?: string; phone?: string };
export type Score = {
  id: number;
  takenOn: string;
  kind: string;
  math: number | null;
  rw: number | null;
  total: number;
  note: string;
};
export type Person = {
  id: number;
  name: string;
  email: string;
  phone: string;
  language: string;
  roles: string[];
  role: "ADMIN" | "TEACHER" | "STUDENT";
  status: "ACTIVE" | "INACTIVE";
  activated: boolean;
  contactPref: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  profileComplete: boolean;
  createdAt: number;
  lastLoginAt: number;
  deactivatedAt: number;
  mustChangePassword: boolean;
  payCard?: string;
  payCardHolder?: string;
  teachers?: Teacher[];
  students?: Teacher[];
  studentCount?: number;
  scoreCount?: number;
  latestScore?: { total: number; takenOn: string } | null;
  lastPracticeAt?: number;
  scores?: Score[];
};

/** Calls the API and throws an Error carrying the server's plain-language message. */
export async function api<T = any>(token: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    let m = "Something went wrong. Please try again.";
    try {
      const j = await r.json();
      if (j?.message) m = j.message;
    } catch {
      /* keep default */
    }
    throw new Error(m);
  }
  const t = await r.text();
  return (t ? JSON.parse(t) : null) as T;
}

export const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
/** `loc` is the chosen language of a student; staff screens leave it out and follow the browser. */
export const fmtDate = (s: string | number, loc?: string) =>
  s ? new Date(s).toLocaleDateString(loc ?? [], { day: "numeric", month: "short", year: "numeric" }) : "—";
export function ago(ms: number, loc?: string) {
  if (!ms) return loc && loc !== "en" ? "—" : "Never";
  const d = Math.floor((Date.now() - ms) / 1000);
  if (loc && loc !== "en") {
    const rel = new Intl.RelativeTimeFormat(loc, { numeric: "auto" });
    if (d < 3600) return rel.format(-Math.floor(d / 60), "minute");
    if (d < 86400) return rel.format(-Math.floor(d / 3600), "hour");
    return d < 30 * 86400 ? rel.format(-Math.floor(d / 86400), "day") : fmtDate(ms, loc);
  }
  if (d < 60) return "Just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  const days = Math.floor(d / 86400);
  return days === 1 ? "Yesterday" : days < 30 ? `${days} days ago` : fmtDate(ms);
}
export const KINDS: Record<string, string> = {
  OFFICIAL: "SAT-style",
  PRACTICE: "Practice test",
  DIAGNOSTIC: "Diagnostic",
  OTHER: "Other",
};
const hue = (n: string) => [...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 4;

export const Avatar = ({ name, size = 36 }: { name: string; size?: number }) => (
  <span className={`ac-av ac-av${hue(name)}`} style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
    {initials(name)}
  </span>
);
export const StatusPill = ({ status, activated = true }: { status: string; activated?: boolean }) =>
  status === "ACTIVE" && !activated ? (
    <span className="ac-pill wait">Invited</span>
  ) : (
    <span className={`ac-pill ${status === "ACTIVE" ? "on" : "off"}`}>
      {status === "ACTIVE" ? "Active" : "Inactive"}
    </span>
  );
export const PREFS: Record<string, string> = { EMAIL: "Email", WHATSAPP: "WhatsApp", PHONE: "Phone call" };
export const RolePill = ({ role }: { role: string }) => (
  <span className={`ac-role ${role.toLowerCase()}`}>
    {role === "ADMIN" ? "Admin" : role === "TEACHER" ? "Teacher" : "Student"}
  </span>
);

export function useToast() {
  const [msg, setMsg] = useState("");
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(""), 3000);
  };
  useEffect(
    () => () => {
      if (t.current) clearTimeout(t.current);
    },
    [],
  );
  return {
    flash,
    toast: msg ? (
      <div className="toast" role="status">
        ✓ {msg}
      </div>
    ) : null,
  };
}

export function Modal({
  title,
  onClose,
  children,
  wide,
  busy,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  busy?: boolean;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose, busy]);
  return (
    <div
      className="ac-back"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section className={`ac-modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="ac-x" onClick={onClose} disabled={busy} aria-label="Close">
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="ac-field">
    <span>
      {label}
      {hint && <small>{hint}</small>}
    </span>
    {children}
  </label>
);
export const Err = ({ msg }: { msg: string }) =>
  msg ? (
    <div className="ac-err" role="alert">
      {msg}
    </div>
  ) : null;

/** Confirmation after an invitation or reset email was sent. In test mode it also shows the code, since no mail server is connected yet. */
export function InviteSent({
  title,
  email,
  devCode,
  kind,
  onDone,
}: {
  title: string;
  email: string;
  devCode?: string;
  kind: "invite" | "reset";
  onDone: () => void;
}) {
  return (
    <div className="ac-creds">
      <div className="ac-creds-ok">✉</div>
      <h3>{title}</h3>
      <p>
        {kind === "invite" ? (
          <>
            We emailed <b>{email}</b> a 6-digit activation code, valid for 7 days. They choose their own password and
            confirm their phone and contact details at first login.
          </>
        ) : (
          <>
            We emailed <b>{email}</b> a 6-digit reset code, valid for 60 minutes. They were signed out.
          </>
        )}
      </p>
      {devCode && (
        <div className="ac-dev">
          <b>Test mode:</b> email sending is not connected yet. The code that would be emailed is
          <strong>{devCode}</strong>
          <small>It is also listed under “Test-mode emails”.</small>
        </div>
      )}
      <div className="ac-actions" style={{ justifyContent: "center" }}>
        <button className="primary" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/** Score history as a small line chart (oldest to newest). */
export function ScoreTrend({ scores, loc }: { scores: Score[]; loc?: string }) {
  const pts = [...scores].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  if (!pts.length) return null;
  const W = 520,
    H = 150,
    P = 28;
  const lo = Math.min(...pts.map((p) => p.total)),
    hi = Math.max(...pts.map((p) => p.total));
  const min = Math.max(0, Math.floor((lo - 40) / 50) * 50),
    max = Math.ceil((hi + 40) / 50) * 50;
  const x = (i: number) => (pts.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (pts.length - 1)),
    y = (v: number) => H - P - ((v - min) / (max - min || 1)) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.total)}`).join(" ");
  return (
    <svg
      className="ac-trend"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={tr("Score trend from {a} to {b}", { a: pts[0].total, b: pts[pts.length - 1].total })}
    >
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}>
          <line x1={P} x2={W - P} y1={y(v)} y2={y(v)} className="grid" />
          <text x={P - 6} y={y(v) + 4} textAnchor="end">
            {Math.round(v)}
          </text>
        </g>
      ))}
      {pts.length > 1 && <path d={d} className="line" />}
      {pts.map((p, i) => (
        <g key={p.id}>
          <circle cx={x(i)} cy={y(p.total)} r="5" className="dot" />
          <text x={x(i)} y={y(p.total) - 11} textAnchor="middle" className="val">
            {p.total}
          </text>
          <text x={x(i)} y={H - 6} textAnchor="middle">
            {fmtDate(p.takenOn, loc).replace(/,? \d{4}$/, "")}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function ScoreTable({
  scores,
  onDelete,
  loc,
}: {
  scores: Score[];
  onDelete?: (s: Score) => void;
  loc?: string;
}) {
  if (!scores.length) return <p className="ac-muted">No scores recorded yet.</p>;
  return (
    <div className="ac-scores">
      {scores.map((s, i) => {
        const prev = scores[i + 1],
          diff = prev ? s.total - prev.total : 0;
        return (
          <div className="ac-score" key={s.id}>
            <div className="when">
              <b>{fmtDate(s.takenOn, loc)}</b>
              <small>{tr(KINDS[s.kind] ?? s.kind)}</small>
            </div>
            <div className="parts">
              {s.math != null && (
                <span>
                  Math <b>{s.math}</b>
                </span>
              )}
              {s.rw != null && (
                <span>
                  R&amp;W <b>{s.rw}</b>
                </span>
              )}
            </div>
            <div className="total">
              <strong>{s.total}</strong>
              {prev && diff !== 0 && (
                <small className={diff > 0 ? "up" : "down"}>
                  {diff > 0 ? "▲" : "▼"} {Math.abs(diff)}
                </small>
              )}
            </div>
            {s.note && <p className="note">{s.note}</p>}
            {onDelete && (
              <button
                className="ac-link danger"
                onClick={() => onDelete(s)}
                aria-label={`Delete score from ${fmtDate(s.takenOn)}`}
              >
                Delete
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
