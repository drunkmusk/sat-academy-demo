"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./calendar.css";
import { today as yerevanToday } from "./today";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => new Date(s + "T12:00:00");
const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** A calm month calendar in a popover (a sheet on phones). Closes when a day is picked, on Escape, or on a tap outside. Weeks start on Monday. */
export default function CalendarPicker({
  value,
  onChange,
  label = "Pick a date",
  children,
  marks,
  min,
  field,
  clearable,
}: {
  value: string;
  onChange: (iso: string) => void;
  label?: string;
  children?: ReactNode;
  marks?: Record<string, "p" | "a" | "e">;
  min?: string;
  field?: string;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [view, setView] = useState(() => parse(value || yerevanToday())),
    box = useRef<HTMLDivElement>(null),
    today = yerevanToday();
  useEffect(() => {
    if (open) setView(parse(value || iso(new Date())));
  }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("touchstart", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const y = view.getFullYear(),
    m = view.getMonth(),
    first = new Date(y, m, 1, 12),
    lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(y, m, 1 - lead + i, 12));
  const go = (months: number) => setView(new Date(y, m + months, 1, 12));
  const title = view.toLocaleDateString([], { month: "long", year: "numeric" });
  return (
    <div className={`cp ${field !== undefined ? "cp-isfield" : ""}`} ref={box}>
      {field !== undefined ? (
        <div className="cp-fieldwrap">
          <button
            type="button"
            className={`cp-field ${value ? "" : "empty"}`}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={label}
            onClick={() => setOpen((o) => !o)}
          >
            <span aria-hidden>📅</span>
            {value
              ? parse(value).toLocaleDateString([], {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })
              : field}
          </button>
          {clearable && value && (
            <button type="button" className="cp-clear" aria-label="Remove the date" onClick={() => onChange("")}>
              ×
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          className="cp-trigger"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={label}
          onClick={() => setOpen((o) => !o)}
        >
          {children ?? "📅"}
        </button>
      )}
      {open && (
        <>
          <div className="cp-scrim" aria-hidden />
          <div className="cp-pop" role="dialog" aria-label={label}>
            <header>
              <button type="button" onClick={() => go(-12)} aria-label="Previous year">
                «
              </button>
              <button type="button" onClick={() => go(-1)} aria-label="Previous month">
                ‹
              </button>
              <b>{title}</b>
              <button type="button" onClick={() => go(1)} aria-label="Next month">
                ›
              </button>
              <button type="button" onClick={() => go(12)} aria-label="Next year">
                »
              </button>
            </header>
            <div className="cp-week" aria-hidden>
              {WEEK.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>
            <div className="cp-grid" role="grid">
              {cells.map((d) => {
                const s = iso(d),
                  other = d.getMonth() !== m,
                  mk = marks?.[s];
                const off = !!min && s < min;
                return (
                  <button
                    type="button"
                    key={s}
                    role="gridcell"
                    disabled={off}
                    aria-selected={s === value}
                    aria-label={d.toLocaleDateString([], {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                    className={`${other ? "other" : ""} ${s === value ? "sel" : ""} ${s === today ? "today" : ""} ${d.getDay() === 0 || d.getDay() === 6 ? "wknd" : ""}`}
                    onClick={() => {
                      onChange(s);
                      setOpen(false);
                    }}
                  >
                    {d.getDate()}
                    {mk && <i className={mk} />}
                  </button>
                );
              })}
            </div>
            <footer>
              <button
                type="button"
                onClick={() => {
                  onChange(today);
                  setOpen(false);
                }}
                disabled={value === today || (!!min && today < min)}
              >
                Today
              </button>
              <button type="button" className="ghost" onClick={() => setOpen(false)}>
                Close
              </button>
            </footer>
          </div>
        </>
      )}
    </div>
  );
}
