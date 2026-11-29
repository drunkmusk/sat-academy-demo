"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import "./finance.css";
import { api, Avatar, Err, Modal } from "../account/lib";
import {
  ContactModal,
  PayModal,
  PaidModal,
  PaymentsTab,
  RequestModal,
  usePayments,
  type Pay,
} from "../attendance/Payments";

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
const fdate = (s: string) => new Date(s + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
const shift = (m: string, d: number) => {
  const dt = new Date(m + "-01T12:00:00");
  dt.setMonth(dt.getMonth() + d);
  return dt.toISOString().slice(0, 7);
};
const delta = (cur: number, prev: number) => (prev ? Math.round((100 * (cur - prev)) / prev) : null);

export default function Finance({
  token,
  user,
  go,
  auto,
}: {
  token: string;
  user: { id: number; name: string; roles: string[] };
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  auto?: { id?: number } | null;
}) {
  const admin = user.roles.includes("ADMIN"),
    thisMonth = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(thisMonth),
    [teacherId, setTeacherId] = useState(""),
    [teachers, setTeachers] = useState<{ id: number; name: string }[]>([]);
  const [s, setS] = useState<Summary | null>(null),
    [err, setErr] = useState(""),
    [pick, setPick] = useState(false),
    [toast, setToast] = useState<{ text: string; undoId?: number } | null>(null);
  const tq = teacherId ? `&teacherId=${teacherId}` : "";
  const { pays, summary, cards, meId, reload: reloadPays } = usePayments(token, tq);
  const [modal, setModal] = useState<{ kind: "details" | "request" | "paid" | "contact"; id: number } | null>(null);
  useEffect(() => {
    if (auto?.id && pays.length) setModal({ kind: "details", id: auto.id });
  }, [auto, pays.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const payFor = modal ? pays.find((x) => x.id === modal.id) : undefined;
  useEffect(() => {
    if (admin)
      api<{ id: number; name: string }[]>(token, "/att/teachers")
        .then(setTeachers)
        .catch(() => {});
  }, [token, admin]);
  const load = useCallback(async () => {
    try {
      setS(await api<Summary>(token, `/fin/summary?month=${month}${tq}`));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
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
    setTimeout(() => setToast(null), 7000);
  };

  function csv() {
    if (!s) return;
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Date", "Student", "Lessons", "Amount (AMD)", "Note", "Recorded by"].map(q).join(","),
      ...s.payments.map((p) => [p.date, p.name, p.lessons, p.amount ?? "", p.note, p.by].map(q).join(",")),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
    a.download = `payments-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const k = s?.kpi,
    rd = k ? delta(k.received, k.receivedPrev) : null,
    ld = k ? delta(k.lessonsPaid, k.lessonsPaidPrev) : null;
  const max = useMemo(() => Math.max(1, ...(s?.months ?? []).map((m) => Math.max(m.received, m.billed))), [s]);

  return (
    <div className="page fin-page">
      <div className="page-title">
        <div>
          <h1>Finance</h1>
          <p>What you received, what lessons were worth, who should pay next and what is coming.</p>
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
          <button className="primary" onClick={() => setPick(true)}>
            ＋ Record payment
          </button>
        </div>
      </div>
      <Err msg={err} />
      <div className="fin-month">
        <button onClick={() => setMonth(shift(month, -1))} aria-label="Previous month">
          ‹
        </button>
        <b>{monthLabel(month)}</b>
        <button onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth} aria-label="Next month">
          ›
        </button>
        {month !== thisMonth && (
          <button className="fin-now" onClick={() => setMonth(thisMonth)}>
            This month
          </button>
        )}
      </div>

      {k && (
        <div className="fin-kpis">
          <div className="fin-kpi big">
            <small>RECEIVED IN {monthLabel(month).toUpperCase()}</small>
            <strong>{money(k.received)}</strong>
            <span className={rd == null ? "" : rd >= 0 ? "up" : "down"}>
              {rd == null
                ? `${k.payments} payment${k.payments === 1 ? "" : "s"}`
                : `${rd >= 0 ? "▲" : "▼"} ${Math.abs(rd)}% vs previous month`}
            </span>
          </div>
          <div className="fin-kpi">
            <small>LESSONS PAID</small>
            <strong>{k.lessonsPaid}</strong>
            <span className={ld == null ? "" : ld >= 0 ? "up" : "down"}>
              {ld == null
                ? `${k.attended} attended`
                : `${ld >= 0 ? "▲" : "▼"} ${Math.abs(ld)}% · ${k.attended} attended`}
            </span>
          </div>
          <div className="fin-kpi">
            <small>LESSONS WORTH</small>
            <strong>{money(k.billed)}</strong>
            <span>{k.billed > k.received ? `${money(k.billed - k.received)} not yet received` : "Fully received"}</span>
          </div>
          <div className={`fin-kpi ${k.dueCount ? "warn" : ""}`}>
            <small>TO COLLECT NOW</small>
            <strong>{money(k.outstandingAmount)}</strong>
            <span>
              {k.dueCount} due · {k.outstandingLessons} lessons unpaid
            </span>
          </div>
          <div className="fin-kpi">
            <small>EXPECTED NEXT 30 / 60 DAYS</small>
            <strong>{money(k.forecast30)}</strong>
            <span>{money(k.forecast60)} in 60 days</span>
          </div>
        </div>
      )}
      {k?.missingPrice && (
        <div className="fin-note">
          Some students have no price per lesson yet, so their amounts show as 0. Set it in the payment dialog.
        </div>
      )}

      {s && (
        <section className="fin-card">
          <header>
            <div>
              <h2>Last 12 months</h2>
              <p>Received money against the value of lessons attended. Click a month to open it.</p>
            </div>
            <span className="fin-legend">
              <i className="r" />
              Received
              <i className="b" />
              Lessons worth
            </span>
          </header>
          <div className="fin-chart" role="img" aria-label="Monthly received and billed">
            {s.months.map((m) => (
              <button
                key={m.month}
                className={`fin-col ${m.month === month ? "on" : ""}`}
                onClick={() => setMonth(m.month)}
                title={`${monthLabel(m.month)}: received ${money(m.received)}, lessons worth ${money(m.billed)}`}
              >
                <span className="fin-bars">
                  <i className="b" style={{ height: `${(100 * m.billed) / max}%` }} />
                  <i className="r" style={{ height: `${(100 * m.received) / max}%` }} />
                </span>
                <em>{m.received ? short(m.received) : ""}</em>
                <b>{m.label}</b>
              </button>
            ))}
          </div>
          <footer>
            12-month total received: <b>{money(s.yearTotal)}</b>
          </footer>
        </section>
      )}

      <section className="fin-card">
        <header>
          <div>
            <h2>To collect</h2>
            <p>Students whose lessons are ready to be paid. Request payment over WhatsApp, or mark it paid.</p>
          </div>
        </header>
        <PaymentsTab
          pays={pays}
          summary={summary}
          loading={!summary}
          onOpen={(p) => setModal({ kind: "details", id: p.id })}
          onRequest={(p) => setModal({ kind: "request", id: p.id })}
          onPaid={(p) => setModal({ kind: "paid", id: p.id })}
        />
      </section>

      {s && (
        <div className="fin-two">
          <section className="fin-card">
            <header>
              <div>
                <h2>Upcoming payments</h2>
                <p>Estimated from each student's recent lesson pace.</p>
              </div>
            </header>
            {!s.upcoming.length && (
              <p className="ac-muted">
                Nothing expected soon. Students who have not had lessons recently are left out.
              </p>
            )}
            <ul className="fin-list">
              {s.upcoming.slice(0, 10).map((u) => (
                <li key={u.id}>
                  <Avatar name={u.name} size={32} />
                  <div>
                    <b>{u.name}</b>
                    <small>
                      {u.lessonsLeft} lesson{u.lessonsLeft === 1 ? "" : "s"} left · {u.perWeek}/week
                    </small>
                  </div>
                  <span>
                    <b>{money(u.amount)}</b>
                    <small>{u.daysAway <= 0 ? "now" : `around ${fdate(u.expectedDate)}`}</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="fin-card">
            <header>
              <div>
                <h2>Payments in {monthLabel(month)}</h2>
                <p>{s.payments.length} recorded</p>
              </div>
              <button className="secondary" onClick={csv} disabled={!s.payments.length}>
                Export CSV
              </button>
            </header>
            {!s.payments.length && <p className="ac-muted">No payments recorded this month.</p>}
            <ul className="fin-list">
              {s.payments.map((p) => (
                <li key={p.id}>
                  <Avatar name={p.name} size={32} />
                  <div>
                    <b>{p.name}</b>
                    <small>
                      {fdate(p.date)} · {p.lessons} lesson{p.lessons === 1 ? "" : "s"}
                      {p.note ? ` · ${p.note}` : ""}
                    </small>
                  </div>
                  <span>
                    <b>{money(p.amount)}</b>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {s && (
        <section className="fin-card">
          <header>
            <div>
              <h2>By student · {monthLabel(month)}</h2>
              <p>Lessons attended this month, money received, and what is still unpaid overall.</p>
            </div>
          </header>
          <div className="fin-table" role="table">
            <div className="fin-tr head" role="row">
              <span>STUDENT</span>
              <span>ATTENDED</span>
              <span>WORTH</span>
              <span>RECEIVED</span>
              <span>UNPAID</span>
            </div>
            {s.students.map((r) => (
              <button
                className="fin-tr"
                role="row"
                key={r.id}
                onClick={() => pays.some((p) => p.id === r.id) && setModal({ kind: "details", id: r.id })}
              >
                <span className="who">
                  <Avatar name={r.name} size={30} />
                  <b>{r.name}</b>
                  {!r.active && <em>inactive</em>}
                </span>
                <span>{r.attended}</span>
                <span>{money(r.billed)}</span>
                <span>{money(r.received)}</span>
                <span className={r.owedLessons ? "owed" : ""}>
                  {r.owedLessons ? `${r.owedLessons} lessons · ${money(r.owedAmount)}` : "—"}
                </span>
              </button>
            ))}
            {!s.students.length && (
              <p className="ac-muted" style={{ padding: 14, margin: 0 }}>
                No activity this month.
              </p>
            )}
          </div>
        </section>
      )}

      {pick && (
        <Modal title="Record a payment" onClose={() => setPick(false)}>
          <p className="ac-muted" style={{ marginTop: 0 }}>
            Choose the student who paid.
          </p>
          <div className="ac-picker" style={{ background: "#fff", maxHeight: 340 }}>
            {pays.map((p) => (
              <button
                key={p.id}
                className="ac-pick fin-pick"
                onClick={() => {
                  setPick(false);
                  setModal({ kind: "paid", id: p.id });
                }}
              >
                <Avatar name={p.name} size={30} />
                <span>{p.name}</span>
                <small className="ac-muted">
                  {p.owed < 0
                    ? `${-p.owed} lesson${p.owed === -1 ? "" : "s"} prepaid`
                    : `${p.owed} unpaid lesson${p.owed === 1 ? "" : "s"}`}
                </small>
              </button>
            ))}
            {!pays.length && (
              <p className="ac-muted" style={{ padding: 10 }}>
                No students.
              </p>
            )}
          </div>
        </Modal>
      )}
      {payFor && modal?.kind === "details" && (
        <PayModal
          token={token}
          p={payFor}
          onClose={() => setModal(null)}
          onChanged={refresh}
          onRequest={() => setModal({ kind: "request", id: payFor.id })}
          onPaid={() => setModal({ kind: "paid", id: payFor.id })}
          onContact={() => setModal({ kind: "contact", id: payFor.id })}
        />
      )}
      {payFor && modal?.kind === "request" && (
        <RequestModal
          token={token}
          p={payFor}
          teacher={user.name}
          cards={cards}
          meId={meId}
          onClose={() => setModal(null)}
          onContact={() => setModal({ kind: "contact", id: payFor.id })}
          onSent={() => {
            setModal(null);
            refresh();
            flash(`WhatsApp opened for ${payFor.name.split(" ")[0]}'s payment request`);
          }}
        />
      )}
      {payFor && modal?.kind === "paid" && (
        <PaidModal
          token={token}
          p={payFor}
          onClose={() => setModal(null)}
          onDone={(pid, name) => {
            setModal(null);
            refresh();
            flash(`Payment recorded for ${name.split(" ")[0]}`, pid);
          }}
        />
      )}
      {payFor && modal?.kind === "contact" && (
        <ContactModal
          token={token}
          studentId={payFor.id}
          name={payFor.name}
          initial={{
            guardianName: payFor.guardianName,
            guardianPhone: payFor.guardianPhone,
            guardianEmail: payFor.guardianEmail,
            phone: payFor.studentPhone,
          }}
          onClose={() => setModal({ kind: "details", id: payFor.id })}
          onSaved={() => {
            refresh();
            setModal({ kind: "details", id: payFor.id });
          }}
        />
      )}
      {toast && (
        <div className="at-undo" role="status">
          <span>{toast.text}</span>
          {toast.undoId && (
            <button
              onClick={async () => {
                try {
                  await api(token, `/pay/payments/${toast.undoId}`, "DELETE");
                  refresh();
                  setToast(null);
                } catch (e: any) {
                  setErr(e.message);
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
