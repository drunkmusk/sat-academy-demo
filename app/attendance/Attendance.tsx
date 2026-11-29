"use client";
import CalendarPicker from "../shared/CalendarPicker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./attendance.css";
import { api, Avatar, Err, Modal } from "../account/lib";
import { ContactModal, PayChip, PayModal, PaidModal, RequestModal, usePayments, type Pay } from "./Payments";

type St = "PRESENT" | "ABSENT" | "EXCUSED";
type Row = { id: number; name: string; status: St | null; note: string; rate: number | null; sessions: number };
type Day = { date: string; students: Row[]; counts: Record<string, number> };
type WeekDay = { date: string; marked: number; total: number; present: number; absent: number; excused: number };
type Hist = {
  id: number;
  name: string;
  rate: number | null;
  present: number;
  absent: number;
  excused: number;
  streak: number;
  days: Record<string, St>;
};

const STATUSES: { k: St; label: string; key: string; icon: string }[] = [
  { k: "PRESENT", label: "Present", key: "P", icon: "✓" },
  { k: "ABSENT", label: "Absent", key: "A", icon: "✕" },
  { k: "EXCUSED", label: "Excused", key: "E", icon: "i" },
];
const iso = (d: Date) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
const parse = (s: string) => new Date(s + "T12:00:00");
const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const monday = (s: string) => {
  const d = parse(s);
  const w = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - w);
  return iso(d);
};
const long = (s: string) => parse(s).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
const tone = (r: number | null) => (r === null ? "none" : r >= 85 ? "good" : r >= 70 ? "mid" : "low");

export default function Attendance({
  token,
  user,
  go,
  openReq,
}: {
  token: string;
  user: { id: number; name: string; roles: string[] };
  go: (v: string, arg?: { id?: number; tab?: string }) => void;
  openReq?: { tab?: string; id?: number } | null;
}) {
  const admin = user.roles.includes("ADMIN");
  const today = iso(new Date());
  const [date, setDate] = useState(today),
    [tab, setTab] = useState<"day" | "history" | "payments">("day"),
    [teacherId, setTeacherId] = useState(""),
    [teachers, setTeachers] = useState<{ id: number; name: string }[]>([]);
  const [day, setDay] = useState<Day | null>(null),
    [week, setWeek] = useState<WeekDay[]>([]),
    [hist, setHist] = useState<{ students: Hist[]; weeks: number } | null>(null);
  const [filter, setFilter] = useState<St | "UNMARKED" | "">(""),
    [q, setQ] = useState(""),
    [err, setErr] = useState(""),
    [saving, setSaving] = useState(0),
    [savedAt, setSavedAt] = useState(0),
    [openNote, setOpenNote] = useState<number | null>(null);
  const [undo, setUndo] = useState<{ id: number; name: string; prev: St | null; prevNote: string } | null>(null),
    [confirmClear, setConfirmClear] = useState(false),
    [loading, setLoading] = useState(true);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    weekTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    dateInput = useRef<HTMLInputElement>(null);
  const tq = teacherId ? `&teacherId=${teacherId}` : "";
  const { pays, summary, cards, meId, reload: reloadPays } = usePayments(token, tq);
  const [payModal, setPayModal] = useState<{ kind: "details" | "request" | "paid" | "contact"; id: number } | null>(
      null,
    ),
    [payToast, setPayToast] = useState<{ text: string; undoId?: number } | null>(null);
  const payFor = payModal ? pays.find((x) => x.id === payModal.id) : undefined,
    payById = useMemo(() => new Map(pays.map((x) => [x.id, x])), [pays]);
  useEffect(() => {
    if (openReq?.tab === "payments") go("finance");
    if (openReq?.id && pays.length) setPayModal({ kind: "details", id: openReq.id });
  }, [openReq, pays.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const toastPay = (text: string, undoId?: number) => {
    setPayToast({ text, undoId });
    setTimeout(() => setPayToast(null), 7000);
  };
  const future = date > today;

  useEffect(() => {
    if (admin)
      api<{ id: number; name: string }[]>(token, "/att/teachers")
        .then(setTeachers)
        .catch(() => {});
  }, [token, admin]);
  const loadDay = useCallback(async () => {
    try {
      setDay(await api<Day>(token, `/att/day?date=${date}${tq}`));
      setErr("");
    } catch (e: any) {
      setErr(e.message);
    }
    setLoading(false);
  }, [token, date, tq]);
  const loadWeek = useCallback(async () => {
    try {
      setWeek(await api<WeekDay[]>(token, `/att/week?start=${monday(date)}${tq}`));
    } catch {
      /* strip is optional */
    }
  }, [token, date, tq]);
  useEffect(() => {
    setLoading(true);
    setOpenNote(null);
    loadDay();
  }, [loadDay]);
  useEffect(() => {
    loadWeek();
  }, [monday(date), teacherId, token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab === "history")
      api<{ students: Hist[]; weeks: number }>(token, `/att/history?weeks=8${tq}`)
        .then(setHist)
        .catch((e) => setErr(e.message));
  }, [tab, token, tq, savedAt]);
  const refreshWeekSoon = () => {
    if (weekTimer.current) clearTimeout(weekTimer.current);
    weekTimer.current = setTimeout(() => {
      loadWeek();
      reloadPays();
    }, 500);
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, UNMARKED: 0 };
    day?.students.forEach((s) => {
      c[s.status ?? "UNMARKED"]++;
    });
    return c;
  }, [day]);
  const rows = useMemo(
    () =>
      (day?.students ?? []).filter(
        (s) =>
          (!filter || (filter === "UNMARKED" ? !s.status : s.status === filter)) &&
          (!q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [day, filter, q],
  );

  async function put(id: number, status: St | null, note: string) {
    setSaving((n) => n + 1);
    try {
      await api(token, "/att/mark", "PUT", { studentId: id, date, status, note });
      setSavedAt(Date.now());
      refreshWeekSoon();
    } catch (e: any) {
      setErr(e.message);
      loadDay();
    }
    setSaving((n) => n - 1);
  }
  function setRow(id: number, patch: Partial<Row>) {
    setDay((d) => d && { ...d, students: d.students.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  }
  function mark(s: Row, st: St) {
    if (future) return;
    const next = s.status === st ? null : st;
    const prev = s.status,
      prevNote = s.note;
    setRow(s.id, { status: next, note: next ? s.note : "" });
    setErr("");
    put(s.id, next, next ? s.note : "");
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ id: s.id, name: s.name, prev, prevNote });
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
  }
  function undoLast() {
    if (!undo) return;
    setRow(undo.id, { status: undo.prev, note: undo.prevNote });
    put(undo.id, undo.prev, undo.prev ? undo.prevNote : "");
    setUndo(null);
  }
  async function markAll() {
    if (future) return;
    setSaving((n) => n + 1);
    try {
      await api(token, "/att/mark-all", "POST", {
        date,
        status: "PRESENT",
        teacherId: teacherId ? Number(teacherId) : null,
      });
      await loadDay();
      setSavedAt(Date.now());
      refreshWeekSoon();
    } catch (e: any) {
      setErr(e.message);
    }
    setSaving((n) => n - 1);
  }
  async function clearDay() {
    setConfirmClear(false);
    setSaving((n) => n + 1);
    try {
      await api(token, "/att/clear-day", "POST", { date, teacherId: teacherId ? Number(teacherId) : null });
      await loadDay();
      setSavedAt(Date.now());
      refreshWeekSoon();
    } catch (e: any) {
      setErr(e.message);
    }
    setSaving((n) => n - 1);
  }

  // keyboard: P / L / A / E on the focused student, arrows to move between students, [ and ] to change day
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (tab !== "day" || t.closest("input,textarea,select,[role=dialog]") || e.metaKey || e.ctrlKey || e.altKey)
        return;
      if (e.key === "[") {
        setDate((d) => addDays(d, -1));
        return;
      }
      if (e.key === "]") {
        setDate((d) => addDays(d, 1));
        return;
      }
      const row = t.closest<HTMLElement>("[data-sid]");
      if (!row) return;
      const sid = Number(row.dataset.sid),
        s = day?.students.find((x) => x.id === sid);
      if (!s) return;
      const st = STATUSES.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (st) {
        e.preventDefault();
        mark(s, st.k);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = [...document.querySelectorAll<HTMLElement>("[data-sid]")];
        const i = list.indexOf(row);
        list[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }); // runs each render so it always sees the latest rows

  const wk = monday(date);
  const unmarked = counts.UNMARKED;
  const markedPct =
    day && day.students.length ? Math.round(((day.students.length - unmarked) / day.students.length) * 100) : 0;
  const overall = hist
    ? (() => {
        const p = hist.students.reduce((a, s) => a + s.present, 0),
          t = hist.students.reduce((a, s) => a + s.present + s.absent, 0);
        return t ? Math.round((p / t) * 100) : null;
      })()
    : null;

  return (
    <div className="page at-page">
      <div className="at-head">
        <div>
          <h1>Attendance</h1>
          <p>Tap a status for each student. Changes save instantly.</p>
        </div>
        <div className="at-tools">
          {admin && teachers.length > 0 && (
            <select
              className="at-sel"
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value)}
              aria-label="Filter by teacher"
            >
              <option value="">All teachers</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <div className="at-seg" role="tablist">
            <button
              role="tab"
              aria-selected={tab === "day"}
              className={tab === "day" ? "on" : ""}
              onClick={() => setTab("day")}
            >
              Day
            </button>
            <button
              role="tab"
              aria-selected={tab === "history"}
              className={tab === "history" ? "on" : ""}
              onClick={() => setTab("history")}
            >
              History
            </button>
          </div>
        </div>
      </div>
      <Err msg={err} />

      {tab === "day" && (
        <>
          <section className="at-days" aria-label="Choose a day">
            <button className="nav" onClick={() => setDate(addDays(wk, -7))} aria-label="Previous week">
              ‹
            </button>
            <div className="strip" role="tablist">
              {Array.from({ length: 7 }, (_, i) => {
                const ds = addDays(wk, i),
                  w = week.find((x) => x.date === ds),
                  d = parse(ds),
                  on = ds === date,
                  isT = ds === today,
                  pct = w && w.total ? w.marked / w.total : 0;
                return (
                  <button
                    key={ds}
                    role="tab"
                    aria-selected={on}
                    className={`d ${on ? "on" : ""} ${isT ? "today" : ""} ${ds > today ? "fut" : ""}`}
                    onClick={() => setDate(ds)}
                    aria-label={`${long(ds)}${w && w.marked ? `, ${w.marked} of ${w.total} marked` : ""}`}
                  >
                    <small>{d.toLocaleDateString([], { weekday: "short" })}</small>
                    <b>{d.getDate()}</b>
                    <span className="ring" aria-hidden>
                      {w && w.marked > 0 ? (
                        <>
                          <i className="p" style={{ flex: w.present }} />
                          <i className="a" style={{ flex: w.absent }} />
                          <i className="e" style={{ flex: w.excused }} />
                          {pct < 1 && <i className="u" style={{ flex: w.total - w.marked }} />}
                        </>
                      ) : (
                        <i className="u" style={{ flex: 1 }} />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <button className="nav" onClick={() => setDate(addDays(wk, 7))} aria-label="Next week">
              ›
            </button>
            <div className="act">
              <button className="today-btn" onClick={() => setDate(today)} disabled={date === today}>
                Today
              </button>
              <CalendarPicker value={date} onChange={setDate} label="Pick a date" />
            </div>
          </section>

          <section className="at-card">
            <header className="at-dayhead">
              <div>
                <h2>
                  {long(date)}
                  {date === today && <em>Today</em>}
                </h2>
                <p>
                  {loading
                    ? "Loading…"
                    : day && day.students.length
                      ? `${day.students.length - unmarked} of ${day.students.length} marked`
                      : "No students to show"}
                  {saving > 0 ? (
                    <span className="sv"> · Saving…</span>
                  ) : savedAt ? (
                    <span className="sv ok"> · All changes saved</span>
                  ) : null}
                </p>
              </div>
              <div className="bulk">
                {unmarked > 0 && !future && (
                  <button className="primary" onClick={markAll}>
                    ✓ Mark everyone present{unmarked < (day?.students.length ?? 0) ? ` (${unmarked})` : ""}
                  </button>
                )}
                {day && unmarked < day.students.length && !future && (
                  <button className="ghost" onClick={() => setConfirmClear(true)}>
                    Clear day
                  </button>
                )}
              </div>
            </header>
            {day && day.students.length > 0 && (
              <div className="at-progress" aria-hidden>
                <i style={{ width: `${markedPct}%` }} />
              </div>
            )}

            {day && day.students.length > 0 && (
              <div className="at-filters">
                <div className="chips" role="group" aria-label="Filter by status">
                  <button className={!filter ? "on" : ""} onClick={() => setFilter("")}>
                    All <i>{day.students.length}</i>
                  </button>
                  {STATUSES.map((s) => (
                    <button
                      key={s.k}
                      className={`${s.k.toLowerCase()} ${filter === s.k ? "on" : ""}`}
                      onClick={() => setFilter(filter === s.k ? "" : s.k)}
                    >
                      {s.label} <i>{counts[s.k]}</i>
                    </button>
                  ))}
                  <button
                    className={`unm ${filter === "UNMARKED" ? "on" : ""}`}
                    onClick={() => setFilter(filter === "UNMARKED" ? "" : "UNMARKED")}
                  >
                    Not marked <i>{unmarked}</i>
                  </button>
                </div>
                <input
                  type="search"
                  className="at-search"
                  placeholder="Search students"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label="Search students"
                />
              </div>
            )}

            {future && <div className="at-note">This day is in the future, so attendance cannot be marked yet.</div>}
            <ul className="at-roster">
              {loading &&
                !day &&
                Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="skel">
                    <i />
                  </li>
                ))}
              {rows.map((s) => (
                <li
                  key={s.id}
                  data-sid={s.id}
                  tabIndex={0}
                  className={`at-row ${s.status ? s.status.toLowerCase() : "none"}`}
                  aria-label={`${s.name}: ${s.status ?? "not marked"}`}
                >
                  <div className="who">
                    <Avatar name={s.name} size={40} />
                    <div>
                      <b>{s.name}</b>
                      <small className={`rate ${tone(s.rate)}`}>
                        {s.rate === null ? "No history yet" : `${Math.round(s.rate)}% attendance`}
                        {s.sessions ? ` · ${s.sessions} lessons` : ""}
                      </small>
                      {payById.get(s.id) && (
                        <PayChip p={payById.get(s.id)!} onOpen={() => setPayModal({ kind: "details", id: s.id })} />
                      )}
                    </div>
                  </div>
                  <div className="seg" role="group" aria-label={`Attendance for ${s.name}`}>
                    {STATUSES.map((x) => (
                      <button
                        key={x.k}
                        className={`${x.k.toLowerCase()} ${s.status === x.k ? "on" : ""}`}
                        disabled={future}
                        aria-pressed={s.status === x.k}
                        onClick={() => mark(s, x.k)}
                        title={`${x.label} (${x.key})`}
                      >
                        <span aria-hidden>{x.icon}</span>
                        <em>{x.label}</em>
                      </button>
                    ))}
                    <button
                      className={`note ${s.note ? "has" : ""}`}
                      disabled={!s.status || future}
                      onClick={() => setOpenNote(openNote === s.id ? null : s.id)}
                      aria-label={s.note ? "Edit note" : "Add a note"}
                      title={s.status ? "Add a note" : "Mark a status first"}
                    >
                      ✎
                    </button>
                  </div>
                  {(openNote === s.id || (s.note && openNote !== s.id)) &&
                    s.status &&
                    (openNote === s.id ? (
                      <input
                        className="note-in"
                        autoFocus
                        defaultValue={s.note}
                        maxLength={300}
                        placeholder="Add a note, e.g. arrived 10 minutes late"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            (e.target as HTMLInputElement).blur();
                          }
                          if (e.key === "Escape") setOpenNote(null);
                        }}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          setOpenNote(null);
                          if (v !== s.note) {
                            setRow(s.id, { note: v });
                            put(s.id, s.status, v);
                          }
                        }}
                      />
                    ) : (
                      <p className="note-txt" onClick={() => setOpenNote(s.id)}>
                        “{s.note}”
                      </p>
                    ))}
                </li>
              ))}
              {day && day.students.length === 0 && (
                <li className="at-empty">
                  <b>No students yet</b>
                  <span>
                    Students attached to you appear here. An admin connects students with teachers from People.
                  </span>
                </li>
              )}
              {day && day.students.length > 0 && !rows.length && (
                <li className="at-empty">
                  <b>No one matches</b>
                  <span>Change the filter or search.</span>
                </li>
              )}
            </ul>
            {day && day.students.length > 0 && (
              <footer className="at-keys">
                Tip: focus a student and press <kbd>P</kbd> <kbd>A</kbd> <kbd>E</kbd>, move with <kbd>↑</kbd>{" "}
                <kbd>↓</kbd>, change day with <kbd>[</kbd> <kbd>]</kbd>.
              </footer>
            )}
          </section>
        </>
      )}

      {tab === "history" && (
        <section className="at-card">
          <header className="at-dayhead">
            <div>
              <h2>Last 8 weeks</h2>
              <p>Every lesson as a dot, newest on the right. Lowest attendance first.</p>
            </div>
            {overall !== null && (
              <div className="at-overall">
                <b className={tone(overall)}>{overall}%</b>
                <small>overall</small>
              </div>
            )}
          </header>
          {!hist ? (
            <ul className="at-roster">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="skel">
                  <i />
                </li>
              ))}
            </ul>
          ) : !hist.students.length ? (
            <div className="at-empty">
              <b>No students yet</b>
            </div>
          ) : (
            <>
              <div className="at-legend">
                <span>
                  <i className="present" />
                  Present
                </span>
                <span>
                  <i className="absent" />
                  Absent
                </span>
                <span>
                  <i className="excused" />
                  Excused
                </span>
              </div>
              <ul className="at-hist">
                {hist.students.map((s) => {
                  const entries = Object.entries(s.days).slice(-20);
                  return (
                    <li key={s.id}>
                      <div className="who">
                        <Avatar name={s.name} size={36} />
                        <div>
                          <b>{s.name}</b>
                          <small>
                            {s.streak > 1
                              ? `🔥 ${s.streak} lessons in a row`
                              : `${s.present + s.absent + s.excused} lessons`}
                          </small>
                        </div>
                      </div>
                      <div
                        className="dots"
                        role="img"
                        aria-label={`${s.name}: ${s.present} present, ${s.absent} absent, ${s.excused} excused`}
                      >
                        {entries.length ? (
                          entries.map(([d, st]) => (
                            <button
                              key={d}
                              className={st.toLowerCase()}
                              title={`${long(d)}: ${st.charAt(0) + st.slice(1).toLowerCase()}`}
                              onClick={() => {
                                setDate(d);
                                setTab("day");
                              }}
                              aria-label={`${long(d)} ${st}`}
                            />
                          ))
                        ) : (
                          <span className="none">No lessons marked</span>
                        )}
                      </div>
                      <div className="r">
                        <b className={tone(s.rate)}>{s.rate === null ? "—" : `${Math.round(s.rate)}%`}</b>
                        <button className="msg" onClick={() => go("inbox", { id: s.id })}>
                          Message
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      {payFor && payModal?.kind === "details" && (
        <PayModal
          token={token}
          p={payFor}
          onClose={() => setPayModal(null)}
          onChanged={reloadPays}
          onRequest={() => setPayModal({ kind: "request", id: payFor.id })}
          onPaid={() => setPayModal({ kind: "paid", id: payFor.id })}
          onContact={() => setPayModal({ kind: "contact", id: payFor.id })}
        />
      )}
      {payFor && payModal?.kind === "request" && (
        <RequestModal
          token={token}
          p={payFor}
          teacher={user.name}
          cards={cards}
          meId={meId}
          onClose={() => setPayModal(null)}
          onContact={() => setPayModal({ kind: "contact", id: payFor.id })}
          onSent={() => {
            setPayModal(null);
            reloadPays();
            toastPay(`WhatsApp opened for ${payFor.name.split(" ")[0]}'s payment request`);
          }}
        />
      )}
      {payFor && payModal?.kind === "paid" && (
        <PaidModal
          token={token}
          p={payFor}
          onClose={() => setPayModal(null)}
          onDone={(pid, name) => {
            setPayModal(null);
            reloadPays();
            toastPay(`Payment recorded for ${name.split(" ")[0]}`, pid);
          }}
        />
      )}
      {payFor && payModal?.kind === "contact" && (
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
          onClose={() => setPayModal({ kind: "details", id: payFor.id })}
          onSaved={() => {
            reloadPays();
            setPayModal({ kind: "details", id: payFor.id });
          }}
        />
      )}
      {payToast && (
        <div className="at-undo" role="status">
          <span>{payToast.text}</span>
          {payToast.undoId && (
            <button
              onClick={async () => {
                try {
                  await api(token, `/pay/payments/${payToast.undoId}`, "DELETE");
                  reloadPays();
                  setPayToast(null);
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
      {undo && (
        <div className="at-undo" role="status">
          <span>{undo.prev === null ? `Marked ${undo.name.split(" ")[0]}` : `Changed ${undo.name.split(" ")[0]}`}</span>
          <button onClick={undoLast}>Undo</button>
        </div>
      )}
      {confirmClear && (
        <Modal title="Clear this day?" onClose={() => setConfirmClear(false)}>
          <p className="ac-muted" style={{ fontSize: 15, lineHeight: 1.5, marginTop: 0 }}>
            This removes every attendance mark and note for {long(date)}. You can mark it again afterwards.
          </p>
          <div className="ac-actions">
            <button className="secondary" onClick={() => setConfirmClear(false)}>
              Keep marks
            </button>
            <button className="primary" style={{ background: "var(--danger)" }} onClick={clearDay}>
              Clear day
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
