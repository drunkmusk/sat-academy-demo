"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "./overview.css";
import { api, Avatar, Err } from "../account/lib";
import type { Pay } from "../attendance/Payments";

type Pair<T = number | null> = { cur: T; prev: T };
type Ov = {
  days: number;
  generatedAt: number;
  kpi: {
    students: number;
    newStudents: number;
    invited?: number;
    questions: Pair<number>;
    practicing: Pair<number>;
    accuracy: Pair;
    tests: Pair<number>;
    practicedWeek: number;
    attendance: Pair;
  };
  attendance: {
    PRESENT: number;
    LATE: number;
    ABSENT: number;
    EXCUSED: number;
    rate: number | null;
    weeks: { start: string; rate: number | null; PRESENT: number; LATE: number; ABSENT: number; EXCUSED: number }[];
  };
  activity: { bucket: "day" | "week"; series: { date: string; questions: number; students: number }[] };
  skills: { skill: string; attempts: number; students: number; accuracy: number }[];
  difficulty: { level: string; attempts: number; accuracy: number }[];
  scores: {
    withScore: number;
    total: number;
    average: number | null;
    avgImprovement: number | null;
    improvers: { id: number; name: string; from: number; to: number; delta: number }[];
    buckets: { from: number; to: number; count: number }[];
  };
  attention: {
    id: number;
    name: string;
    lastPractice: number;
    reasons: { kind: string; text: string }[];
    severity: number;
  }[];
  attentionTotal: number;
  topActive: { id: number; name: string; questions: number }[];
  recent: { type: string; id: number; name: string; detail: string; at: number }[];
  teachers?: { id: number; name: string }[];
};
type Size = "S" | "M" | "L";
type Layout = { sizes: Record<string, Size>; collapsed: string[] };
const DEFAULT: Record<string, Size> = {
  activity: "M",
  attention: "M",
  scores: "M",
  skills: "M",
  attendance: "M",
  payments: "M",
  difficulty: "S",
  active: "S",
  recent: "M",
};
const NEXT: Record<Size, Size> = { S: "M", M: "L", L: "S" };
const SIZE_LABEL: Record<Size, string> = { S: "Small", M: "Medium", L: "Wide" };

const fmtN = (n: number) => n.toLocaleString();
const ago = (ms: number) => {
  if (!ms) return "never";
  const d = Math.floor((Date.now() - ms) / 1000);
  if (d < 90) return "just now";
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  const dd = Math.floor(d / 86400);
  return dd === 1 ? "yesterday" : `${dd} days ago`;
};
const short = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
const tone = (acc: number) => (acc >= 75 ? "good" : acc >= 60 ? "mid" : "low");

function useCountUp(value: number | null, ms = 650) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (value === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setV(value);
      return;
    }
    let raf = 0;
    const from = 0,
      t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms),
        e = 1 - Math.pow(1 - k, 3);
      setV(from + (value - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}
function Num({ value, suffix = "", decimals = 0 }: { value: number | null; suffix?: string; decimals?: number }) {
  const v = useCountUp(value);
  return <>{value === null ? "—" : `${decimals ? v.toFixed(decimals) : fmtN(Math.round(v))}${suffix}`}</>;
}

/** Change versus the previous period: percent for counts, points for rates. */
function Delta({
  cur,
  prev,
  unit = "%",
  pts = false,
}: {
  cur: number | null;
  prev: number | null;
  unit?: string;
  pts?: boolean;
}) {
  if (cur === null || prev === null || (prev === 0 && cur === 0))
    return <span className="ov-delta flat">no change data</span>;
  const diff = pts ? cur - prev : prev === 0 ? 100 : ((cur - prev) / prev) * 100;
  const r = Math.round(diff * (pts ? 10 : 1)) / (pts ? 10 : 1);
  if (r === 0) return <span className="ov-delta flat">– same as before</span>;
  return (
    <span className={`ov-delta ${r > 0 ? "up" : "down"}`}>
      {r > 0 ? "▲" : "▼"} {Math.abs(r)}
      {pts ? " pts" : unit} <i>vs previous</i>
    </span>
  );
}
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values),
    W = 100,
    H = 28;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * W},${H - 3 - (v / max) * (H - 6)}`).join(" ");
  return (
    <svg className="ov-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <polyline points={`0,${H} ${pts} ${W},${H}`} className="fill" />
      <polyline points={pts} className="line" />
    </svg>
  );
}
function Bars({
  items,
  height = 150,
  tooltip,
  onlyEvery = 1,
}: {
  items: { label: string; value: number; tip: string; tone?: string }[];
  height?: number;
  tooltip?: boolean;
  onlyEvery?: number;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="ov-bars" style={{ height }} role="img" aria-label="Bar chart" onMouseLeave={() => setHover(null)}>
      {items.map((it, i) => (
        <div
          key={i}
          className={`bar ${hover === i ? "hot" : ""}`}
          onMouseEnter={() => setHover(i)}
          onClick={() => setHover((h) => (h === i ? null : i))}
          onFocus={() => setHover(i)}
          tabIndex={0}
          aria-label={it.tip}
        >
          <div
            className={`fill ${it.tone ?? ""}`}
            style={{
              height: `${Math.max(it.value ? 4 : 0, (it.value / max) * 100)}%`,
              animationDelay: `${Math.min(i * 18, 400)}ms`,
            }}
          />
          {i % onlyEvery === 0 && <span className="lab">{it.label}</span>}
          {(tooltip ?? true) && hover === i && <div className="tip">{it.tip}</div>}
        </div>
      ))}
    </div>
  );
}

function Widget({
  id,
  title,
  hint,
  size,
  collapsed,
  onSize,
  onCollapse,
  children,
  to,
}: {
  id: string;
  title: string;
  hint?: ReactNode;
  size: Size;
  collapsed: boolean;
  onSize: () => void;
  onCollapse: () => void;
  children: ReactNode;
  to?: { label: string; run: () => void };
}) {
  return (
    <section className={`ov-w s-${size} ${collapsed ? "closed" : ""}`} data-w={id}>
      <header>
        <div className="t">
          <h2>{title}</h2>
          {hint && !collapsed && <p>{hint}</p>}
        </div>
        <div className="ctl">
          {to && (
            <button className="ov-open" onClick={to.run} aria-label={`${to.label}: ${title}`}>
              {to.label} <span aria-hidden>›</span>
            </button>
          )}
          <button
            onClick={onSize}
            title={`Size: ${SIZE_LABEL[size]} (click to change)`}
            aria-label={`Change size of ${title}, now ${SIZE_LABEL[size]}`}
          >
            <svg viewBox="0 0 16 16" aria-hidden>
              <rect x="1.5" y="1.5" width="5" height="5" rx="1" className={size !== "S" ? "dim" : ""} />
              <rect x="9.5" y="1.5" width="5" height="5" rx="1" className={size === "L" ? "" : "dim"} />
              <rect x="1.5" y="9.5" width="13" height="5" rx="1" className={size === "L" ? "" : "dim"} />
            </svg>
          </button>
          <button
            onClick={onCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
            title={collapsed ? "Expand" : "Collapse"}
          >
            <svg viewBox="0 0 16 16" aria-hidden className={collapsed ? "rot" : ""}>
              <path
                d="M3.5 6l4.5 4.5L12.5 6"
                fill="none"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </header>
      {!collapsed && (
        <div
          className={`body ${to ? "go" : ""}`}
          onClick={
            to
              ? (e) => {
                  if (!(e.target as HTMLElement).closest("[data-go],button,a,input,select")) to.run();
                }
              : undefined
          }
        >
          {children}
        </div>
      )}
    </section>
  );
}
const rowGo = (run: () => void, label: string) => ({
  "data-go": true,
  role: "link",
  tabIndex: 0,
  "aria-label": label,
  onClick: run,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === "Enter") run();
  },
});
const Empty = ({ icon, title, text }: { icon: string; title: string; text: string }) => (
  <div className="ov-empty">
    <span>{icon}</span>
    <b>{title}</b>
    <small>{text}</small>
  </div>
);

export default function Overview({
  token,
  user,
  go,
}: {
  token: string;
  user: { id: number; name: string; roles: string[] };
  go: (v: string, arg?: { id?: number; skills?: string[]; tab?: string }) => void;
}) {
  const [reports, setReports] = useState(0),
    [payData, setPayData] = useState<{
      summary: { due: number; soon: number; expected: number };
      students: Pay[];
    } | null>(null);
  const admin = user.roles.includes("ADMIN");
  const key = `ov-layout-v1:${user.id}`;
  const [days, setDays] = useState<7 | 30 | 90>(30),
    [teacherId, setTeacherId] = useState(""),
    [d, setD] = useState<Ov | null>(null),
    [err, setErr] = useState(""),
    [spin, setSpin] = useState(false),
    [tick, setTick] = useState(0);
  const [layout, setLayout] = useState<Layout>({ sizes: {}, collapsed: [] });
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(key) || "null");
      if (s) setLayout({ sizes: s.sizes ?? {}, collapsed: s.collapsed ?? [] });
    } catch {
      /* defaults */
    }
  }, [key]);
  const save = (l: Layout) => {
    setLayout(l);
    try {
      localStorage.setItem(key, JSON.stringify(l));
    } catch {
      /* ignore */
    }
  };
  const sizeOf = (id: string): Size => layout.sizes[id] ?? DEFAULT[id];
  const widget = (id: string) => ({
    id,
    size: sizeOf(id),
    collapsed: layout.collapsed.includes(id),
    onSize: () => save({ ...layout, sizes: { ...layout.sizes, [id]: NEXT[sizeOf(id)] } }),
    onCollapse: () =>
      save({
        ...layout,
        collapsed: layout.collapsed.includes(id) ? layout.collapsed.filter((x) => x !== id) : [...layout.collapsed, id],
      }),
  });

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setSpin(true);
      try {
        setD(await api<Ov>(token, `/an/overview?days=${days}${teacherId ? `&teacherId=${teacherId}` : ""}`));
        setErr("");
      } catch (e: any) {
        setErr(e.message);
      }
      setSpin(false);
    },
    [token, days, teacherId],
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    api<unknown[]>(token, "/qb/reports?status=OPEN")
      .then((r) => setReports(r.length))
      .catch(() => setReports(0));
  }, [token]);
  useEffect(() => {
    api<{ summary: { due: number; soon: number; expected: number }; students: Pay[] }>(
      token,
      `/pay/overview${teacherId ? `?teacherId=${teacherId}` : ""}`,
    )
      .then(setPayData)
      .catch(() => setPayData(null));
  }, [token, teacherId, d?.generatedAt]);
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) load(true);
    }, 60000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);

  const insights = useMemo(() => {
    if (!d) return [] as { icon: string; tone: string; text: ReactNode; action?: () => void; cta?: string }[];
    const out: { icon: string; tone: string; text: ReactNode; action?: () => void; cta?: string }[] = [];
    const q = d.kpi.questions;
    if (q.prev > 0 && q.cur !== q.prev) {
      const p = Math.round(((q.cur - q.prev) / q.prev) * 100);
      out.push({
        icon: p > 0 ? "📈" : "📉",
        tone: p > 0 ? "good" : "low",
        text: (
          <>
            Practice is{" "}
            <b>
              {p > 0 ? "up" : "down"} {Math.abs(p)}%
            </b>
            : {fmtN(q.cur)} questions answered in {d.days} days.
          </>
        ),
      });
    } else if (q.cur === 0)
      out.push({ icon: "💤", tone: "low", text: <>No practice recorded in the last {d.days} days.</> });
    if (d.attention[0]) {
      const a = d.attention[0];
      out.push({
        icon: "👀",
        tone: "mid",
        text: (
          <>
            <b>{a.name.split(" ")[0]}</b>: {a.reasons.map((r) => r.text.toLowerCase()).join(", ")}.
          </>
        ),
        action: () => go("inbox", { id: a.id }),
        cta: "Message",
      });
    }
    if (d.skills[0] && d.skills[0].accuracy < 75)
      out.push({
        icon: "🎯",
        tone: "mid",
        text: (
          <>
            Weakest topic: <b>{d.skills[0].skill}</b> at {Math.round(d.skills[0].accuracy)}% first-try accuracy across{" "}
            {d.skills[0].attempts} attempts.
          </>
        ),
      });
    const w = d.attendance.weeks;
    const last = w[w.length - 1]?.rate,
      before = w[w.length - 2]?.rate;
    if (last != null && before != null && before - last >= 10)
      out.push({
        icon: "🗓",
        tone: "low",
        text: (
          <>
            Attendance dipped to <b>{Math.round(last)}%</b> this week (from {Math.round(before)}%).
          </>
        ),
        action: () => go("attendance"),
        cta: "Open attendance",
      });
    if (d.scores.avgImprovement != null && d.scores.avgImprovement > 0)
      out.push({
        icon: "🏆",
        tone: "good",
        text: (
          <>
            Students with several scores improved by <b>{d.scores.avgImprovement} points</b> on average.
          </>
        ),
      });
    return out.slice(0, 4);
  }, [d, go]);

  if (err && !d)
    return (
      <div className="page ov-page">
        <Err msg={err} />
      </div>
    );
  const k = d?.kpi;
  const actSeries = d?.activity.series ?? [];
  const resetLayout = () => save({ sizes: {}, collapsed: [] });
  const customized = Object.keys(layout.sizes).length > 0 || layout.collapsed.length > 0;
  void tick;

  return (
    <div className="page ov-page">
      <div className="ov-head">
        <div>
          <h1>
            {(() => {
              const h = new Date().getHours();
              return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
            })()}
            , {user.name.split(" ")[0]}
          </h1>
          <p>Here is how your students are practicing, scoring and showing up.</p>
          <div className="ov-quick">
            {admin && (
              <button className="add" onClick={() => go("people", { tab: "create" })}>
                ＋ Add person
              </button>
            )}
            <button onClick={() => go("qbank", { tab: "progress" })}>Student progress</button>
            {reports > 0 && (
              <button className="hot" onClick={() => go("qbank", { tab: "reports" })}>
                Review {reports} reported question{reports === 1 ? "" : "s"}
              </button>
            )}
          </div>
        </div>
        <div className="ov-tools">
          {admin && d?.teachers && (
            <label className="ov-sel">
              <span className="sr">Teacher</span>
              <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} aria-label="Filter by teacher">
                <option value="">All teachers</option>
                {d.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="ov-seg" role="tablist" aria-label="Time range">
            {([7, 30, 90] as const).map((x) => (
              <button
                key={x}
                role="tab"
                aria-selected={days === x}
                className={days === x ? "on" : ""}
                onClick={() => setDays(x)}
              >
                {x} days
              </button>
            ))}
          </div>
          <button
            className={`ov-refresh ${spin ? "spin" : ""}`}
            onClick={() => load()}
            aria-label="Refresh"
            title={d ? `Updated ${ago(d.generatedAt)}` : "Refresh"}
          >
            <svg viewBox="0 0 20 20" aria-hidden>
              <path
                d="M16 10a6 6 0 11-1.8-4.3M16 3.5V6h-2.5"
                fill="none"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
      <Err msg={err} />

      {!d ? (
        <div className="ov-skel" aria-busy="true">
          <div className="k">
            {Array.from({ length: 6 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <div className="w">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      ) : (
        <>
          <section className="ov-kpis" aria-label="Key numbers">
            <button className="ov-k link" onClick={() => go("people")} aria-label="Active students: open People">
              <small>ACTIVE STUDENTS</small>
              <strong>
                <Num value={k!.students} />
              </strong>
              <span className="sub">
                {k!.newStudents > 0 ? `${k!.newStudents} new` : "no new students"}
                {k!.invited ? ` · ${k!.invited} invited` : ""}
              </span>
            </button>
            <button
              className="ov-k link"
              onClick={() => go("qbank", { tab: "progress" })}
              aria-label="Questions answered: open student progress"
            >
              <small>QUESTIONS ANSWERED</small>
              <strong>
                <Num value={k!.questions.cur} />
              </strong>
              <Delta cur={k!.questions.cur} prev={k!.questions.prev} />
              <Spark values={actSeries.map((s) => s.questions)} />
            </button>
            <button
              className="ov-k link"
              onClick={() => go("qbank", { tab: "progress" })}
              aria-label="Practicing: open student progress"
            >
              <small>PRACTICING</small>
              <strong>
                <Num value={k!.practicing.cur} />
                <em> / {k!.students}</em>
              </strong>
              <Delta cur={k!.practicing.cur} prev={k!.practicing.prev} />
            </button>
            <button
              className="ov-k link"
              onClick={() => go("qbank", { tab: "progress" })}
              aria-label="First-try accuracy: open student progress"
            >
              <small>FIRST-TRY ACCURACY</small>
              <strong className={k!.accuracy.cur != null ? tone(k!.accuracy.cur) : ""}>
                <Num value={k!.accuracy.cur} suffix="%" decimals={0} />
              </strong>
              <Delta cur={k!.accuracy.cur} prev={k!.accuracy.prev} pts />
            </button>
            <button
              className="ov-k link"
              onClick={() => go("attendance")}
              aria-label="Attendance: open the attendance page"
            >
              <small>ATTENDANCE</small>
              <strong className={k!.attendance.cur != null ? tone(k!.attendance.cur) : ""}>
                <Num value={k!.attendance.cur} suffix="%" decimals={0} />
              </strong>
              <Delta cur={k!.attendance.cur} prev={k!.attendance.prev} pts />
            </button>
            <button
              className="ov-k link"
              onClick={() => go("people")}
              aria-label="Average score: open People to see each student's scores"
            >
              <small>AVERAGE SCORE</small>
              <strong>
                <Num value={d.scores.average} />
              </strong>
              <span className="sub">
                {d.scores.avgImprovement != null ? (
                  <span className={`ov-delta ${d.scores.avgImprovement >= 0 ? "up" : "down"}`}>
                    {d.scores.avgImprovement >= 0 ? "▲" : "▼"} {Math.abs(d.scores.avgImprovement)} avg gain
                  </span>
                ) : (
                  `${d.scores.withScore} of ${d.scores.total} have a score`
                )}
              </span>
            </button>
          </section>

          {insights.length > 0 && (
            <section className="ov-insights" aria-label="What stands out">
              <h2>What stands out</h2>
              <ul>
                {insights.map((i, n) => (
                  <li key={n} className={i.tone} style={{ animationDelay: `${n * 70}ms` }}>
                    <span aria-hidden>{i.icon}</span>
                    <p>{i.text}</p>
                    {i.action && <button onClick={i.action}>{i.cta}</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="ov-bar">
            <span>
              Cards: click{" "}
              <svg viewBox="0 0 16 16" className="mini" aria-hidden>
                <rect x="1.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="9.5" y="1.5" width="5" height="5" rx="1" />
                <rect x="1.5" y="9.5" width="13" height="5" rx="1" />
              </svg>{" "}
              to resize and ⌄ to collapse. Your layout is remembered.
            </span>
            {customized && <button onClick={resetLayout}>Reset layout</button>}
          </div>

          <div className="ov-grid">
            <Widget
              {...widget("activity")}
              to={{ label: "Student progress", run: () => go("qbank", { tab: "progress" }) }}
              title="Practice activity"
              hint={`Questions answered per ${d.activity.bucket}`}
            >
              {actSeries.every((s) => s.questions === 0) ? (
                <Empty
                  icon="📚"
                  title="No practice yet"
                  text="Once students answer Question Bank questions, daily activity appears here."
                />
              ) : (
                <Bars
                  height={sizeOf("activity") === "L" ? 190 : 150}
                  onlyEvery={actSeries.length > 20 ? 5 : actSeries.length > 10 ? 2 : 1}
                  items={actSeries.map((s) => ({
                    label: short(s.date),
                    value: s.questions,
                    tip: `${short(s.date)}${d.activity.bucket === "week" ? " (week)" : ""}: ${s.questions} questions · ${s.students} student${s.students === 1 ? "" : "s"}`,
                  }))}
                />
              )}
            </Widget>

            <Widget
              {...widget("attention")}
              title="Needs attention"
              hint={
                d.attentionTotal
                  ? `${d.attentionTotal} student${d.attentionTotal === 1 ? "" : "s"} to check in with`
                  : "Nobody needs a nudge right now"
              }
            >
              {!d.attention.length ? (
                <Empty icon="🌿" title="All on track" text="Everyone is practicing and attending." />
              ) : (
                <ul className="ov-att">
                  {d.attention.map((a) => (
                    <li key={a.id} {...rowGo(() => go("people", { id: a.id }), `Open ${a.name}`)}>
                      <Avatar name={a.name} size={36} />
                      <div>
                        <b>{a.name}</b>
                        <div className="chips">
                          {a.reasons.map((r, i) => (
                            <span key={i} className={`chip ${r.kind}`}>
                              {r.text}
                            </span>
                          ))}
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          go("inbox", { id: a.id });
                        }}
                        aria-label={`Message ${a.name}`}
                      >
                        Message
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>

            <Widget
              {...widget("scores")}
              to={{ label: "People", run: () => go("people") }}
              title="Score progress"
              hint={
                d.scores.withScore
                  ? `${d.scores.withScore} of ${d.scores.total} students have a score`
                  : "No scores recorded yet"
              }
            >
              {!d.scores.buckets.length ? (
                <Empty
                  icon="🎓"
                  title="No scores yet"
                  text="Record a student's score from People and it shows up here."
                />
              ) : (
                <>
                  <Bars
                    height={120}
                    tooltip
                    items={d.scores.buckets.map((b) => ({
                      label: `${b.from}`,
                      value: b.count,
                      tip: `${b.from}–${b.to - 1}: ${b.count} student${b.count === 1 ? "" : "s"}`,
                    }))}
                  />
                  <p className="ov-cap">Latest score per student, in bands of 100</p>
                  {d.scores.improvers.length > 0 && (
                    <ul className="ov-imp">
                      {d.scores.improvers.map((i) => (
                        <li key={i.id} {...rowGo(() => go("people", { id: i.id }), `Open ${i.name}`)}>
                          <Avatar name={i.name} size={26} />
                          <span>{i.name}</span>
                          <i>
                            {i.from} → {i.to}
                          </i>
                          <b>▲ {i.delta}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Widget>

            <Widget
              {...widget("skills")}
              to={{ label: "Question Bank", run: () => go("qbank") }}
              title="Topics to focus on"
              hint="Lowest first-try accuracy"
            >
              {!d.skills.length ? (
                <Empty icon="🧩" title="Not enough data" text="A topic appears after four first attempts." />
              ) : (
                <ul className="ov-hb">
                  {d.skills.slice(0, sizeOf("skills") === "S" ? 4 : 6).map((s) => (
                    <li
                      key={s.skill}
                      {...rowGo(() => go("qbank", { skills: [s.skill] }), `Open questions for ${s.skill}`)}
                    >
                      <div className="r">
                        <span title={s.skill}>{s.skill}</span>
                        <b>{Math.round(s.accuracy)}%</b>
                      </div>
                      <div className="track">
                        <i className={tone(s.accuracy)} style={{ width: `${s.accuracy}%` }} />
                      </div>
                      <small>
                        {s.attempts} attempts · {s.students} student{s.students === 1 ? "" : "s"}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>

            <Widget
              {...widget("attendance")}
              to={{ label: "Take attendance", run: () => go("attendance") }}
              title="Attendance"
              hint={
                d.attendance.rate != null
                  ? `${Math.round(d.attendance.rate)}% over ${d.days} days · weekly rate`
                  : "No attendance marked yet"
              }
            >
              {d.attendance.weeks.every((w) => w.rate === null) ? (
                <Empty icon="🗓" title="Nothing marked yet" text="Take attendance and weekly trends appear here." />
              ) : (
                <>
                  <Bars
                    height={110}
                    items={d.attendance.weeks.map((w) => ({
                      label: short(w.start),
                      value: w.rate ?? 0,
                      tone: w.rate == null ? "" : tone(w.rate),
                      tip:
                        w.rate == null
                          ? `Week of ${short(w.start)}: nothing marked`
                          : `Week of ${short(w.start)}: ${Math.round(w.rate)}% (${w.PRESENT + w.LATE} present, ${w.ABSENT} absent)`,
                    }))}
                  />
                  <div className="ov-legend">
                    <span>
                      <i className="g" />
                      Present {d.attendance.PRESENT + d.attendance.LATE}
                    </span>
                    <span>
                      <i className="r" />
                      Absent {d.attendance.ABSENT}
                    </span>
                    <span>
                      <i className="b" />
                      Excused {d.attendance.EXCUSED}
                    </span>
                  </div>
                </>
              )}
            </Widget>

            <Widget
              {...widget("payments")}
              to={{ label: "Finance", run: () => go("finance") }}
              title="Payments"
              hint={
                payData
                  ? payData.summary.due
                    ? `${payData.summary.due} due now${payData.summary.expected ? ` · ${payData.summary.expected.toLocaleString()} AMD expected` : ""}`
                    : "Nothing due right now"
                  : "Loading…"
              }
            >
              {!payData ? (
                <Empty icon="💳" title="Not available" text="Payments could not be loaded." />
              ) : !payData.students.some((p) => p.status === "DUE" || p.status === "SOON") ? (
                <Empty icon="✅" title="All paid up" text="Nobody is due or close to the next payment." />
              ) : (
                <ul className="ov-pay">
                  {payData.students
                    .filter((p) => p.status === "DUE" || p.status === "SOON")
                    .slice(0, 5)
                    .map((p) => (
                      <li key={p.id} {...rowGo(() => go("finance", { id: p.id }), `Open payment for ${p.name}`)}>
                        <Avatar name={p.name} size={32} />
                        <div>
                          <b>{p.name}</b>
                          <small>{p.owed} lessons unpaid</small>
                        </div>
                        <span className={`chip ${p.status === "DUE" ? "attendance" : "practice"}`}>
                          {p.status === "DUE" ? "Payment due" : "Almost due"}
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </Widget>

            <Widget {...widget("difficulty")} title="By difficulty" hint="First-try accuracy">
              {d.difficulty.every((x) => x.attempts === 0) ? (
                <Empty icon="📊" title="No data" text="Appears once students practice." />
              ) : (
                <ul className="ov-hb tight">
                  {d.difficulty.map((x) => (
                    <li key={x.level}>
                      <div className="r">
                        <span>{x.level}</span>
                        <b>{x.accuracy < 0 ? "—" : `${Math.round(x.accuracy)}%`}</b>
                      </div>
                      <div className="track">
                        <i
                          className={x.accuracy < 0 ? "" : tone(x.accuracy)}
                          style={{ width: `${Math.max(0, x.accuracy)}%` }}
                        />
                      </div>
                      <small>{x.attempts} attempts</small>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>

            <Widget {...widget("active")} title="Most active this week" hint="Questions answered, last 7 days">
              {!d.topActive.length ? (
                <Empty icon="⏳" title="Quiet week" text="Nobody has practiced in the last 7 days." />
              ) : (
                <ol className="ov-top">
                  {d.topActive.map((t, i) => (
                    <li key={t.id} {...rowGo(() => go("people", { id: t.id }), `Open ${t.name}`)}>
                      <span className="rank">{i + 1}</span>
                      <Avatar name={t.name} size={30} />
                      <span className="n">{t.name}</span>
                      <b>{t.questions}</b>
                    </li>
                  ))}
                </ol>
              )}
            </Widget>

            <Widget {...widget("recent")} title="Recent results" hint="Latest scores and finished tests">
              {!d.recent.length ? (
                <Empty icon="📝" title="No results yet" text="Scores and finished practice tests show up here." />
              ) : (
                <ul className="ov-feed">
                  {d.recent.map((r, i) => (
                    <li key={i} {...rowGo(() => go("people", { id: r.id }), `Open ${r.name}`)}>
                      <span className={`ic ${r.type}`} aria-hidden>
                        {r.type === "score" ? "★" : "✓"}
                      </span>
                      <div>
                        <b>{r.name}</b>
                        <small>{r.detail}</small>
                      </div>
                      <time>{ago(r.at)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>
          </div>
        </>
      )}
    </div>
  );
}
