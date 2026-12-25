"use client";
import type { ReactNode } from "react";
import "./assess.css";
import { arrowNav } from "../shared/useDialog";
import { Icon } from "./icons";

/** Shared pieces of the staff Question Bank, Practice Tests and Assignments screens. */

export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Used both as the accessible name and as the placeholder. */
  label: string;
}) {
  return (
    <div className="as-search">
      <Icon name="search" size={18} />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** One choice out of a few, shown as chips with their counts. */
export function Chips<K extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: K;
  onChange: (k: K) => void;
  options: { key: K; label: string; count?: number }[];
}) {
  return (
    <div className="as-chips" role="radiogroup" aria-label={label} onKeyDown={(e) => arrowNav(e, "button")?.click()}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          tabIndex={value === o.key ? 0 : -1}
          onClick={() => onChange(o.key)}
        >
          {o.label}
          {o.count !== undefined && <span>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Fail({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="as-fail" role="alert">
      <Icon name="alert" size={20} />
      <span>{message}</span>
      <button type="button" className="as-btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function Skeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="as-skel" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="as-empty">
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
