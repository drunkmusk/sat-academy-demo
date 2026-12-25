"use client";
/* The tables state their roles although they are the native ones: on narrow screens rows are laid out as blocks, and
   Safari then drops table meaning from a table that does not say what it is. */
/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import "./finance.css";
import { api, Avatar } from "../account/lib";
import { PayDialogs, PaymentsTab, usePayments, type PayOpen } from "../attendance/Payments";
import { arrowNav } from "../shared/useDialog";
import { Icon } from "../staff/icons";
import { today } from "../shared/today";

type Month = {
  month: string;
  label: string;
  received: number;
  lessonsPaid: number;
  payments: number;
  billed: number;
  attended: number;
};
type Kpi = {
  received: number;
  receivedPrev: number;
  lessonsPaid: number;
  lessonsPaidPrev: number;
  payments: number;
  billed: number;
  attended: number;
  outstandingAmount: number;
  outstandingLessons: number;
  dueCount: number;
  dueAmount: number;
  forecast30: number;
  forecast60: number;
  missingPrice: boolean;
};
type Row = {
  id: number;
  name: string;
  active: boolean;
  attended: number;
  billed: number;
  received: number;
  lessonsPaid: number;
  owedLessons: number;
  owedAmount: number;
  price: number | null;
};
type Up = {
  id: number;
  name: string;
  expectedDate: string;
  daysAway: number;
  lessonsLeft: number;
  amount: number | null;
  perWeek: number;
};
type PayRow = {
  id: number;
  date: string;
  studentId: number;
  name: string;
  lessons: number;
  amount: number | null;
  note: string;
  by: string;
};
type Summary = {
  month: string;
  months: Month[];
  kpi: Kpi;
  upcoming: Up[];
  payments: PayRow[];
  students: Row[];
  currency: string;
  yearTotal: number;
};

const money = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n).toLocaleString()} AMD`);
const short = (n: number) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);
const monthLabel = (m: string) =>
  new Date(m + "-01T12:00:00").toLocaleDateString([], { month: "long", year: "numeric" });
const fdate = (s: string) => {
  const d = new Date(s + "T12:00:00");
  return d.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
};
const shift = (m: string, d: number) => {
  const dt = new Date(m + "-01T12:00:00");
  dt.setMonth(dt.getMonth() + d);
  return dt.toISOString().slice(0, 7);
};
const delta = (cur: number, prev: number) => (prev ? Math.round((100 * (cur - prev)) / prev) : null);
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const plain = (e: unknown) =>
  e instanceof TypeError ? "Could not reach the server. Check your connection and try again." : (e as Error).message;
const TABS = [
  { k: "collect", label: "To collect" },
  { k: "month", label: "Monthly income" },
  { k: "students", label: "By student" },
] as const;

function Change({ pct, than }: { pct: number | null; than: string }) {
  if (pct == null) return null;
  return (
    <span className={`fin-change ${pct >= 0 ? "up" : "down"}`}>
      <Icon name={pct >= 0 ? "up" : "fall"} size={15} />
      {pct >= 0 ? "Up" : "Down"} {Math.abs(pct)}% on {than}
    </span>
  );
}

export default function Finance({
  token,
  user,
  auto,
}: {
  token: string;
  user: { id: number; name: string; roles: string[] };
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  auto?: { id?: number } | null;
}) {
  const admin = user.roles.includes("ADMIN"),
    thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(thisMonth),
    [teacherId, setTeacherId] = useState(""),
    [teachers, setTeachers] = useState<{ id: number; name: string }[]>([]),
    [tab, setTab] = useState<(typeof TABS)[number]["k"]>("collect");
  const [data, setData] = useState<(Summary & { scope: string }) | null>(null),
    [loadErr, setLoadErr] = useState(""),
    [err, setErr] = useState(""),
    [open, setOpen] = useState<PayOpen>(null),
    [toast, setToast] = useState<{ text: string; undoId?: number } | null>(null);
  const seq = useRef(0),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tq = teacherId ? `&teacherId=${teacherId}` : "";
  const { pays, summary, cards, meId, err: payErr, reload: reloadPays } = usePayments(token, tq);
  useEffect(() => {
    if (auto?.id && pays.length) setOpen({ kind: "details", id: auto.id });
  }, [auto, pays.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (admin)
      api<{ id: number; name: string }[]>(token, "/att/teachers")
        .then(setTeachers)
        .catch(() => {});
  }, [token, admin]);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const r = await api<Summary>(token, `/fin/summary?month=${month}${tq}`);
      if (mine !== seq.current) return;
      setData({ ...r, scope: tq });
      setLoadErr("");
    } catch (e) {
      if (mine === seq.current) setLoadErr(plain(e));
    }
  }, [token, month, tq]);
  useEffect(() => {
    load();
  }, [load]);
  const refresh = () => {
    reloadPays();
    load();
  };
  const flash = (text: string, undoId?: number) => {
    setToast({ text, undoId });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 7000);
  };

  // "as of today" figures hold for any month; the month figures only once that month has arrived
  const s = data && data.scope === tq ? data : null;
  const sm = s && s.month === month ? s : null;

  function csv() {
    if (!sm) return;
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Date", "Student", "Lessons", "Amount (AMD)", "Note", "Recorded by"].map(q).join(","),
      ...sm.payments.map((p) => [p.date, p.name, p.lessons, p.amount ?? "", p.note, p.by].map(q).join(",")),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
    a.download = `payments-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const k = sm?.kpi;
  const max = Math.max(1, ...(sm?.months ?? []).map((m) => Math.max(m.received, m.billed)));
  const unpriced = pays.filter((p) => p.status === "DUE" && p.price == null).length;
  const attention = (summary?.due ?? 0) + (summary?.soon ?? 0);
  const prevName = monthLabel(shift(month, -1)).split(" ")[0];
  const failed = loadErr || payErr;

  const openRow = (id: number) => pays.some((p) => p.id === id) && setOpen({ kind: "details", id });

  return (
    <div className="page fin-page">
      <div className="page-title fin-title">
        <div>
          <h1>Finance</h1>
          <p>What has come in, what is due, and what is expected.</p>
        </div>
        <div className="fin-tools">
          {admin && (
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} aria-label="Teacher">
              <option value="">All teachers</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="primary fin-btn" onClick={() => setOpen({ kind: "pick", id: 0 })}>
            <Icon name="plus" size={18} />
            Record payment
          </button>
        </div>
      </div>
      {err && (
        <div className="ac-err" role="alert">
          {err}
        </div>
      )}
      {failed && (
        <div className="ac-err fin-fail" role="alert">
          <span>{failed === "Failed to fetch" ? "Could not reach the server. Check your connection." : failed}</span>
          <button type="button" className="secondary" onClick={refresh}>
            Try again
          </button>
        </div>
      )}

      <div className="fin-summary">
        <section className="fin-group today" aria-labelledby="fin-today">
          <header>
            <h2 id="fin-today">As of today</h2>
          </header>
          <dl>
            <div className={`due ${summary?.due ? "on" : ""}`}>
              <dt>
                <Icon name="alert" size={16} />
                Due now
              </dt>
              <dd>{summary ? money(summary.expected) : "—"}</dd>
              <dd className="note">
                {summary ? `${many(summary.due, "student")} at the payment point` : "Loading…"}
                {unpriced > 0 && `. ${unpriced} without a price, not counted`}
              </dd>
            </div>
            <div>
              <dt>
                <Icon name="clock" size={16} />
                All unpaid lessons
              </dt>
              <dd>{s ? money(s.kpi.outstandingAmount) : "—"}</dd>
              <dd className="note">
                {s ? `${many(s.kpi.outstandingLessons, "lesson")}, including those not yet due` : ""}
              </dd>
            </div>
            <div className="projected">
              <dt>
                <Icon name="chart" size={16} />
                Projected, 30 days
              </dt>
              <dd>{s ? money(s.kpi.forecast30) : "—"}</dd>
              <dd className="note">
                {s ? `Estimate, includes due now. 60 days: ${money(s.kpi.forecast60)}` : "Estimate"}
              </dd>
            </div>
          </dl>
        </section>

        <section className="fin-group month" aria-label={`Figures for ${monthLabel(month)}`}>
          <header className="fin-month">
            <button type="button" onClick={() => setMonth(shift(month, -1))} aria-label="Previous month">
              <Icon name="left" />
            </button>
            <h2 aria-live="polite">{monthLabel(month)}</h2>
            <button
              type="button"
              onClick={() => setMonth(shift(month, 1))}
              disabled={month >= thisMonth}
              aria-label="Next month"
            >
              <Icon name="right" />
            </button>
            {month !== thisMonth && (
              <button type="button" className="fin-now" onClick={() => setMonth(thisMonth)}>
                This month
              </button>
            )}
          </header>
          <dl>
            <div className="received">
              <dt>
                <Icon name="check" size={16} />
                Received
              </dt>
              <dd>{k ? money(k.received) : "—"}</dd>
              {k && (
                <dd className="note">
                  {many(k.lessonsPaid, "lesson")} paid · {many(k.payments, "payment")}
                  <Change pct={delta(k.received, k.receivedPrev)} than={prevName} />
                </dd>
              )}
            </div>
            <div>
              <dt>
                <Icon name="attendance" size={16} />
                Value of lessons attended
              </dt>
              <dd>{k ? money(k.billed) : "—"}</dd>
              {k && (
                <dd className="note">
                  {many(k.attended, "lesson")} attended.{" "}
                  {k.billed === k.received
                    ? "Same as received."
                    : `${money(Math.abs(k.billed - k.received))} ${k.billed > k.received ? "more" : "less"} than received.`}
                </dd>
              )}
            </div>
          </dl>
        </section>
      </div>
      {s?.kpi.missingPrice && (
        <p className="fin-note">
          <Icon name="alert" size={16} />
          Some students have no price per lesson, so their lessons count as 0 AMD. Set it in the student&apos;s payment
          details.
        </p>
      )}

      <div
        className="fin-tabs"
        role="tablist"
        aria-label="Finance sections"
        onKeyDown={(e) => arrowNav(e, "[role=tab]")?.click()}
        tabIndex={-1}
      >
        {TABS.map((t) => (
          <button
            key={t.k}
            type="button"
            role="tab"
            id={`fin-tab-${t.k}`}
            aria-controls="fin-panel"
            aria-selected={tab === t.k}
            tabIndex={tab === t.k ? 0 : -1}
            onClick={() => setTab(t.k)}
          >
            {t.label}
            {t.k === "collect" && attention > 0 && <i>{attention}</i>}
          </button>
        ))}
      </div>

      <div id="fin-panel" role="tabpanel" aria-labelledby={`fin-tab-${tab}`}>
        {tab === "collect" && (
          <div className="fin-collect">
            <section className="fin-card flush" aria-label="Payments to collect">
              <PaymentsTab
                pays={pays}
                summary={summary}
                loading={!summary && !payErr}
                onOpen={(p) => setOpen({ kind: "details", id: p.id })}
                onRequest={(p) => setOpen({ kind: "request", id: p.id })}
                onPaid={(p) => setOpen({ kind: "paid", id: p.id })}
              />
            </section>
            <section className="fin-card" aria-labelledby="fin-up">
              <header>
                <div>
                  <h2 id="fin-up">Upcoming payments</h2>
                  <p>Estimated from each student&apos;s recent lesson pace.</p>
                </div>
              </header>
              {!s && !loadErr && <p className="ac-muted">Loading…</p>}
              {s && !s.upcoming.length && (
                <p className="ac-muted">
                  Nothing expected soon. Students who have not had lessons recently are left out.
                </p>
              )}
              <ul className="fin-up">
                {s?.upcoming.slice(0, 10).map((u) => (
                  <li key={u.id}>
                    <Avatar name={u.name} size={32} />
                    <div>
                      <b>{u.name}</b>
                      <small>
                        {many(u.lessonsLeft, "lesson")} left · {u.perWeek}/week
                      </small>
                    </div>
                    <span>
                      <b>{u.amount == null ? "No price" : money(u.amount)}</b>
                      <small>{u.daysAway <= 0 ? "now" : `around ${fdate(u.expectedDate)}`}</small>
                    </span>
                  </li>
                ))}
              </ul>
              {!!s && s.upcoming.length > 10 && (
                <p className="ac-muted">And {s.upcoming.length - 10} more, further ahead.</p>
              )}
            </section>
          </div>
        )}

        {tab === "month" && (
          <>
            <section className="fin-card" aria-labelledby="fin-year">
              <header>
                <div>
                  <h2 id="fin-year">12 months to {monthLabel(month)}</h2>
                  <p>Choose a month to see its figures and payments.</p>
                </div>
                <p className="fin-legend">
                  <span>
                    <i className="r" />
                    Received
                  </span>
                  <span>
                    <i className="v" />
                    Value of lessons attended
                  </span>
                </p>
              </header>
              {!sm ? (
                <div className="fin-wait">{loadErr ? "Not loaded" : "Loading…"}</div>
              ) : (
                <>
                  <div className="fin-chartbox">
                    <div className="fin-chart" role="group" aria-label="Twelve months, oldest first">
                      {sm.months.map((m) => (
                        <button
                          type="button"
                          key={m.month}
                          className="fin-col"
                          aria-pressed={m.month === month}
                          aria-label={`${monthLabel(m.month)}: received ${money(m.received)}, lessons attended worth ${money(m.billed)}`}
                          onClick={() => setMonth(m.month)}
                          title={`${monthLabel(m.month)}: received ${money(m.received)}, lessons attended worth ${money(m.billed)}`}
                        >
                          <b>{m.label}</b>
                          <span className="fin-bars">
                            {m.billed > 0 && (
                              <i className="v" style={{ "--h": `${(100 * m.billed) / max}%` } as CSSProperties} />
                            )}
                            {m.received > 0 && (
                              <i className="r" style={{ "--h": `${(100 * m.received) / max}%` } as CSSProperties} />
                            )}
                          </span>
                          <em>
                            <span className="rv">{m.received ? short(m.received) : m.billed ? "0" : ""}</span>
                            <span className="vv">{m.billed ? `of ${short(m.billed)}` : ""}</span>
                          </em>
                        </button>
                      ))}
                    </div>
                  </div>
                  <footer>
                    <span>
                      Received over these 12 months: <b>{money(sm.yearTotal)}</b>
                    </span>
                    <details>
                      <summary>Show figures as a table</summary>
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Month</th>
                            <th scope="col">Received</th>
                            <th scope="col">Lessons attended worth</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sm.months.map((m) => (
                            <tr key={m.month}>
                              <th scope="row">{monthLabel(m.month)}</th>
                              <td>{money(m.received)}</td>
                              <td>{money(m.billed)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  </footer>
                </>
              )}
            </section>

            <section className="fin-card flush" aria-labelledby="fin-pays">
              <header>
                <div>
                  <h2 id="fin-pays">Payments in {monthLabel(month)}</h2>
                  <p>{sm ? `${many(sm.payments.length, "payment")} · ${money(sm.kpi.received)}` : "Loading…"}</p>
                </div>
                <button type="button" className="fin-btn secondary" onClick={csv} disabled={!sm?.payments.length}>
                  <Icon name="download" size={18} />
                  Export CSV
                </button>
              </header>
              {sm && !sm.payments.length && <p className="fin-empty">No payments recorded this month.</p>}
              {!!sm?.payments.length && (
                <table className="fin-table pays" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">Date</th>
                      <th role="columnheader">Student</th>
                      <th role="columnheader" className="num">
                        Lessons
                      </th>
                      <th role="columnheader">Note and recorded by</th>
                      <th role="columnheader" className="num">
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {sm.payments.map((p) => (
                      <tr key={p.id} role="row">
                        <td role="cell" className="c-date">
                          {fdate(p.date)}
                        </td>
                        <td role="cell" className="c-name">
                          {pays.some((x) => x.id === p.studentId) ? (
                            <button type="button" onClick={() => openRow(p.studentId)}>
                              {p.name}
                            </button>
                          ) : (
                            <span>{p.name}</span>
                          )}
                        </td>
                        <td role="cell" className="num c-les">
                          {p.lessons}
                          <span className="fin-unit">{p.lessons === 1 ? " lesson" : " lessons"}</span>
                        </td>
                        <td role="cell" className="c-note">
                          {[p.note, p.by && `by ${p.by}`].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td role="cell" className="num c-amt">
                          {money(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}

        {tab === "students" && (
          <section className="fin-card flush" aria-labelledby="fin-by">
            <header>
              <div>
                <h2 id="fin-by">By student, {monthLabel(month)}</h2>
                <p>Attended and received are for this month. Unpaid lessons are as of today.</p>
              </div>
            </header>
            {!sm && <p className="fin-empty">{loadErr ? "Not loaded" : "Loading…"}</p>}
            {sm && !sm.students.length && <p className="fin-empty">No activity this month.</p>}
            {!!sm?.students.length && (
              <>
                <table className="fin-table by" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">Student</th>
                      <th role="columnheader" className="num">
                        Attended
                      </th>
                      <th role="columnheader" className="num">
                        Lesson value
                      </th>
                      <th role="columnheader" className="num">
                        Received
                      </th>
                      <th role="columnheader" className="num">
                        Unpaid lessons*
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {sm.students.map((r) => (
                      <tr key={r.id} role="row">
                        <td role="cell" className="c-name">
                          <Avatar name={r.name} size={30} />
                          {pays.some((p) => p.id === r.id) ? (
                            <button type="button" onClick={() => openRow(r.id)}>
                              {r.name}
                            </button>
                          ) : (
                            <span>{r.name}</span>
                          )}
                          {!r.active && <em>Inactive</em>}
                        </td>
                        <td role="cell" className="num" data-label="Attended">
                          {r.attended}
                        </td>
                        <td role="cell" className="num" data-label="Lesson value">
                          {money(r.billed)}
                        </td>
                        <td role="cell" className="num" data-label="Received">
                          {money(r.received)}
                        </td>
                        <td role="cell" className={`num ${r.owedLessons ? "owed" : ""}`} data-label="Unpaid lessons*">
                          {r.owedLessons
                            ? `${many(r.owedLessons, "lesson")} · ${r.price == null ? "no price" : money(r.owedAmount)}`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="fin-foot">
                  *Counts lessons marked in the app only. Classes entered as “already attended when added” are not in
                  this column, although they are in the “As of today” figures.
                </p>
              </>
            )}
          </section>
        )}
      </div>

      <PayDialogs
        token={token}
        open={open}
        setOpen={setOpen}
        pays={pays}
        teacher={user.name}
        cards={cards}
        meId={meId}
        onChanged={refresh}
        onSent={(name) => flash(`WhatsApp opened for ${name}'s payment request`)}
        onRecorded={(pid, name) => flash(`Payment recorded for ${name}`, pid)}
      />
      {toast && (
        <div className="at-undo" role="status">
          <span>{toast.text}</span>
          {toast.undoId && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await api(token, `/pay/payments/${toast.undoId}`, "DELETE");
                  refresh();
                  setToast(null);
                } catch (e) {
                  setErr(plain(e));
                }
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
