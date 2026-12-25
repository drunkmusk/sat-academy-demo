"use client";
import { useEffect, useState } from "react";
import "./assignments.css";
import { api, Err, Modal } from "../account/lib";
import StudentAssignments from "./StudentAssignments";
import StaffAssignments from "./StaffAssignments";
import type { Lang } from "../shell/student-copy";

type User = { id: number; name: string; roles: string[] };
export type HwItem = {
  kind: "BOOK" | "TEST" | "BANK" | "REC";
  refId: number;
  title: string;
  opens?: number;
  activeSeconds?: number;
  totalSeconds?: number | null;
  engagement?: "READ" | "SKIMMED" | "OPENED_ONLY";
  answered?: number;
  done?: boolean;
  pct?: number;
  correct?: number;
  totalQ?: number;
  attemptId?: number;
  inProgress?: boolean;
  lastPage?: number;
  pages?: number | null;
  available?: boolean;
};
export type Hw = {
  id: number;
  title: string;
  instructions: string;
  due: string | null;
  items: HwItem[];
  audience?: string;
  createdBy?: string;
  createdAt: number;
  total?: number;
  done: boolean | number;
  teacher?: string;
  doneAt?: number;
};
/** Short, plain status for one item. */
export function itemNote(i: HwItem) {
  if (i.kind === "BANK")
    return i.answered ? `${i.answered} question${i.answered === 1 ? "" : "s"} answered` : "Not started";
  if (i.kind === "TEST")
    return i.done
      ? i.pct != null
        ? `Finished · ${i.pct}%`
        : "Finished"
      : i.inProgress
        ? "In progress"
        : "Not started";
  if (i.kind === "REC")
    return i.done
      ? `Opened${i.opens && i.opens > 1 ? ` ${i.opens} times` : ""} · watched ${minsOf(i.activeSeconds)}${i.totalSeconds ? ` of ${minsOf(i.totalSeconds)}` : ""}`
      : "Not opened";
  return i.done
    ? `${i.lastPage ? `Opened · page ${i.lastPage}${i.pages ? ` of ${i.pages}` : ""}` : "Opened"}${i.engagement ? ` · ${ENGAGE[i.engagement]}` : ""}`
    : "Not opened";
}
const ENGAGE = { READ: "read", SKIMMED: "skimmed", OPENED_ONLY: "opened only" } as const;
const minsOf = (s = 0) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
/** "Mark as done" tells the teacher straight away, so it asks once more and sits apart from the materials. */
export type DoneLabels = { mark: string; confirm: string; notYet: string; yes: string };
export function DoneButton({
  busy,
  onConfirm,
  labels,
}: {
  busy?: boolean;
  onConfirm: () => void;
  /** Students get these in their language; the chat cards keep the English defaults. */
  labels?: DoneLabels;
}) {
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!ask) return;
    const t = setTimeout(() => setAsk(false), 6000);
    return () => clearTimeout(t);
  }, [ask]);
  if (!ask)
    return (
      <button
        type="button"
        className="hw-donebtn"
        onClick={(e) => {
          e.stopPropagation();
          setAsk(true);
        }}
        disabled={busy}
      >
        {labels?.mark ?? "✓ Mark as done…"}
      </button>
    );
  return (
    <div
      className="hw-confirm"
      role="alertdialog"
      aria-label="Confirm mark as done"
      onClick={(e) => e.stopPropagation()}
    >
      <span>{labels?.confirm ?? "Your teacher will be told you finished. Mark as done?"}</span>
      <div>
        <button type="button" className="secondary" onClick={() => setAsk(false)}>
          {labels?.notYet ?? "Not yet"}
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            setAsk(false);
            onConfirm();
          }}
          disabled={busy}
        >
          {labels?.yes ?? "Yes, I’m done"}
        </button>
      </div>
    </div>
  );
}
export const ItemIcon = ({ kind }: { kind: string }) => (
  <span className={`hw-ico ${kind.toLowerCase()}`} aria-hidden>
    {kind === "BOOK" ? "📖" : kind === "BANK" ? "🗂" : kind === "REC" ? "🎬" : "⏱"}
  </span>
);

export default function HomeworkApp({
  token,
  user,
  go,
  auto,
  lang,
}: {
  token: string;
  user: User;
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  auto?: { id?: number; tab?: string } | null;
  /** Students only: the language of their homework screen. Staff always see English. */
  lang?: Lang;
}) {
  const student = user.roles.includes("STUDENT");
  return student ? (
    <StudentAssignments token={token} go={go} lang={lang ?? "EN"} />
  ) : (
    <StaffAssignments token={token} user={user} go={go} auto={auto} />
  );
}

/* ================= activity log of one assignment ================= */
type Entry = {
  event: string;
  start: number;
  end: number | null;
  openSeconds?: number;
  activeSeconds?: number;
  pagesRead?: number;
  furthestPage?: number | null;
  totalPages?: number | null;
  avgSecondsPerPage?: number | null;
  pageSeconds?: { page: number; seconds: number }[];
  engagement?: "READ" | "SKIMMED" | "OPENED_ONLY" | "WATCHED" | "PARTLY";
  watchedSeconds?: number;
  durationSeconds?: number | null;
  furthestSecond?: number;
  plays?: number;
  skips?: number;
  finished?: boolean;
  attemptId?: number;
  mode?: string;
  pct?: number;
  correct?: number;
  totalQuestions?: number;
  seconds?: number;
  attempts?: number;
  questionsAnswered?: number;
};
type LogData = {
  student: { id: number; name: string };
  assignedAt: number;
  items: { kind: HwItem["kind"]; refId: number; title: string; entries: Entry[] }[];
};
const when = (t: number | null | undefined) =>
  t
    ? new Date(t).toLocaleString([], {
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
        day: "numeric",
        month: "short",
      })
    : "—";
const span = (s = 0) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = Math.round(s % 60);
  return h ? `${h} h ${m} min` : m ? `${m} min${sec ? ` ${sec} s` : ""}` : `${sec} s`;
};
const clockOf = (s = 0) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const BADGE: Record<string, [string, string]> = {
  READ: ["Read it", "ok"],
  SKIMMED: ["Skimmed", "wait"],
  OPENED_ONLY: ["Opened and left", "wait"],
  WATCHED: ["Watched", "ok"],
  PARTLY: ["Partly watched", "wait"],
};

/** What the student did on each book, recording, test and question bank of one assignment, newest events last. */
export function AssignmentLog({
  token,
  hwId,
  studentId,
  title,
  onClose,
}: {
  token: string;
  hwId: number;
  studentId?: number;
  title: string;
  onClose: () => void;
}) {
  const [d, setD] = useState<LogData | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    api<LogData>(token, `/hw/${hwId}/log${studentId ? `?studentId=${studentId}` : ""}`)
      .then(setD)
      .catch((e) => setErr(e.message));
  }, [token, hwId, studentId]);
  return (
    <Modal title={`Activity: ${title}`} onClose={onClose} wide>
      <Err msg={err} />
      {!d && !err && <p className="ac-muted">Loading…</p>}
      {d && (
        <div className="hw-log">
          <p className="ac-muted" style={{ marginTop: 0 }}>
            Everything since the assignment was given on {when(d.assignedAt)}.
          </p>
          {d.items.map((it, k) => (
            <section key={k} className="hw-log-item">
              <h4>
                <ItemIcon kind={it.kind} /> {it.title}
              </h4>
              {!it.entries.length && (
                <p className="ac-muted">Nothing yet. {it.kind === "BANK" ? "No questions answered." : "Not opened."}</p>
              )}
              {it.entries.map((e, j) => (
                <dl key={j} className="hw-log-entry">
                  <div>
                    <dt>Event</dt>
                    <dd>
                      <b>{e.event}</b>
                      {e.engagement && (
                        <span className={`ac-pill ${BADGE[e.engagement][1]}`}>{BADGE[e.engagement][0]}</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Start time</dt>
                    <dd>{when(e.start)}</dd>
                  </div>
                  {e.end && (
                    <div>
                      <dt>End time</dt>
                      <dd>{when(e.end)}</dd>
                    </div>
                  )}
                  {it.kind === "BOOK" && (
                    <>
                      <div>
                        <dt>Time open</dt>
                        <dd>
                          {span(e.openSeconds)}{" "}
                          <small className="ac-muted">({span(e.activeSeconds)} actively reading)</small>
                        </dd>
                      </div>
                      <div>
                        <dt>Pages read</dt>
                        <dd>
                          {e.pagesRead}
                          {e.furthestPage
                            ? ` · furthest page ${e.furthestPage}${e.totalPages ? ` of ${e.totalPages}` : ""}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Average time per page</dt>
                        <dd>{e.avgSecondsPerPage != null ? span(e.avgSecondsPerPage) : "—"}</dd>
                      </div>
                      {!!e.pageSeconds?.length && (
                        <div>
                          <dt>Time on each page</dt>
                          <dd className="hw-log-pages">
                            {e.pageSeconds.map((p) => (
                              <span key={p.page}>
                                p.{p.page} · {span(p.seconds)}
                              </span>
                            ))}
                          </dd>
                        </div>
                      )}
                    </>
                  )}
                  {it.kind === "REC" && (
                    <>
                      <div>
                        <dt>Time open</dt>
                        <dd>{span(e.openSeconds)}</dd>
                      </div>
                      <div>
                        <dt>Actually watched</dt>
                        <dd>
                          {span(e.watchedSeconds)}
                          {e.durationSeconds ? ` of ${span(e.durationSeconds)}` : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Furthest point</dt>
                        <dd>{clockOf(e.furthestSecond)}</dd>
                      </div>
                      <div>
                        <dt>Pressed play / skipped ahead</dt>
                        <dd>
                          {e.plays} / {e.skips}
                          {e.finished ? " · reached the end" : ""}
                        </dd>
                      </div>
                    </>
                  )}
                  {it.kind === "TEST" && (
                    <div>
                      <dt>Result</dt>
                      <dd>
                        {e.finished
                          ? `${e.pct}% (${e.correct} of ${e.totalQuestions}) in ${span(e.seconds)}`
                          : "Not finished yet"}
                        {e.mode ? ` · ${e.mode === "TIMED" ? "timed" : "untimed"}` : ""}
                      </dd>
                    </div>
                  )}
                  {it.kind === "BANK" && (
                    <div>
                      <dt>Answered</dt>
                      <dd>
                        {e.questionsAnswered} question{e.questionsAnswered === 1 ? "" : "s"} · {e.correct} of{" "}
                        {e.attempts} answers right
                      </dd>
                    </div>
                  )}
                </dl>
              ))}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
