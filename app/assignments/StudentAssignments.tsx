"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../account/lib";
import { copyFor, fmt, type Lang } from "../shell/student-copy";
import { LrBar, LrHead, LrSkeleton, LrState, localeOf } from "../shared/learning";
import { AssignmentLog, DoneButton, type Hw, type HwItem } from "./Assignments";

type Go = (v: string, arg?: { id?: number; tab?: string }) => void;
type Tone = "overdue" | "soon" | "pending" | "done";

const endOfDay = (due: string) => new Date(`${due}T23:59:59`).getTime();

/**
 * Where a homework stands, from its due date and whether the student marked it done.
 * Same rule the screen always used (days left, rounded: negative is overdue, 0 to 2 is due soon). The business rule is
 * the owner's; an end-of-day alternative is proposed in the backend notes.
 */
function toneOf(h: Hw, now: number): Tone {
  if (h.done) return "done";
  if (!h.due) return "pending";
  const d = Math.round((endOfDay(h.due) - now) / 864e5);
  return d < 0 ? "overdue" : d <= 2 ? "soon" : "pending";
}

function icon(kind: HwItem["kind"]) {
  const p = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      {kind === "BOOK" ? (
        <>
          <path d="M5 4.5h10.5A2.5 2.5 0 0 1 18 7v12.5H7.5A2.5 2.5 0 0 1 5 17z" {...p} />
          <path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H18" {...p} />
        </>
      ) : kind === "REC" ? (
        <>
          <rect x="3.5" y="6" width="17" height="12" rx="2.5" {...p} />
          <path d="M10.2 9.6v4.8l4-2.4z" {...p} />
        </>
      ) : kind === "BANK" ? (
        <>
          <path d="M5 7.5h14M5 12h14M5 16.5h9" {...p} />
        </>
      ) : (
        <>
          <circle cx="12" cy="13" r="7" {...p} />
          <path d="M12 9.5V13l2.4 1.6M9.5 3.5h5" {...p} />
        </>
      )}
    </svg>
  );
}

export default function StudentAssignments({ token, go, lang }: { token: string; go: Go; lang: Lang }) {
  const c = copyFor(lang).lr;
  const [list, setList] = useState<Hw[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"open" | "done">("open");
  const [busy, setBusy] = useState(0);
  const [leaving, setLeaving] = useState(0);
  const [logFor, setLogFor] = useState<Hw | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setList(await api<Hw[]>(token, "/hw"));
      setFailed(false);
      setErr("");
    } catch {
      setFailed(true);
      setList((l) => l ?? []);
    }
    setNow(Date.now());
  }, [token]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  async function mark(h: Hw, done: boolean) {
    setBusy(h.id);
    try {
      await api(token, `/hw/${h.id}/done`, "POST", { done });
      if (done) {
        // let the check mark be seen before the card moves to Done
        setLeaving(h.id);
        await new Promise((r) => setTimeout(r, 550));
      }
      await load();
    } catch {
      setErr(c.hwLoadFail);
    }
    setLeaving(0);
    setBusy(0);
  }

  const { overdue, pending, done } = useMemo(() => {
    const all = list ?? [];
    const byDue = (a: Hw, b: Hw) =>
      a.due && b.due ? a.due.localeCompare(b.due) : a.due ? -1 : b.due ? 1 : b.createdAt - a.createdAt;
    const open = all.filter((h) => !h.done).sort(byDue);
    return {
      overdue: open.filter((h) => toneOf(h, now) === "overdue"),
      pending: open.filter((h) => toneOf(h, now) !== "overdue"),
      done: all.filter((h) => h.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
    };
  }, [list, now]);

  const openItem = (i: HwItem) =>
    i.kind === "BOOK"
      ? go("books", { id: i.refId })
      : i.kind === "BANK"
        ? go("qbank")
        : i.kind === "REC"
          ? go("recordings")
          : go("practice", { id: i.refId });

  const kindName = (k: HwItem["kind"]) =>
    k === "BOOK" ? c.hwKBook : k === "BANK" ? c.hwKBank : k === "REC" ? c.hwKRec : c.hwKTest;
  const where = (k: HwItem["kind"]) =>
    k === "BOOK" ? c.hwInBooks : k === "BANK" ? c.hwInBank : k === "REC" ? c.hwInRec : c.hwInTest;
  const secs = (s = 0) => (s < 60 ? `${s} ${c.unitS}` : `${Math.round(s / 60)} ${c.unitMin}`);
  /** One short line about what the student has done with a resource, from the numbers the server already sends. */
  const note = (i: HwItem) => {
    if (i.kind === "BANK")
      return i.answered ? (i.answered === 1 ? c.hwNQAnsOne : fmt(c.hwNQAns, { n: i.answered })) : c.hwNNot;
    if (i.kind === "TEST")
      return i.done ? (i.pct != null ? fmt(c.hwNFinPct, { p: i.pct }) : c.hwNFin) : i.inProgress ? c.hwNProg : c.hwNNot;
    if (!i.done) return c.hwNNotOpened;
    if (i.kind === "REC") {
      const many = !!i.opens && i.opens > 1;
      const full = !!i.totalSeconds;
      const tpl = many ? (full ? c.hwNRecOpenedNOf : c.hwNRecOpenedN) : full ? c.hwNRecOpenedOf : c.hwNRecOpened;
      return fmt(tpl, { n: i.opens ?? 1, a: secs(i.activeSeconds), b: secs(i.totalSeconds ?? 0) });
    }
    const base = i.lastPage
      ? fmt(i.pages ? c.hwNOpenedPageOf : c.hwNOpenedPage, { p: i.lastPage, t: i.pages ?? 0 })
      : c.hwNOpened;
    const eng =
      i.engagement === "READ"
        ? c.hwNEngRead
        : i.engagement === "SKIMMED"
          ? c.hwNEngSkim
          : i.engagement
            ? c.hwNEngOpen
            : "";
    return eng ? `${base} · ${eng}` : base;
  };

  const dateOf = (due: string) =>
    new Date(`${due}T12:00:00`).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short" });

  function card(h: Hw) {
    const tone = toneOf(h, now);
    const opened = h.items.filter((i) => i.done).length;
    const pill =
      tone === "overdue" ? c.hwStOverdue : tone === "soon" ? c.hwStSoon : tone === "done" ? c.hwStDone : c.hwStPending;
    return (
      <li key={h.id} className={`lr-hw is-${tone}${leaving === h.id ? " is-leaving" : ""}`}>
        <header>
          <div className="lr-hw-top">
            <span className={`lr-pill is-${tone}`}>{pill}</span>
            {h.due && (
              <span className="lr-due">
                {tone === "overdue" ? fmt(c.hwOverdueDue, { d: dateOf(h.due) }) : fmt(c.hwDue, { d: dateOf(h.due) })}
              </span>
            )}
            {!h.due && tone !== "done" && <span className="lr-due">{c.hwNoDue}</span>}
            {tone === "done" && h.doneAt ? (
              <span className="lr-due">
                {fmt(c.hwCompletedOn, {
                  d: new Date(h.doneAt).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short" }),
                })}
              </span>
            ) : null}
          </div>
          <h3>{h.title}</h3>
          {h.teacher && <p className="lr-from">{fmt(c.hwFrom, { t: h.teacher })}</p>}
        </header>
        {h.instructions && <p className="lr-instr">{h.instructions}</p>}
        <div className="lr-res">
          <div className="lr-res-head">
            <b>{c.hwResources}</b>
            {h.items.length > 0 && <span>{fmt(c.hwResProgress, { c: opened, t: h.items.length })}</span>}
          </div>
          {h.items.length > 1 && (
            <LrBar
              value={(opened / h.items.length) * 100}
              tone={opened === h.items.length ? "done" : undefined}
              label={fmt(c.hwResProgress, { c: opened, t: h.items.length })}
            />
          )}
          {h.items.length === 0 ? (
            <p className="lr-nores">{c.hwNoResources}</p>
          ) : (
            <ul className="hw-flow">
              {h.items.map((i, k) => {
                const locked = i.available === false;
                return (
                  <li
                    key={k}
                    className={`hw-step ${i.done || h.done ? "done" : k === h.items.findIndex((x) => !x.done) ? "current" : ""}`}
                  >
                    <i aria-hidden="true">{i.done || h.done ? "✓" : k + 1}</i>
                    <button
                      type="button"
                      className={`lr-item k-${i.kind.toLowerCase()}${i.done ? " is-done" : ""}${locked ? " is-locked" : ""}`}
                      onClick={() => openItem(i)}
                      disabled={locked}
                    >
                      <span className="lr-item-ico">{icon(i.kind)}</span>
                      <span className="lr-item-text">
                        <b>{i.title}</b>
                        <small>
                          {kindName(i.kind)} · {locked ? c.hwUnavail : note(i)}
                        </small>
                        {!locked && !i.done && <small className="lr-where">{where(i.kind)}</small>}
                      </span>
                      <span className="lr-item-end" aria-hidden="true">
                        {locked ? c.hwLocked : i.done ? "✓" : c.hwOpen}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <footer>
          {h.items.length > 0 && (
            <button type="button" className="lr-link" onClick={() => setLogFor(h)}>
              {c.hwActivity}
            </button>
          )}
          {h.done ? (
            <button type="button" className="lr-btn" onClick={() => mark(h, false)} disabled={busy === h.id}>
              {c.hwUndo}
            </button>
          ) : (
            <DoneButton
              busy={busy === h.id}
              onConfirm={() => mark(h, true)}
              labels={{ mark: c.hwMark, confirm: c.hwConfirm, notYet: c.hwNotYet, yes: c.hwYes }}
            />
          )}
        </footer>
      </li>
    );
  }

  const shown = tab === "open" ? [...overdue, ...pending] : done;
  return (
    <div className="page hw-page lr-page lr-hws" lang={lang.toLowerCase()}>
      <LrHead title={c.hwTitle} intro={c.hwIntro} />
      {list === null && <LrSkeleton variant="row" count={3} label={c.hwLoading} />}
      {failed && (
        <LrState
          tone="error"
          title={c.hwLoadFail}
          action={
            <button type="button" className="lr-btn" onClick={() => void load()}>
              {c.retry}
            </button>
          }
        />
      )}
      {err && !failed && (
        <p className="lr-inline-err" role="alert">
          {err}
        </p>
      )}
      {list && !(failed && !list.length) && (
        <>
          {list.length > 0 && (
            <ul className="lr-summary" aria-label={c.hwSummary}>
              <li className={`is-overdue${overdue.length ? " has" : ""}`}>
                <b>{overdue.length}</b>
                <span>{c.hwStOverdue}</span>
              </li>
              <li className={`is-pending${pending.length ? " has" : ""}`}>
                <b>{pending.length}</b>
                <span>{c.hwStPending}</span>
              </li>
              <li className="is-done">
                <b>{done.length}</b>
                <span>{c.hwStDone}</span>
              </li>
            </ul>
          )}
          <div className="lr-chips lr-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "open"}

              onClick={() => setTab("open")}
            >
              {fmt(c.hwTodo, { n: overdue.length + pending.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "done"}

              onClick={() => setTab("done")}
            >
              {fmt(c.hwDone, { n: done.length })}
            </button>
          </div>
          {!shown.length && (
            <LrState
              title={tab === "open" ? (done.length ? c.hwAllDone : c.hwNone) : c.hwNoneDone}
              body={tab === "open" ? (done.length ? c.hwAllDoneHelp : c.hwNoneHelp) : c.hwNoneDoneHelp}
            />
          )}
          {tab === "open" && overdue.length > 0 && (
            <section>
              <h2 className="lr-sec is-overdue">
                {c.hwSecOverdue} <span>{overdue.length}</span>
              </h2>
              <ul className="lr-hw-list">{overdue.map(card)}</ul>
            </section>
          )}
          {tab === "open" && pending.length > 0 && (
            <section>
              <h2 className="lr-sec">
                {c.hwSecPending} <span>{pending.length}</span>
              </h2>
              <ul className="lr-hw-list">{pending.map(card)}</ul>
            </section>
          )}
          {tab === "done" && done.length > 0 && <ul className="lr-hw-list">{done.map(card)}</ul>}
        </>
      )}
      {logFor && <AssignmentLog token={token} hwId={logFor.id} title={logFor.title} onClose={() => setLogFor(null)} />}
    </div>
  );
}
