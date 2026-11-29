"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, Avatar, Err, Field, Modal } from "../account/lib";

import { openExternalLink } from "../shared/openLink";
export type Pay = {
  id: number;
  name: string;
  language: string;
  studentPhone: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  teacherIds: number[];
  attended: number;
  paidLessons: number;
  owed: number;
  packageSize: number;
  status: "DUE" | "SOON" | "OK" | "PREPAID";
  price: number | null;
  currency: string;
  payContact: "PARENT" | "STUDENT";
  dueSince: string | null;
  lastPayment: { id: number; date: string; lessons: number; amount: number; currency: string } | null;
  lastRequest: { at: number; to: string; phone: string } | null;
};
export type Card = { userId: number; name: string; number: string; holder: string };
export type PaySummary = { due: number; soon: number; expected: number; students: number };
type Hist = {
  payments: {
    id: number;
    paidOn: string;
    lessons: number;
    amount: number | null;
    currency: string;
    note: string;
    by: string;
  }[];
  requests: { at: number; to: string; phone: string; by: string }[];
};

export const fmtCard = (n: string) =>
  n
    .replace(/\D/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();
export const luhnOk = (n: string) => {
  const d = n.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0,
    alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let x = d.charCodeAt(i) - 48;
    if (alt) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
    alt = !alt;
  }
  return sum % 10 === 0;
};
const money = (n: number | null | undefined, c = "AMD") => (n == null ? "—" : `${n.toLocaleString()} ${c}`);
const fdate = (s: string) =>
  new Date(s + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
const agoMs = (ms: number) => {
  const d = Math.floor((Date.now() - ms) / 1000);
  if (d < 90) return "just now";
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  const dd = Math.floor(d / 86400);
  return dd === 1 ? "yesterday" : `${dd} days ago`;
};
export const STATUS_LABEL: Record<string, string> = {
  DUE: "Payment due",
  SOON: "Almost due",
  OK: "In progress",
  PREPAID: "Prepaid",
};

/** The reminder text, in the student's language. Armenian and Russian are drafts for a native speaker to review. */
export function buildMessage(
  lang: string,
  toParent: boolean,
  p: Pay,
  teacher: string,
  card?: { number: string; holder: string } | null,
) {
  const first = p.name.split(" ")[0],
    parent = p.guardianName.trim(),
    n = Math.max(p.owed, 1),
    amt = p.price ? ` (${(p.price * n).toLocaleString()} ${p.currency})` : "";
  const c =
    card && card.number.replace(/\D/g, "") ? `${fmtCard(card.number)}${card.holder ? ` (${card.holder})` : ""}` : "";
  if (lang === "RU")
    return toParent
      ? `Здравствуйте${parent ? `, ${parent}` : ""}! Это ${teacher} из SAT Academy Demo. ${first} посетил(а) ${n} занятий, поэтому пора оплатить следующий пакет${amt}.${c ? ` Пожалуйста, переведите на карту: ${c}.` : ""} Пожалуйста, сообщите, когда оплата будет произведена, или напишите мне, если есть вопросы. Спасибо!`
      : `Привет, ${first}! Это ${teacher} из SAT Academy Demo. Ты посетил(а) ${n} занятий, поэтому пора оплатить следующий пакет${amt}.${c ? ` Переведи на карту: ${c}.` : ""} Дай знать, когда оплатишь. Спасибо!`;
  if (lang === "HY")
    return toParent
      ? `Բարև Ձեզ${parent ? `, ${parent}` : ""}։ Սա ${teacher}-ն է՝ SAT Academy Demo-ից։ ${first}-ը անցել է ${n} դաս, ուստի ժամանակն է վճարել հաջորդ փաթեթի համար${amt}։${c ? ` Խնդրում եմ փոխանցել քարտին՝ ${c}։` : ""} Խնդրում եմ տեղեկացնել, երբ վճարումը կատարվի, կամ գրեք ինձ, եթե հարցեր ունեք։ Շնորհակալություն`
      : `Բարև, ${first}։ Սա ${teacher}-ն է՝ SAT Academy Demo-ից։ Դու անցել ես ${n} դաս, ուստի ժամանակն է վճարել հաջորդ փաթեթի համար${amt}։${c ? ` Փոխանցիր քարտին՝ ${c}։` : ""} Տեղեկացրու, երբ վճարես։ Շնորհակալություն`;
  return toParent
    ? `Hello${parent ? ` ${parent}` : ""}, this is ${teacher} from SAT Academy Demo. ${first} has completed ${n} lessons, so it is time for the next payment${amt}.${c ? ` Please transfer to card: ${c}.` : ""} Please let us know once it is done, or write to me here if you have any questions. Thank you!`
    : `Hi ${first}, this is ${teacher} from SAT Academy Demo. You have completed ${n} lessons, so it is time for the next payment${amt}.${c ? ` Please transfer to card: ${c}.` : ""} Please let me know once it is done. Thank you!`;
}

/** Lessons counter shown next to each student in the attendance list. */
export function PayChip({ p, onOpen }: { p: Pay; onOpen: () => void }) {
  const pct = Math.max(0, Math.min(100, (p.owed / p.packageSize) * 100));
  return (
    <button
      className={`pay-chip ${p.status.toLowerCase()}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      title={
        p.status === "DUE"
          ? `${p.owed} unpaid lessons: payment due`
          : `${Math.max(0, p.owed)} of ${p.packageSize} lessons toward the next payment`
      }
    >
      <svg viewBox="0 0 22 22" aria-hidden>
        <circle cx="11" cy="11" r="8.5" className="bg" />
        <circle cx="11" cy="11" r="8.5" className="fg" strokeDasharray={`${(pct / 100) * 53.4} 53.4`} />
      </svg>
      <span>
        {p.status === "DUE"
          ? `Payment due · ${p.owed}`
          : p.status === "PREPAID"
            ? `Prepaid ${-p.owed}`
            : `${Math.max(0, p.owed)}/${p.packageSize}`}
      </span>
    </button>
  );
}

export function usePayments(token: string, tq: string) {
  const [pays, setPays] = useState<Pay[]>([]),
    [summary, setSummary] = useState<PaySummary | null>(null),
    [cards, setCards] = useState<Card[]>([]),
    [meId, setMeId] = useState(0),
    [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await api<{ summary: PaySummary; students: Pay[]; cards: Card[]; meId: number }>(
        token,
        `/pay/overview${tq ? `?${tq.slice(1)}` : ""}`,
      );
      setPays(r.students);
      setSummary(r.summary);
      setCards(r.cards);
      setMeId(r.meId);
      setErr("");
    } catch (e: any) {
      setErr(e.message);
    }
  }, [token, tq]);
  useEffect(() => {
    load();
  }, [load]);
  return { pays, summary, cards, meId, err, reload: load };
}

/* ---------- payments tab ---------- */
export function PaymentsTab({
  pays,
  summary,
  onOpen,
  onRequest,
  onPaid,
  loading,
}: {
  pays: Pay[];
  summary: PaySummary | null;
  onOpen: (p: Pay) => void;
  onRequest: (p: Pay) => void;
  onPaid: (p: Pay) => void;
  loading: boolean;
}) {
  const [filter, setFilter] = useState<"NEEDS" | "ALL">("NEEDS");
  const groups: { key: Pay["status"]; title: string }[] = [
    { key: "DUE", title: "Payment due" },
    { key: "SOON", title: "Almost due" },
    { key: "OK", title: "In progress" },
    { key: "PREPAID", title: "Prepaid" },
  ];
  const shown = pays.filter((p) => filter === "ALL" || p.status === "DUE" || p.status === "SOON");
  return (
    <section className="at-card">
      <header className="at-dayhead">
        <div>
          <h2>Payments</h2>
          <p>
            A payment is due after {pays[0]?.packageSize ?? 10} lessons the student attended (present or late). Mark it
            paid when the money arrives.
          </p>
        </div>
      </header>
      {summary && (
        <div className="pay-stats">
          <div className={summary.due ? "warn" : ""}>
            <b>{summary.due}</b>
            <small>due now</small>
          </div>
          <div>
            <b>{summary.soon}</b>
            <small>almost due</small>
          </div>
          <div>
            <b>{summary.expected ? money(summary.expected) : "—"}</b>
            <small>expected</small>
          </div>
        </div>
      )}
      <div className="at-filters">
        <div className="chips" role="group">
          <button className={filter === "NEEDS" ? "on" : ""} onClick={() => setFilter("NEEDS")}>
            Needs attention <i>{(summary?.due ?? 0) + (summary?.soon ?? 0)}</i>
          </button>
          <button className={filter === "ALL" ? "on" : ""} onClick={() => setFilter("ALL")}>
            All students <i>{pays.length}</i>
          </button>
        </div>
      </div>
      {loading && !pays.length && (
        <ul className="at-roster">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="skel">
              <i />
            </li>
          ))}
        </ul>
      )}
      {groups.map((g) => {
        const rows = shown.filter((p) => p.status === g.key);
        if (!rows.length) return null;
        return (
          <div className="pay-group" key={g.key}>
            <h3 className={g.key.toLowerCase()}>
              {g.title} <i>{rows.length}</i>
            </h3>
            <ul className="pay-list">
              {rows.map((p) => (
                <li key={p.id} className={`pay-row ${p.status.toLowerCase()}`}>
                  <button className="who" onClick={() => onOpen(p)}>
                    <Avatar name={p.name} size={40} />
                    <span>
                      <b>{p.name}</b>
                      <small>
                        {p.lastPayment
                          ? `Last paid ${fdate(p.lastPayment.date)} · ${p.lastPayment.lessons} lessons`
                          : "No payment recorded yet"}
                      </small>
                    </span>
                  </button>
                  <div className="prog" aria-label={`${p.owed} of ${p.packageSize} lessons`}>
                    <div className="track">
                      <i style={{ width: `${Math.max(0, Math.min(100, (p.owed / p.packageSize) * 100))}%` }} />
                    </div>
                    <small>
                      {p.status === "PREPAID"
                        ? `${-p.owed} lessons prepaid`
                        : p.status === "DUE"
                          ? `${p.owed} lessons unpaid${p.dueSince ? ` · due since ${fdate(p.dueSince)}` : ""}`
                          : `${Math.max(0, p.owed)} of ${p.packageSize} lessons`}
                    </small>
                  </div>
                  <div className="act">
                    {p.status !== "PREPAID" && (
                      <button className="secondary" onClick={() => onRequest(p)}>
                        {p.lastRequest && Date.now() - p.lastRequest.at < 864e5 * 3
                          ? "Remind again"
                          : "Request payment"}
                      </button>
                    )}
                    <button className={p.status === "DUE" ? "primary" : "secondary"} onClick={() => onPaid(p)}>
                      Mark paid
                    </button>
                  </div>
                  {p.lastRequest && p.status !== "PREPAID" && (
                    <p className="pay-lastreq">
                      Requested {agoMs(p.lastRequest.at)}
                      {p.lastRequest.to ? ` from ${p.lastRequest.to}` : ""} on WhatsApp
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {!loading && !shown.length && (
        <div className="at-empty">
          <b>{filter === "NEEDS" ? "No payments due" : "No students yet"}</b>
          <span>
            {filter === "NEEDS" ? "Nobody is close to the next payment." : "Students attached to you appear here."}
          </span>
        </div>
      )}
    </section>
  );
}

/* ---------- details ---------- */
export function PayModal({
  token,
  p,
  onClose,
  onRequest,
  onPaid,
  onContact,
  onChanged,
}: {
  token: string;
  p: Pay;
  onClose: () => void;
  onRequest: () => void;
  onPaid: () => void;
  onContact: () => void;
  onChanged: () => void;
}) {
  const [hist, setHist] = useState<Hist | null>(null),
    [form, setForm] = useState({
      packageSize: String(p.packageSize),
      price: p.price == null ? "" : String(p.price),
      payContact: p.payContact,
      startingCount: String((p as any).startingCount ?? 0),
    }),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [saved, setSaved] = useState(false);
  const loadH = useCallback(
    () =>
      api<Hist>(token, `/pay/${p.id}/history`)
        .then(setHist)
        .catch((e) => setErr(e.message)),
    [token, p.id],
  );
  useEffect(() => {
    loadH();
  }, [loadH]);
  async function saveSettings() {
    setBusy(true);
    setErr("");
    try {
      await api(token, `/pay/${p.id}/settings`, "PUT", {
        packageSize: form.packageSize,
        price: form.price,
        payContact: form.payContact,
        startingCount: form.startingCount,
      });
      setSaved(true);
      onChanged();
      setTimeout(() => setSaved(false), 2000);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  async function undo(id: number) {
    try {
      await api(token, `/pay/payments/${id}`, "DELETE");
      await loadH();
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    }
  }
  const pct = Math.max(0, Math.min(100, (p.owed / p.packageSize) * 100));
  return (
    <Modal title={p.name} onClose={onClose} wide>
      <div className={`pm-hero ${p.status.toLowerCase()}`}>
        <div className="pm-ring" aria-hidden>
          <svg viewBox="0 0 44 44">
            <circle cx="22" cy="22" r="18" className="bg" />
            <circle cx="22" cy="22" r="18" className="fg" strokeDasharray={`${(pct / 100) * 113} 113`} />
          </svg>
          <b>{Math.max(0, p.owed)}</b>
          <small>of {p.packageSize}</small>
        </div>
        <div className="pm-sum">
          <span className={`pay-badge ${p.status.toLowerCase()}`}>{STATUS_LABEL[p.status]}</span>
          {p.price != null && p.owed > 0 && (
            <strong className="pm-amount">{money(p.owed * p.price, p.currency)}</strong>
          )}
          <p>
            {p.status === "DUE"
              ? `${p.owed} lessons attended since the last payment${p.dueSince ? `, due since ${fdate(p.dueSince)}` : ""}.`
              : p.status === "PREPAID"
                ? `${-p.owed} lessons are already paid for.`
                : `${Math.max(0, p.owed)} lessons attended since the last payment.`}
          </p>
          <small>
            {p.attended} lessons attended in total · {p.paidLessons} paid
          </small>
        </div>
      </div>
      <div className="pm-actions">
        <button className="secondary" onClick={onRequest}>
          Request payment
        </button>
        <button className="primary" onClick={onPaid}>
          Mark paid
        </button>
      </div>
      <Err msg={err} />
      <div className="pm-grid">
        <section className="pm-card">
          <h4>Parent / guardian</h4>
          <dl className="pay-kv">
            <dt>Name</dt>
            <dd>{p.guardianName || <i>Not set</i>}</dd>
            <dt>Phone</dt>
            <dd>{p.guardianPhone || <i>Not set</i>}</dd>
            <dt>Student phone</dt>
            <dd>{p.studentPhone || <i>Not set</i>}</dd>
          </dl>
          <button className="secondary pm-bottom" onClick={onContact}>
            Edit contact details
          </button>
        </section>
        <section className="pm-card">
          <h4>Billing for this student</h4>
          <div className="ac-row2">
            <Field label="Lessons per payment">
              <input
                inputMode="numeric"
                value={form.packageSize}
                onChange={(e) => setForm({ ...form, packageSize: e.target.value })}
              />
            </Field>
            <Field label="Price per lesson (AMD)">
              <input
                inputMode="numeric"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="e.g. 6000"
              />
            </Field>
          </div>
          {Number(form.price) > 0 && Number(form.packageSize) > 0 && (
            <p className="ac-muted pm-calc">
              = {(Number(form.price) * Number(form.packageSize)).toLocaleString()} AMD per {form.packageSize} lessons
            </p>
          )}
          <Field label="Classes already attended when added">
            <input
              inputMode="numeric"
              maxLength={2}
              value={form.startingCount}
              onChange={(e) => setForm({ ...form, startingCount: e.target.value.replace(/[^\d]/g, "") })}
              placeholder="0"
            />
          </Field>
          <div className="ac-field">
            <span>Send payment requests to</span>
            <div className="ac-seg block">
              <button
                type="button"
                className={form.payContact === "PARENT" ? "on" : ""}
                onClick={() => setForm({ ...form, payContact: "PARENT" })}
              >
                Parent
              </button>
              <button
                type="button"
                className={form.payContact === "STUDENT" ? "on" : ""}
                onClick={() => setForm({ ...form, payContact: "STUDENT" })}
              >
                Student
              </button>
            </div>
          </div>
          <button className="secondary pm-bottom" onClick={saveSettings} disabled={busy}>
            {saved ? "Saved ✓" : "Save billing"}
          </button>
        </section>
      </div>
      <h4 style={{ margin: "18px 0 8px" }}>Payments</h4>
      {hist === null ? (
        <p className="ac-muted">Loading…</p>
      ) : !hist.payments.length ? (
        <p className="ac-muted">No payments recorded yet.</p>
      ) : (
        <ul className="pay-hist">
          {hist.payments.map((x) => (
            <li key={x.id}>
              <div>
                <b>{fdate(x.paidOn)}</b>
                <small>
                  {x.lessons} lessons{x.note ? ` · ${x.note}` : ""}
                  {x.by ? ` · by ${x.by}` : ""}
                </small>
              </div>
              <span>{money(x.amount, x.currency)}</span>
              <button className="ac-link danger" onClick={() => undo(x.id)} aria-label="Delete this payment">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {hist && hist.requests.length > 0 && (
        <>
          <h4 style={{ margin: "18px 0 8px" }}>Requests sent</h4>
          <ul className="pay-hist">
            {hist.requests.map((r, i) => (
              <li key={i}>
                <div>
                  <b>{agoMs(r.at)}</b>
                  <small>
                    WhatsApp to {r.to || "contact"} ({r.phone}){r.by ? ` · by ${r.by}` : ""}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

/* ---------- mark as paid ---------- */
export function PaidModal({
  token,
  p,
  onClose,
  onDone,
}: {
  token: string;
  p: Pay;
  onClose: () => void;
  onDone: (paymentId: number, name: string) => void;
}) {
  const initialLessons = p.owed > 0 && p.owed < p.packageSize ? p.packageSize : p.packageSize;
  const [lessons, setLessons] = useState(String(initialLessons)),
    [amount, setAmount] = useState(p.price != null ? String(p.price * initialLessons) : ""),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10)),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [touchedAmt, setTouchedAmt] = useState(false);
  const n = Number(lessons) || 0,
    after = p.owed - n;
  const setL = (v: string) => {
    setLessons(v);
    if (!touchedAmt && p.price != null && Number(v) > 0) setAmount(String(Math.round(p.price * Number(v))));
  };
  async function submit() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ id: number }>(token, `/pay/${p.id}/paid`, "POST", { lessons, amount, paidOn: date, note });
      onDone(r.id, p.name);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Mark payment received`} onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        {p.name} has <b>{Math.max(0, p.owed)}</b> unpaid lesson{p.owed === 1 ? "" : "s"}.
      </p>
      <Err msg={err} />
      <div className="ac-row2">
        <Field label="Lessons paid">
          <input inputMode="numeric" autoFocus value={lessons} onChange={(e) => setL(e.target.value)} />
        </Field>
        <Field label={`Amount (${p.currency})`}>
          <input
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setTouchedAmt(true);
            }}
            placeholder="optional"
          />
        </Field>
      </div>
      <div className="ac-row2">
        <Field label="Date received">
          <input
            type="date"
            value={date}
            max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Note" hint="Optional">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Cash, bank transfer…"
            maxLength={300}
          />
        </Field>
      </div>
      {n > 0 && (
        <div className={`pay-after ${after < 0 ? "pre" : after >= p.packageSize ? "still" : ""}`}>
          {after < 0
            ? `This leaves ${-after} lesson${-after === 1 ? "" : "s"} prepaid.`
            : after >= p.packageSize
              ? `${after} lessons will still be unpaid, so another payment stays due.`
              : `After this, ${after} lesson${after === 1 ? "" : "s"} count toward the next payment.`}
        </div>
      )}
      <div className="ac-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={submit} disabled={busy || n < 1}>
          {busy ? "Saving…" : "Mark as paid"}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- request payment over WhatsApp ---------- */
export function RequestModal({
  token,
  p,
  teacher,
  cards,
  meId,
  onClose,
  onSent,
  onContact,
}: {
  token: string;
  p: Pay;
  teacher: string;
  cards: Card[];
  meId: number;
  onClose: () => void;
  onSent: () => void;
  onContact: () => void;
}) {
  const [contact, setContact] = useState<"PARENT" | "STUDENT">(
    p.payContact === "PARENT" && !p.guardianPhone && p.studentPhone ? "STUDENT" : p.payContact,
  );
  const [lang, setLang] = useState(p.language || "EN"),
    [phone, setPhone] = useState(""),
    [msg, setMsg] = useState(""),
    [edited, setEdited] = useState(false),
    [remember, setRemember] = useState(false),
    [saveNum, setSaveNum] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [copied, setCopied] = useState(false);
  const defaultCard =
    cards.find((c) => c.userId === meId) ?? cards.find((c) => p.teacherIds.includes(c.userId)) ?? cards[0];
  const [cardNum, setCardNum] = useState(defaultCard ? fmtCard(defaultCard.number) : ""),
    [cardHolder, setCardHolder] = useState(defaultCard?.holder ?? ""),
    [saveCard, setSaveCard] = useState(false);
  const mineCard = cards.find((c) => c.userId === meId);
  const cardDigits = cardNum.replace(/\D/g, "");
  const cardChanged = cardDigits.length > 0 && cardDigits !== (mineCard?.number ?? "");
  const saved = contact === "PARENT" ? p.guardianPhone : p.studentPhone;
  const toName = contact === "PARENT" ? p.guardianName : p.name;
  useEffect(() => {
    setPhone(saved);
    setSaveNum(false);
  }, [saved, contact]);
  useEffect(() => {
    if (!edited)
      setMsg(
        buildMessage(
          lang,
          contact === "PARENT",
          p,
          teacher,
          cardDigits ? { number: cardDigits, holder: cardHolder.trim() } : null,
        ),
      );
  }, [lang, contact, edited, p, teacher, cardDigits, cardHolder]);
  const changedNumber = phone.trim() !== "" && phone.trim() !== saved;
  async function send() {
    setBusy(true);
    setErr("");
    try {
      if (saveCard && cardChanged) await api(token, "/acc/me/card", "PUT", { number: cardDigits, holder: cardHolder });
      if (saveNum && changedNumber)
        await api(
          token,
          `/acc/students/${p.id}/contact`,
          "PUT",
          contact === "PARENT"
            ? { guardianName: p.guardianName, guardianPhone: phone, guardianEmail: p.guardianEmail }
            : { guardianName: p.guardianName, guardianPhone: p.guardianPhone, guardianEmail: p.guardianEmail, phone },
        );
      const r = await api<{ url: string }>(token, `/pay/${p.id}/request`, "POST", {
        toName,
        toPhone: phone,
        message: msg,
        payContact: contact,
        remember,
      });
      openExternalLink(r.url);
      onSent();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Request payment" onClose={onClose} busy={busy} wide>
      <div className="pay-hero small">
        <Avatar name={p.name} size={40} />
        <div>
          <b>{p.name}</b>
          <small>
            {p.owed} lessons since the last payment{p.price ? ` · ${money(p.price, p.currency)}` : ""}
          </small>
        </div>
      </div>
      {p.lastRequest && Date.now() - p.lastRequest.at < 864e5 && (
        <div className="pay-warn">
          A request was already sent {agoMs(p.lastRequest.at)}. Send another only if needed.
        </div>
      )}
      <Err msg={err} />
      <div className="ac-field">
        <span>Send to</span>
        <div className="ac-seg block">
          <button type="button" className={contact === "PARENT" ? "on" : ""} onClick={() => setContact("PARENT")}>
            Parent{p.guardianName ? ` · ${p.guardianName.split(" ")[0]}` : ""}
          </button>
          <button type="button" className={contact === "STUDENT" ? "on" : ""} onClick={() => setContact("STUDENT")}>
            Student · {p.name.split(" ")[0]}
          </button>
        </div>
      </div>
      <Field
        label="WhatsApp number"
        hint={
          saved
            ? "Saved number filled in, you can change it"
            : `No ${contact === "PARENT" ? "parent" : "student"} number saved. Type one`
        }
      >
        <input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 010 1234" />
      </Field>
      {changedNumber && (
        <label className="pay-check">
          <input type="checkbox" checked={saveNum} onChange={(e) => setSaveNum(e.target.checked)} />
          <span>Save this as the {contact === "PARENT" ? "parent" : "student"}’s number</span>
        </label>
      )}
      <div className="pay-card">
        <div className="ac-field" style={{ marginBottom: 8 }}>
          <span>
            Transfer to card <small>{cardDigits ? "Included in the message" : "Add a card to include it"}</small>
          </span>
          {cards.length > 1 && (
            <div className="pay-langs" role="group" aria-label="Choose a saved card">
              {cards.map((c) => (
                <button
                  key={c.userId}
                  type="button"
                  className={cardDigits === c.number ? "on" : ""}
                  onClick={() => {
                    setCardNum(fmtCard(c.number));
                    setCardHolder(c.holder);
                    setSaveCard(false);
                  }}
                >
                  {c.userId === meId ? "My card" : c.name.split(" ")[0]} ·· {c.number.slice(-4)}
                </button>
              ))}
            </div>
          )}
          <div className="ac-row2">
            <input
              inputMode="numeric"
              value={cardNum}
              onChange={(e) => setCardNum(fmtCard(e.target.value).slice(0, 23))}
              placeholder="0000 0000 0000 0000"
              aria-label="Card number"
            />
            <input
              value={cardHolder}
              onChange={(e) => setCardHolder(e.target.value)}
              placeholder="Name on card (optional)"
              maxLength={120}
              aria-label="Name on the card"
            />
          </div>
          {cardDigits.length >= 13 && !luhnOk(cardDigits) && (
            <small className="pay-bad">This card number does not look right. Please check the digits.</small>
          )}
        </div>
        {cardChanged && luhnOk(cardDigits) && (
          <label className="pay-check">
            <input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} />
            <span>Save this as my payment card</span>
          </label>
        )}
      </div>
      <div className="ac-field">
        <span>
          Message <small>{msg.length}/1500</small>
        </span>
        <div className="pay-langs" role="group" aria-label="Message language">
          {(["EN", "HY", "RU"] as const).map((l) => (
            <button
              key={l}
              type="button"
              className={lang === l ? "on" : ""}
              onClick={() => {
                setLang(l);
                setEdited(false);
              }}
            >
              {l === "EN" ? "English" : l === "HY" ? "Հայերեն" : "Русский"}
            </button>
          ))}
          {edited && (
            <button type="button" className="reset" onClick={() => setEdited(false)}>
              Reset text
            </button>
          )}
        </div>
        <textarea
          rows={6}
          value={msg}
          onChange={(e) => {
            setMsg(e.target.value);
            setEdited(true);
          }}
          maxLength={1500}
        />
        {/[\u{10000}-\u{10FFFF}\u{2190}-\u{2BFF}]/u.test(msg) && (
          <small className="pay-bad">
            Emoji do not show correctly when opened from a link, so they are left out of the WhatsApp link. Use “Copy
            text” and paste to keep them.
          </small>
        )}
        {lang !== "EN" && (
          <small className="ac-muted">Armenian and Russian texts are drafts. Please read them before sending.</small>
        )}
      </div>
      <label className="pay-check">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <span>
          Use {contact === "PARENT" ? "the parent" : "the student"} by default for {p.name.split(" ")[0]}
        </span>
      </label>
      <p className="ac-muted" style={{ margin: "6px 0 0" }}>
        WhatsApp opens with this message ready. You press send there.
      </p>
      <div className="ac-actions" style={{ marginTop: 14 }}>
        <button className="ac-link" style={{ marginRight: "auto" }} onClick={onContact}>
          Edit parent contact
        </button>
        <button
          className="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(msg);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
        >
          {copied ? "Copied ✓" : "Copy text"}
        </button>
        <button className="primary" onClick={send} disabled={busy || !phone.trim() || !msg.trim()}>
          {busy ? "Opening…" : "Open WhatsApp"}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- parent contact ---------- */
export function ContactModal({
  token,
  studentId,
  name,
  initial,
  onClose,
  onSaved,
}: {
  token: string;
  studentId: number;
  name: string;
  initial: { guardianName: string; guardianPhone: string; guardianEmail: string; phone: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState(initial),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api(token, `/acc/students/${studentId}/contact`, "PUT", f);
      onSaved();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Contact details · ${name.split(" ")[0]}`} onClose={onClose} busy={busy}>
      <Err msg={err} />
      <Field label="Parent / guardian name">
        <input value={f.guardianName} onChange={(e) => setF({ ...f, guardianName: e.target.value })} autoFocus />
      </Field>
      <Field label="Parent phone / WhatsApp" hint="With country code">
        <input
          inputMode="tel"
          value={f.guardianPhone}
          onChange={(e) => setF({ ...f, guardianPhone: e.target.value })}
          placeholder="+1 555 010 1234"
        />
      </Field>
      <Field label="Parent email" hint="Optional">
        <input type="email" value={f.guardianEmail} onChange={(e) => setF({ ...f, guardianEmail: e.target.value })} />
      </Field>
      <Field label="Student phone / WhatsApp">
        <input
          inputMode="tel"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
          placeholder="+1 555 010 1234"
        />
      </Field>
      <div className="ac-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Modal>
  );
}

/** Card number and name on card for a teacher or admin. Only the card number is needed: never the CVV or expiry date. */
export function CardModal({
  token,
  userId,
  self,
  name,
  initial,
  onClose,
  onSaved,
}: {
  token: string;
  userId: number;
  self: boolean;
  name: string;
  initial: { number: string; holder: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [num, setNum] = useState(fmtCard(initial.number)),
    [holder, setHolder] = useState(initial.holder),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const digits = num.replace(/\D/g, "");
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api(token, self ? "/acc/me/card" : `/acc/users/${userId}/card`, "PUT", { number: digits, holder });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={self ? "My payment card" : `Payment card · ${name.split(" ")[0]}`} onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0, lineHeight: 1.5 }}>
        This is the card parents transfer lesson payments to. It is added to payment requests sent on WhatsApp.{" "}
        <b>Enter only the card number.</b> Never enter the CVV or the expiry date.
      </p>
      <Err msg={err} />
      <Field label="Card number">
        <input
          inputMode="numeric"
          autoFocus
          value={num}
          onChange={(e) => setNum(fmtCard(e.target.value).slice(0, 23))}
          placeholder="0000 0000 0000 0000"
          autoComplete="off"
        />
      </Field>
      {digits.length >= 13 && !luhnOk(digits) && (
        <div className="ac-err">This card number does not look right. Please check the digits.</div>
      )}
      <Field label="Name on the card" hint="Optional, shown to the parent">
        <input
          value={holder}
          onChange={(e) => setHolder(e.target.value)}
          placeholder="e.g. ALEX MORGAN"
          maxLength={120}
          autoComplete="off"
        />
      </Field>
      <div className="ac-actions">
        {initial.number && (
          <button
            className="ac-link danger"
            style={{ marginRight: "auto" }}
            onClick={async () => {
              setBusy(true);
              try {
                await api(token, self ? "/acc/me/card" : `/acc/users/${userId}/card`, "PUT", {
                  number: "",
                  holder: "",
                });
                onSaved();
              } catch (e: any) {
                setErr(e.message);
                setBusy(false);
              }
            }}
          >
            Remove card
          </button>
        )}
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={save} disabled={busy || (digits.length > 0 && !luhnOk(digits))}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </Modal>
  );
}

export const usePaySummaryLine = (pays: Pay[]) =>
  useMemo(
    () => ({
      due: pays.filter((p) => p.status === "DUE").length,
      soon: pays.filter((p) => p.status === "SOON").length,
    }),
    [pays],
  );
