"use client";
import "./learning-student.css";
import type { ReactNode } from "react";
import type { Lang } from "../shell/student-copy";

/** Shared pieces of the student learning-resource screens (Books, Recordings, Assignments). Student shell only. */

export const localeOf = (lang: Lang) => (lang === "HY" ? "hy-AM" : lang === "RU" ? "ru-RU" : "en-GB");

export const shortDate = (iso: string | number | null | undefined, lang: Lang, opts?: Intl.DateTimeFormatOptions) => {
  if (iso == null || iso === "") return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(localeOf(lang), opts ?? { day: "numeric", month: "short", year: "numeric" });
};

/** Page heading: title, one sentence about the page, and an optional quiet note (e.g. who decides what appears). */
export function LrHead({ title, intro, note }: { title: string; intro: string; note?: string }) {
  return (
    <header className="lr-head">
      <h1>{title}</h1>
      <p>{intro}</p>
      {note && <p className="lr-note">{note}</p>}
    </header>
  );
}

export type Chip<K extends string> = { key: K; label: string; count: number };

/** Filter chips with counts. The chips are buttons that toggle a single choice (aria-pressed), like the practice-test filters. */
export function LrChips<K extends string>({
  chips,
  value,
  onChange,
  label,
}: {
  chips: Chip<K>[];
  value: K;
  onChange: (k: K) => void;
  label: string;
}) {
  return (
    <div className="lr-chips" role="group" aria-label={label}>
      {chips.map((c) => (
        <button key={c.key} type="button" aria-pressed={value === c.key} onClick={() => onChange(c.key)}>
          {c.label}
          <span>{c.count}</span>
        </button>
      ))}
    </div>
  );
}

export function LrSearch({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <label className="lr-search">
      <span className="lr-sr">{label}</span>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <path d="m12.5 12.5 4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

export function LrSkeleton({ label, count = 6, variant }: { label: string; count?: number; variant: "card" | "row" }) {
  return (
    <div className={`lr-skel lr-skel-${variant}`} role="status" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function LrState({
  title,
  body,
  action,
  tone,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  tone?: "error";
}) {
  return (
    <div className={`lr-state${tone === "error" ? " is-error" : ""}`} role={tone === "error" ? "alert" : undefined}>
      <b>{title}</b>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

/** A thin progress bar. `value` is 0..100; `label` is read to screen readers. */
export function LrBar({ value, label, tone }: { value: number; label: string; tone?: "done" }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`lr-bar${tone === "done" ? " is-done" : ""}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
    >
      <i style={{ width: `${v}%` }} />
    </div>
  );
}
