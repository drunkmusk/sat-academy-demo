"use client";
import { useState } from "react";
import { API } from "../config";
import { copyFor, fmt, type Lang } from "../shell/student-copy";
import { LrChips, LrHead, LrSearch, LrSkeleton, LrState, shortDate, type Chip } from "../shared/learning";
import { size } from "../books/BooksApp";
import type { Rec } from "./RecordingsApp";

type Filter = "all" | "reading" | "new" | "locked";
const isLocked = (r: Rec) => !!r.access && r.access !== "APPROVED";
const stateOf = (r: Rec): Filter => (isLocked(r) ? "locked" : r.position ? "reading" : "new");

export const clock = (s: number) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = Math.floor(s % 60);
  return `${h ? h + ":" : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
};

/**
 * The student's class-recording library. A recording a student has not been approved for stays locked: it is shown, with
 * its state, and the only thing the student can do is ask (the existing request flow). Nothing here unlocks anything.
 */
export default function StudentRecordings({
  lang,
  items,
  loaded,
  error,
  onWatch,
  onAsk,
  onRetry,
}: {
  lang: Lang;
  items: Rec[];
  loaded: boolean;
  error: string;
  onWatch: (r: Rec) => void;
  onAsk: (r: Rec) => void;
  onRetry: () => void;
}) {
  const c = copyFor(lang).lr;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = query.trim().toLowerCase();
  const matching = items.filter((r) => !q || r.title.toLowerCase().includes(q));
  const shown = matching.filter((r) => filter === "all" || stateOf(r) === filter);
  const chips: Chip<Filter>[] = [
    { key: "all", label: c.fAll, count: matching.length },
    { key: "reading", label: c.rcFProgress, count: matching.filter((r) => stateOf(r) === "reading").length },
    { key: "new", label: c.rcFNew, count: matching.filter((r) => stateOf(r) === "new").length },
    { key: "locked", label: c.rcFLocked, count: matching.filter((r) => stateOf(r) === "locked").length },
  ];
  const searching = !!q || filter !== "all";

  return (
    <div className="page books-page lr-page lr-recs" lang={lang.toLowerCase()}>
      <LrHead title={c.rcTitle} intro={c.rcIntro} />

      {!loaded && <LrSkeleton variant="card" label={c.rcLoading} />}
      {loaded && error && (
        <LrState
          tone="error"
          title={c.rcLoadFail}
          action={
            <button type="button" className="lr-btn" onClick={onRetry}>
              {c.retry}
            </button>
          }
        />
      )}
      {loaded && !error && items.length === 0 && <LrState title={c.rcEmpty} body={c.rcEmptyHelp} />}

      {loaded && !error && items.length > 0 && (
        <>
          <div className="lr-toolbar">
            <LrSearch value={query} onChange={setQuery} placeholder={c.rcSearchPh} label={c.rcSearchPh} />
            <LrChips chips={chips} value={filter} onChange={setFilter} label={c.rcSearchPh} />
          </div>
          <h2 className="lr-sec" aria-live="polite">
            {shown.length === 1 ? c.rcCountOne : fmt(c.rcCountN, { n: shown.length })}
          </h2>
          {shown.length === 0 ? (
            <LrState
              title={c.rcNoMatch}
              action={
                searching ? (
                  <button
                    type="button"
                    className="lr-btn"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                  >
                    {c.bkClear}
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="lr-grid lr-grid-rec">
              {shown.map((r) => {
                const locked = isLocked(r);
                const st = stateOf(r);
                const pending = r.access === "PENDING";
                const open = () => (locked ? onAsk(r) : onWatch(r));
                return (
                  <li className={`lr-card lr-rec is-${st}`} key={r.id}>
                    <button
                      type="button"
                      className="lr-thumb"
                      onClick={open}
                      aria-label={fmt(locked ? c.rcLockedAria : c.rcWatchAria, { title: r.title })}
                    >
                      {r.hasPoster && !locked ? (
                        // eslint-disable-next-line @next/next/no-img-element -- authenticated, same-origin poster frame
                        <img
                          src={`${API}/recordings/${r.id}/poster`}
                          alt=""
                          loading="lazy"
                          onError={(e) => (e.currentTarget.hidden = true)}
                        />
                      ) : null}
                      <span className="lr-thumb-mark" aria-hidden="true">
                        {locked ? (
                          <svg viewBox="0 0 24 24" width="22" height="22">
                            <rect
                              x="5"
                              y="10.5"
                              width="14"
                              height="9.5"
                              rx="2.2"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                            />
                            <path
                              d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                            />
                          </svg>
                        ) : (
                          <svg viewBox="0 0 24 24" width="22" height="22">
                            <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
                          </svg>
                        )}
                      </span>
                      {locked && <span className="lr-thumb-tag">{c.rcLocked}</span>}
                    </button>
                    <div className="lr-card-body">
                      <h3>{r.title}</h3>
                      {r.description && <p className="lr-desc">{r.description}</p>}
                      <p className="lr-meta">
                        <span>{fmt(c.rcAdded, { d: shortDate(r.uploadedAt, lang) })}</span>
                        <span>{size(r.sizeBytes)}</span>
                      </p>
                      <p className={`lr-state-line${locked ? " is-locked" : r.position ? " is-live" : ""}`}>
                        {locked
                          ? pending
                            ? c.rcPending
                            : r.access === "DENIED"
                              ? c.rcDenied
                              : c.rcNeeds
                          : r.position
                            ? fmt(c.rcStopped, { t: clock(r.position) })
                            : c.rcNotWatched}
                      </p>
                      <button type="button" className={`lr-btn${st === "reading" ? " is-primary" : ""}`} onClick={open}>
                        {locked ? (pending ? c.rcSent : c.rcAsk) : r.position ? c.rcCont : c.rcWatch}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
