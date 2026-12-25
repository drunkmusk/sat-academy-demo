"use client";
import CalendarPicker from "../shared/CalendarPicker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./attendance.css";
import { api, Avatar, Modal } from "../account/lib";
import Layer from "../people/Layer";
import { arrowNav } from "../shared/useDialog";
import { Icon, type IconName } from "../staff/icons";
import { PayChip, PayDialogs, usePayments, type PayOpen } from "./Payments";
import { today as yerevanToday } from "../shared/today";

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
type Group = { id: number; name: string; members: { id: number }[] };

const STATUSES: { k: St; label: string; key: string; icon: IconName }[] = [
  { k: "PRESENT", label: "Present", key: "P", icon: "check" },
  { k: "ABSENT", label: "Absent", key: "A", icon: "close" },
  { k: "EXCUSED", label: "Excused", key: "E", icon: "minus" },
];
const STATUS = Object.fromEntries(STATUSES.map((s) => [s.k, s])) as Record<St, (typeof STATUSES)[number]>;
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
const short = (s: string) => parse(s).toLocaleDateString([], { day: "numeric", month: "short" });
const tone = (r: number | null) => (r === null ? "none" : r >= 85 ? "good" : r >= 70 ? "mid" : "low");
const plain = (e: unknown) =>
  e instanceof TypeError ? "Could not reach the server. Check your connection and try again." : (e as Error).message;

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
  const today = yerevanToday();
  const [date, setDate] = useState(today),
    [tab, setTab] = useState<"day" | "history">("day"),
    [teacherId, setTeacherId] = useState(""),
    [teachers, setTeachers] = useState<{ id: number; name: string }[]>([]),
    [groups, setGroups] = useState<Group[]>([]),
    [groupId, setGroupId] = useState("");
  const [day, setDay] = useState<Day | null>(null),
    [week, setWeek] = useState<WeekDay[]>([]),
    [hist, setHist] = useState<{ students: Hist[]; weeks: number; scope: string } | null>(null),
    [open, setOpen] = useState<number | null>(null);
  const [filter, setFilter] = useState<St | "UNMARKED" | "">(""),
    [q, setQ] = useState(""),
    [loadErr, setLoadErr] = useState(""),
    [err, setErr] = useState(""),
    [saving, setSaving] = useState(0),
    [savedAt, setSavedAt] = useState(0),
    [openNote, setOpenNote] = useState<number | null>(null);
  // the day travels with the undo, so it can never be applied to whichever day is on screen later
  const [undo, setUndo] = useState<{
      id: number;
      name: string;
      date: string;
      prev: St | null;
      prevNote: string;
    } | null>(null),
    [confirmClear, setConfirmClear] = useState(false),
    [retry, setRetry] = useState(0);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    weekTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    daySeq = useRef(0),
    reload = useRef<() => void>(() => {});
  const tq = teacherId ? `&teacherId=${teacherId}` : "";
  const { pays, cards, meId, reload: reloadPays } = usePayments(token, tq);
  const [payModal, setPayModal] = useState<PayOpen>(null),
    [payToast, setPayToast] = useState<{ text: string; undoId?: number } | null>(null);
  const payToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const payById = useMemo(() => new Map(pays.map((x) => [x.id, x])), [pays]);
  useEffect(() => {
    if (openReq?.tab === "payments") go("finance");
    if (openReq?.id && pays.length) setPayModal({ kind: "details", id: openReq.id });
  }, [openReq, pays.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const toastPay = (text: string, undoId?: number) => {
    setPayToast({ text, undoId });
    if (payToastTimer.current) clearTimeout(payToastTimer.current);
    payToastTimer.current = setTimeout(() => setPayToast(null), 7000);
  };
  const future = date > today;

  useEffect(() => {
    if (admin)
      api<{ id: number; name: string }[]>(token, "/att/teachers")
        .then(setTeachers)
        .catch(() => {});
    api<Group[]>(token, "/grp")
      .then(setGroups)
      .catch(() => {});
  }, [token, admin]);
  const loadDay = useCallback(async () => {
    const seq = ++daySeq.current;
    try {
      const d = await api<Day>(token, `/att/day?date=${date}${tq}`);
      if (seq !== daySeq.current) return;
      setDay(d);
      setLoadErr("");
    } catch (e) {
      if (seq === daySeq.current) setLoadErr(plain(e));
    }
  }, [token, date, tq]);
  const loadWeek = useCallback(async () => {
    try {
      setWeek(await api<WeekDay[]>(token, `/att/week?start=${monday(date)}${tq}`));
    } catch {
      /* strip is optional */
    }
  }, [token, date, tq]);
  useEffect(() => {
    reload.current = loadDay;
  });
  useEffect(() => {
    setOpenNote(null);
    setErr("");
    setLoadErr("");
    loadDay();
  }, [loadDay, retry]);
  useEffect(() => {
    loadWeek();
  }, [monday(date), teacherId, token, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tab !== "history") return;
    let live = true;
    setLoadErr("");
    api<{ students: Hist[]; weeks: number }>(token, `/att/history?weeks=8${tq}`)
      .then((r) => live && setHist({ ...r, scope: tq }))
      .catch((e) => live && setLoadErr(plain(e)));
    return () => {
      live = false;
    };
  }, [tab, token, tq, savedAt, retry]);
  const refreshWeekSoon = () => {
    if (weekTimer.current) clearTimeout(weekTimer.current);
    weekTimer.current = setTimeout(() => {
      loadWeek();
      reloadPays();
    }, 500);
  };

  // only ever show, and mark, the records that belong to the day in the heading
  const current = day && day.date === date ? day : null;
  const all = useMemo(() => current?.students ?? [], [current]);
  const group = groups.find((g) => String(g.id) === groupId);
  const inGroup = useMemo(() => (group ? new Set(group.members.map((m) => m.id)) : null), [group]);
  const scoped = useMemo(() => all.filter((s) => !inGroup || inGroup.has(s.id)), [all, inGroup]);
  const matches = (name: string) => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase());
  const counts: Record<string, number> = { PRESENT: 0, ABSENT: 0, EXCUSED: 0, UNMARKED: 0 };
  scoped.forEach((s) => {
    counts[s.status ?? "UNMARKED"]++;
  });
  const rows = scoped.filter(
    (s) => (!filter || (filter === "UNMARKED" ? !s.status : s.status === filter)) && matches(s.name),
  );
  const unmarked = all.filter((s) => !s.status).length;
  const marked = all.length - unmarked;
  const narrowed = !!(filter || q.trim() || group);
  const clearFilters = () => {
    setFilter("");
    setQ("");
    setGroupId("");
  };

  async function put(id: number, status: St | null, note: string, on: string) {
    setSaving((n) => n + 1);
    try {
      await api(token, "/att/mark", "PUT", { studentId: id, date: on, status, note });
      setSavedAt(Date.now());
      refreshWeekSoon();
    } catch (e) {
      setErr(plain(e));
      reload.current();
    }
    setSaving((n) => n - 1);
  }
  function setRow(id: number, patch: Partial<Row>, on: string) {
    setDay((d) =>
      d && d.date === on ? { ...d, students: d.students.map((s) => (s.id === id ? { ...s, ...patch } : s)) } : d,
    );
  }
  function mark(s: Row, st: St) {
    if (future || !current) return;
    const next = s.status === st ? null : st;
    const prev = s.status,
      prevNote = s.note;
    setRow(s.id, { status: next, note: next ? s.note : "" }, date);
    setErr("");
    put(s.id, next, next ? s.note : "", date);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ id: s.id, name: s.name, date, prev, prevNote });
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
  }
  function undoLast() {
    if (!undo) return;
    setRow(undo.id, { status: undo.prev, note: undo.prevNote }, undo.date);
    put(undo.id, undo.prev, undo.prev ? undo.prevNote : "", undo.date);
    setUndo(null);
  }
  async function bulk(path: "/att/mark-all" | "/att/clear-day") {
    setSaving((n) => n + 1);
    try {
      await api(token, path, "POST", {
        date,
        ...(path === "/att/mark-all" ? { status: "PRESENT" } : {}),
        teacherId: teacherId ? Number(teacherId) : null,
      });
      setUndo(null);
      await loadDay();
      setSavedAt(Date.now());
      refreshWeekSoon();
    } catch (e) {
      setErr(plain(e));
    }
    setSaving((n) => n - 1);
  }

  // keyboard: P / A / E on the focused student, arrows to move between students, [ and ] to change day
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
        s = current?.students.find((x) => x.id === sid);
      if (!s) return;
      const list = [...document.querySelectorAll<HTMLElement>("[data-sid]")];
      const i = list.indexOf(row);
      const st = STATUSES.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (st) {
        e.preventDefault();
        mark(s, st.k);
        // when the mark takes the row out of the filtered list, carry focus on to its neighbour
        const next = s.status === st.k ? null : st.k;
        if (filter && (filter === "UNMARKED" ? next !== null : next !== filter)) (list[i + 1] ?? list[i - 1])?.focus();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        list[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }); // runs each render so it always sees the latest rows

  const wk = monday(date);
  const history = hist && hist.scope === tq ? hist : null;
  const historyRows = (history?.students ?? []).filter((s) => (!inGroup || inGroup.has(s.id)) && matches(s.name));
  const overall = (() => {
    const p = history?.students.reduce((a, s) => a + s.present, 0) ?? 0,
      t = history?.students.reduce((a, s) => a + s.present + s.absent, 0) ?? 0;
    return t ? Math.round((p / t) * 100) : null;
  })();
  const teacher = teachers.find((t) => String(t.id) === teacherId);
  const everyone = teacher ? `all of ${teacher.name}'s students` : "all students";

  const finders = (
    <>
      <label className="at-search">
        <Icon name="search" size={18} />
        <span className="at-sr">Search students</span>
        <input type="search" placeholder="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {groups.length > 0 && (
        <select className="at-select" value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Group">
          <option value="">All groups</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
    </>
  );
  const failed = loadErr && (
    <div className="ac-err at-fail" role="alert">
      <span>{loadErr}</span>
      <button type="button" className="secondary" onClick={() => setRetry((n) => n + 1)}>
        Try again
      </button>
    </div>
  );
  const skeleton = (
    <ul className="at-roster" aria-hidden>
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="skel">
          <i />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="page at-page">
      <div className="page-title at-title">
        <div>
          <h1>Attendance</h1>
          <p>Changes save as you tap.</p>
        </div>
        <div className="at-tools">
          {admin && teachers.length > 0 && (
            <select
              className="at-select"
              value={teacherId}
              onChange={(e) => {
                setTeacherId(e.target.value);
                setUndo(null);
              }}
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
          <div
            className="at-tabs"
            role="tablist"
            aria-label="Attendance view"
            onKeyDown={(e) => arrowNav(e, "[role=tab]")?.click()}
            tabIndex={-1}
          >
            {(["day", "history"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
              >
                {t === "day" ? "Day" : "History"}
              </button>
            ))}
          </div>
        </div>
      </div>
      {err && (
        <div className="ac-err" role="alert">
          {err}
        </div>
      )}
      {failed}

      {tab === "day" && (
        <>
          <section className="at-days" aria-label="Choose a day">
            <div className="at-week">
              <button type="button" className="nav" onClick={() => setDate(addDays(wk, -7))} aria-label="Previous week">
                <Icon name="left" />
              </button>
              <div className="strip" role="group" aria-label="Days of this week">
                {Array.from({ length: 7 }, (_, i) => {
                  const ds = addDays(wk, i),
                    w = week.find((x) => x.date === ds),
                    d = parse(ds),
                    done = !!w && w.total > 0 && w.marked >= w.total;
                  return (
                    <button
                      key={ds}
                      type="button"
                      aria-pressed={ds === date}
                      className={`d ${ds === today ? "today" : ""} ${ds > today ? "fut" : ""}`}
                      onClick={() => setDate(ds)}
                      aria-label={`${long(ds)}${ds === today ? ", today" : ""}${w && w.marked ? `, ${w.marked} of ${w.total} marked` : ""}`}
                    >
                      <small>{d.toLocaleDateString([], { weekday: "short" })}</small>
                      <b>{d.getDate()}</b>
                      <span className={`n ${done ? "done" : ""}`} aria-hidden>
                        {done ? <Icon name="check" size={14} /> : w && w.marked ? `${w.marked}/${w.total}` : "–"}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="nav" onClick={() => setDate(addDays(wk, 7))} aria-label="Next week">
                <Icon name="right" />
              </button>
            </div>
            <div className="act">
              <button type="button" className="at-btn" onClick={() => setDate(today)} disabled={date === today}>
                Today
              </button>
              <div className="cal">
                <CalendarPicker value={date} onChange={setDate} label="Pick a date">
                  <Icon name="calendar" />
                </CalendarPicker>
              </div>
            </div>
          </section>

          <section className="at-card">
            <header className="at-dayhead">
              <div>
                <h2>
                  {long(date)}
                  {date === today && <em>Today</em>}
                </h2>
                <p role="status">
                  {!current
                    ? loadErr
                      ? "Not loaded"
                      : "Loading…"
                    : all.length
                      ? `${marked} of ${all.length} marked`
                      : "No students to show"}
                  {saving > 0 ? (
                    <span className="sv"> · Saving…</span>
                  ) : savedAt ? (
                    <span className="sv ok"> · All changes saved</span>
                  ) : null}
                </p>
              </div>
              {current && !future && (
                <div className="bulk">
                  {unmarked > 0 && (
                    <button type="button" className="primary at-btn" onClick={() => bulk("/att/mark-all")}>
                      <Icon name="check" size={18} />
                      {marked ? `Mark ${unmarked} unmarked present` : `Mark all ${unmarked} present`}
                    </button>
                  )}
                  {marked > 0 && (
                    <button type="button" className="at-btn" onClick={() => setConfirmClear(true)}>
                      Clear day
                    </button>
                  )}
                </div>
              )}
            </header>

            {all.length > 0 && (
              <>
                <div className="at-chips" role="group" aria-label="Filter by status">
                  <button type="button" aria-pressed={!filter} onClick={() => setFilter("")}>
                    All <i>{scoped.length}</i>
                  </button>
                  {STATUSES.map((s) => (
                    <button
                      key={s.k}
                      type="button"
                      className={s.k.toLowerCase()}
                      aria-pressed={filter === s.k}
                      onClick={() => setFilter(filter === s.k ? "" : s.k)}
                    >
                      <Icon name={s.icon} size={16} />
                      {s.label} <i>{counts[s.k]}</i>
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-pressed={filter === "UNMARKED"}
                    onClick={() => setFilter(filter === "UNMARKED" ? "" : "UNMARKED")}
                  >
                    Not marked <i>{counts.UNMARKED}</i>
                  </button>
                </div>
                <div className="at-finders">{finders}</div>
                {narrowed && !future && (
                  <p className="at-scope">The buttons above act on {everyone}, including those hidden by filters.</p>
                )}
              </>
            )}

            {future && <p className="at-note">This day is in the future, so attendance cannot be marked yet.</p>}
            {!current && !loadErr && skeleton}
            <ul className="at-roster">
              {rows.map((s) => {
                const pay = payById.get(s.id);
                return (
                  <li
                    key={s.id}
                    data-sid={s.id}
                    tabIndex={0}
                    className={`at-row ${s.status ? s.status.toLowerCase() : "none"}`}
                    aria-label={`${s.name}: ${s.status ? STATUS[s.status].label : "not marked"}`}
                  >
                    <div className="who">
                      <Avatar name={s.name} size={40} />
                      <div>
                        <b>{s.name}</b>
                        <small className={`rate ${tone(s.rate)}`}>
                          {s.rate === null ? "No history yet" : `${Math.round(s.rate)}% attendance`}
                          {s.sessions ? ` · ${s.sessions} lesson${s.sessions === 1 ? "" : "s"} in 60 days` : ""}
                        </small>
                        {pay && <PayChip p={pay} onOpen={() => setPayModal({ kind: "details", id: s.id })} />}
                      </div>
                    </div>
                    <div className="seg" role="group" aria-label={`Attendance for ${s.name}`}>
                      {STATUSES.map((x) => (
                        <button
                          key={x.k}
                          type="button"
                          className={x.k.toLowerCase()}
                          disabled={future}
                          aria-pressed={s.status === x.k}
                          onClick={() => mark(s, x.k)}
                          title={`${x.label} (${x.key})`}
                        >
                          <Icon name={x.icon} size={18} />
                          <span>{x.label}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`note ${s.note ? "has" : ""}`}
                        disabled={!s.status || future}
                        onClick={() => setOpenNote(openNote === s.id ? null : s.id)}
                        aria-label={s.note ? `Edit note for ${s.name}` : `Add a note for ${s.name}`}
                        aria-expanded={openNote === s.id}
                        title={s.status ? "Note" : "Mark a status first"}
                      >
                        <Icon name="edit" size={18} />
                      </button>
                    </div>
                    {s.status &&
                      (openNote === s.id ? (
                        <input
                          className="note-in"
                          autoFocus
                          aria-label={`Note for ${s.name}`}
                          defaultValue={s.note}
                          maxLength={300}
                          placeholder="Add a note, e.g. arrived 10 minutes late"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                            if (e.key === "Escape") setOpenNote(null);
                          }}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            setOpenNote(null);
                            if (v !== s.note) {
                              setRow(s.id, { note: v }, date);
                              put(s.id, s.status, v, date);
                            }
                          }}
                        />
                      ) : (
                        s.note && (
                          <button
                            type="button"
                            className="note-txt"
                            disabled={future}
                            onClick={() => setOpenNote(s.id)}
                          >
                            “{s.note}”
                          </button>
                        )
                      ))}
                  </li>
                );
              })}
              {current && !all.length && (
                <li className="at-empty">
                  <b>No students yet</b>
                  <span>
                    Students attached to you appear here. An admin connects students with teachers from People.
                  </span>
                </li>
              )}
              {all.length > 0 && !rows.length && (
                <li className="at-empty">
                  <b>No one matches</b>
                  <span>Change the status, group or search.</span>
                  <button type="button" className="at-btn" onClick={clearFilters}>
                    Clear filters
                  </button>
                </li>
              )}
            </ul>
            {all.length > 0 && (
              <footer className="at-keys">
                Keyboard: focus a student, then <kbd>P</kbd> present, <kbd>A</kbd> absent, <kbd>E</kbd> excused.{" "}
                <kbd>↑</kbd> <kbd>↓</kbd> move, <kbd>[</kbd> <kbd>]</kbd> change day.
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
              <p>Lowest attendance first. Open a student to see each lesson.</p>
            </div>
            {overall !== null && (
              <div className="at-overall">
                <b className={tone(overall)}>{overall}%</b>
                <small>{everyone}</small>
              </div>
            )}
          </header>
          {!!history?.students.length && <div className="at-finders">{finders}</div>}
          {!history ? (
            !loadErr && skeleton
          ) : !history.students.length ? (
            <div className="at-empty">
              <b>No students yet</b>
              <span>Students attached to you appear here.</span>
            </div>
          ) : !historyRows.length ? (
            <div className="at-empty">
              <b>No one matches</b>
              <span>Change the group or search.</span>
              <button type="button" className="at-btn" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <ul className="at-hist">
              {historyRows.map((s) => {
                const entries = Object.entries(s.days);
                const shown = open === s.id;
                return (
                  <li key={s.id}>
                    <div className="who">
                      <Avatar name={s.name} size={36} />
                      <div>
                        <b>{s.name}</b>
                        <small>
                          {s.streak > 1
                            ? `Present ${s.streak} lessons in a row`
                            : `${entries.length} lesson${entries.length === 1 ? "" : "s"}`}
                        </small>
                      </div>
                    </div>
                    <dl className="tally">
                      {STATUSES.map((x) => (
                        <div key={x.k} className={x.k.toLowerCase()}>
                          <dt>
                            <Icon name={x.icon} size={15} />
                            <span>{x.label}</span>
                          </dt>
                          <dd>{x.k === "PRESENT" ? s.present : x.k === "ABSENT" ? s.absent : s.excused}</dd>
                        </div>
                      ))}
                    </dl>
                    <b className={`pct ${tone(s.rate)}`}>{s.rate === null ? "—" : `${Math.round(s.rate)}%`}</b>
                    <div className="r">
                      <button
                        type="button"
                        className="at-btn"
                        aria-expanded={shown}
                        disabled={!entries.length}
                        onClick={() => setOpen(shown ? null : s.id)}
                      >
                        {shown ? "Hide lessons" : "Lessons"}
                        <Icon name="down" size={16} />
                      </button>
                      <button
                        type="button"
                        className="at-btn"
                        aria-label={`Message ${s.name}`}
                        onClick={() => go("inbox", { id: s.id })}
                      >
                        <Icon name="inbox" size={18} />
                        <span>Message</span>
                      </button>
                    </div>
                    {shown && (
                      <ol className="lessons" aria-label={`${s.name}, lessons, oldest first`}>
                        {entries.map(([d, st]) => (
                          <li key={d}>
                            <button
                              type="button"
                              className={st.toLowerCase()}
                              aria-label={`${long(d)}: ${STATUS[st].label}. Open this day`}
                              onClick={() => {
                                setDate(d);
                                setTab("day");
                              }}
                            >
                              <b>{short(d)}</b>
                              <span>
                                <Icon name={STATUS[st].icon} size={14} />
                                {STATUS[st].label}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <PayDialogs
        token={token}
        open={payModal}
        setOpen={setPayModal}
        pays={pays}
        teacher={user.name}
        cards={cards}
        meId={meId}
        onChanged={reloadPays}
        onSent={(name) => toastPay(`WhatsApp opened for ${name}'s payment request`)}
        onRecorded={(pid, name) => toastPay(`Payment recorded for ${name}`, pid)}
      />
      {payToast && (
        <div className="at-undo" role="status">
          <span>{payToast.text}</span>
          {payToast.undoId && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await api(token, `/pay/payments/${payToast.undoId}`, "DELETE");
                  reloadPays();
                  setPayToast(null);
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
      {undo && !payToast && (
        <div className="at-undo" role="status">
          <span>
            {undo.prev === null ? "Marked" : "Changed"} {undo.name.split(" ")[0]} · {short(undo.date)}
          </span>
          <button type="button" onClick={undoLast}>
            Undo
          </button>
        </div>
      )}
      {confirmClear && (
        <Layer>
          <Modal title="Clear this day?" onClose={() => setConfirmClear(false)}>
            <p className="ac-muted" style={{ fontSize: 15, lineHeight: 1.5, marginTop: 0 }}>
              This removes every attendance mark and note for <b>{long(date)}</b>, for {everyone} ({marked} marked now).
              You can mark the day again afterwards.
            </p>
            <div className="ac-actions">
              <button type="button" className="secondary" onClick={() => setConfirmClear(false)}>
                Keep marks
              </button>
              <button
                type="button"
                className="primary at-danger"
                onClick={() => {
                  setConfirmClear(false);
                  bulk("/att/clear-day");
                }}
              >
                Clear day
              </button>
            </div>
          </Modal>
        </Layer>
      )}
    </div>
  );
}
