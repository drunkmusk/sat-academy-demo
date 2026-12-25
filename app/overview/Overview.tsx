"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import "./overview.css";
import { api, Avatar, Err } from "../account/lib";
import type { Pay } from "../attendance/Payments";
import { arrowNav } from "../shared/useDialog";
import { Icon, type IconName } from "../staff/icons";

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
/** The arrangement is fixed. Saved sizes from the earlier resizable version are kept in storage, not applied. */
type Layout = { sizes: Record<string, string>; collapsed: string[] };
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
  if (r === 0) return <span className="ov-delta flat">same as before</span>;
  return (
    <span className={`ov-delta ${r > 0 ? "up" : "down"}`}>
      <Icon name={r > 0 ? "up" : "fall"} size={14} />
      <span className="sr">{r > 0 ? "up" : "down"}</span>
      {Math.abs(r)}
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
  height = 140,
  onlyEvery = 1,
  label,
  unit = "",
}: {
  items: { label: string; value: number; tip: string; tone?: string }[];
  height?: number;
  onlyEvery?: number;
  label: string;
  unit?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const few = items.length <= 8;
  return (
    <figure className="ov-chart">
      {!few && (
        <span className="ov-max" aria-hidden>
          Peak {fmtN(Math.round(max))}
          {unit}
        </span>
      )}
      {/* one Tab stop; the arrow keys move between bars */}
      <div
        className="ov-bars"
        style={{ height }}
        role="group"
        aria-label={`${label}. Use the arrow keys to read each bar.`}
        onMouseLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const next = arrowNav(e, ".bar");
          if (next) setCursor(Number(next.dataset.i));
        }}
      >
        {items.map((it, i) => (
          <div
            key={i}
            data-i={i}
            className={`bar ${hover === i ? "hot" : ""}`}
            onMouseEnter={() => setHover(i)}
            onClick={() => setHover((h) => (h === i ? null : i))}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            tabIndex={i === Math.min(cursor, items.length - 1) ? 0 : -1}
            role="img"
            aria-label={it.tip}
          >
            <div
              className={`fill ${it.tone ?? ""}`}
              style={{ height: `${Math.max(it.value ? 4 : 0, (it.value / max) * 100)}%` }}
            >
              {few && it.value > 0 && (
                <span className="val" aria-hidden>
                  {fmtN(Math.round(it.value))}
                  {unit}
                </span>
              )}
            </div>
            {(items.length - 1 - i) % onlyEvery === 0 && (
              <span className="lab" aria-hidden>
                {it.label}
              </span>
            )}
            {hover === i && <div className="tip">{it.tip}</div>}
          </div>
        ))}
      </div>
    </figure>
  );
}

function Widget({
  id,
  title,
  hint,
  collapsed,
  onCollapse,
  children,
  to,
}: {
  id: string;
  title: string;
  hint?: ReactNode;
  collapsed: boolean;
  onCollapse: () => void;
  children: ReactNode;
  to?: { label: string; run: () => void };
}) {
  return (
    <section className={`ov-w ${collapsed ? "closed" : ""}`} data-w={id} aria-labelledby={`ov-h-${id}`}>
      <header>
        <div className="t">
          <h2 id={`ov-h-${id}`}>{title}</h2>
          {hint && !collapsed && <p>{hint}</p>}
        </div>
        <div className="ctl">
          {to && (
            <button className="ov-open" onClick={to.run} aria-label={`${to.label}: ${title}`}>
              {to.label} <Icon name="right" size={14} />
            </button>
          )}
          <button
            className="ov-fold"
            onClick={onCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
            title={collapsed ? "Expand" : "Collapse"}
          >
            <Icon name="down" size={18} />
          </button>
        </div>
      </header>
      {!collapsed && (
        <div
          className={`body ${to ? "go" : ""}`}
          onClick={
            to
              ? (e) => {
                  if (!(e.target as HTMLElement).closest("[data-go],button,a,input,select,.bar")) to.run();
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
const Empty = ({ icon, title, text }: { icon: IconName; title: string; text: string }) => (
  <div className="ov-empty">
    <span aria-hidden>
      <Icon name={icon} />
    </span>
    <div>
      <b>{title}</b>
      <small>{text}</small>
    </div>
  </div>
);

export default function Overview({
  token,
  user,
  go,
  can = () => true,
}: {
  token: string;
  user: { id: number; name: string; roles: string[] };
  go: (v: string, arg?: { id?: number; skills?: string[]; tab?: string }) => void;
  /** Whether a screen exists for this person and setup, so that no control leads nowhere. */
  can?: (v: string) => boolean;
}) {
  const [reports, setReports] = useState(0),
    [payData, setPayData] = useState<{
      summary: { due: number; soon: number; expected: number };
      students: Pay[];
    } | null>(null),
    [payErr, setPayErr] = useState(false),
    [payTry, setPayTry] = useState(0),
    [open, setOpen] = useState<Record<string, boolean>>({});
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
  const widget = (id: string) => ({
    id,
    collapsed: layout.collapsed.includes(id),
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
  const hasFinance = can("finance");
  useEffect(() => {
    if (!hasFinance) return;
    api<{ summary: { due: number; soon: number; expected: number }; students: Pay[] }>(
      token,
      `/pay/overview${teacherId ? `?teacherId=${teacherId}` : ""}`,
    )
      .then((p) => {
        setPayData(p);
        setPayErr(false);
      })
      .catch(() => {
        setPayData(null);
        setPayErr(true);
      });
  }, [token, teacherId, d?.generatedAt, hasFinance, payTry]);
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
    if (!d) return [] as { icon: IconName; tone: string; text: ReactNode; action?: () => void; cta?: string }[];
    const out: { icon: IconName; tone: string; text: ReactNode; action?: () => void; cta?: string }[] = [];
    const q = d.kpi.questions;
    if (q.prev > 0 && q.cur !== q.prev) {
      const p = Math.round(((q.cur - q.prev) / q.prev) * 100);
      out.push({
        icon: p > 0 ? "up" : "fall",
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
      out.push({ icon: "moon", tone: "low", text: <>No practice recorded in the last {d.days} days.</> });
    if (d.attention[0]) {
      const a = d.attention[0];
      out.push({
        icon: "alert",
        tone: "mid",
        text: (
          <>
            <b>{a.name.split(" ")[0]}</b>: {a.reasons.map((r) => r.text.toLowerCase()).join(", ")}.
          </>
        ),
        action: can("inbox") ? () => go("inbox", { id: a.id }) : () => go("people", { id: a.id }),
        cta: can("inbox") ? "Message" : "Open profile",
      });
    }
    if (d.skills[0] && d.skills[0].accuracy < 75)
      out.push({
        icon: "target",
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
        icon: "calendar",
        tone: "low",
        text: (
          <>
            Attendance dipped to <b>{Math.round(last)}%</b> this week (from {Math.round(before)}%).
          </>
        ),
        action: can("attendance") ? () => go("attendance") : undefined,
        cta: "Open attendance",
      });
    if (d.scores.avgImprovement != null && d.scores.avgImprovement > 0)
      out.push({
        icon: "award",
        tone: "good",
        text: (
          <>
            Students with several scores improved by <b>{d.scores.avgImprovement} points</b> on average.
          </>
        ),
      });
    return out.slice(0, 4);
  }, [d, go, can]);

  if (err && !d)
    return (
      <div className="page ov-page">
        <Err msg={err} />
        <button className="ov-retry" onClick={() => load()} disabled={spin}>
          <Icon name="refresh" size={18} /> {spin ? "Trying again…" : "Try again"}
        </button>
      </div>
    );
  const k = d?.kpi;
  const actSeries = d?.activity.series ?? [];
  const showAll = () => save({ ...layout, collapsed: [] });
  void tick;
  const hello = (() => {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  })();

  /** Long lists start short, so that cards in a row stay a similar height. */
  const some = <T,>(id: string, list: T[], limit: number) => (open[id] ? list : list.slice(0, limit));
  const showMore = (id: string, total: number, limit: number) =>
    total > limit && (
      <button className="ov-more" onClick={() => setOpen((o) => ({ ...o, [id]: !o[id] }))} aria-expanded={!!open[id]}>
        {open[id] ? "Show less" : `Show all ${total}`}
      </button>
    );

  const kpis: {
    icon: IconName;
    label: string;
    value: ReactNode;
    tone?: string;
    foot: ReactNode;
    spark?: number[];
    to: string;
    run: () => void;
    hint: string;
  }[] = !d
    ? []
    : [
        {
          icon: "people",
          label: "Active students",
          value: <Num value={k!.students} />,
          foot: (
            <span className="sub">
              {k!.newStudents > 0 ? `${k!.newStudents} new` : "no new students"}
              {k!.invited ? ` · ${k!.invited} invited` : ""}
            </span>
          ),
          to: "people",
          run: () => go("people"),
          hint: "open People",
        },
        {
          icon: "qbank",
          label: "Questions answered",
          value: <Num value={k!.questions.cur} />,
          foot: <Delta cur={k!.questions.cur} prev={k!.questions.prev} />,
          spark: actSeries.map((s) => s.questions),
          to: "qbank",
          run: () => go("qbank", { tab: "progress" }),
          hint: "open student progress",
        },
        {
          icon: "practice",
          label: "Practicing",
          value: (
            <>
              <Num value={k!.practicing.cur} />
              <em> / {k!.students}</em>
            </>
          ),
          foot: <Delta cur={k!.practicing.cur} prev={k!.practicing.prev} />,
          to: "qbank",
          run: () => go("qbank", { tab: "progress" }),
          hint: "open student progress",
        },
        {
          icon: "target",
          label: "First-try accuracy",
          value: <Num value={k!.accuracy.cur} suffix="%" decimals={0} />,
          tone: k!.accuracy.cur != null ? tone(k!.accuracy.cur) : "",
          foot: <Delta cur={k!.accuracy.cur} prev={k!.accuracy.prev} pts />,
          to: "qbank",
          run: () => go("qbank", { tab: "progress" }),
          hint: "open student progress",
        },
        {
          icon: "attendance",
          label: "Attendance",
          value: <Num value={k!.attendance.cur} suffix="%" decimals={0} />,
          tone: k!.attendance.cur != null ? tone(k!.attendance.cur) : "",
          foot: <Delta cur={k!.attendance.cur} prev={k!.attendance.prev} pts />,
          to: "attendance",
          run: () => go("attendance"),
          hint: "open the attendance page",
        },
        {
          icon: "award",
          label: "Average score",
          value: <Num value={d.scores.average} />,
          foot:
            d.scores.avgImprovement != null ? (
              <span className={`ov-delta ${d.scores.avgImprovement >= 0 ? "up" : "down"}`}>
                <Icon name={d.scores.avgImprovement >= 0 ? "up" : "fall"} size={14} />
                {Math.abs(d.scores.avgImprovement)} avg {d.scores.avgImprovement >= 0 ? "gain" : "drop"}
              </span>
            ) : (
              <span className="sub">
                {d.scores.withScore} of {d.scores.total} have a score
              </span>
            ),
          to: "people",
          run: () => go("people"),
          hint: "open People to see each student's scores",
        },
      ];

  const due = payData?.students.filter((p) => p.status === "DUE" || p.status === "SOON") ?? [];

  return (
    <div className="page ov-page">
      <header className="ov-hello">
        <div>
          <h1>
            {hello}, {user.name.split(" ")[0]}
          </h1>
          <p>Here is how your students are practicing, scoring and showing up.</p>
        </div>
        <div className="ov-quick">
          {admin && (
            <button className="main" onClick={() => go("people", { tab: "create" })}>
              <Icon name="plus" size={18} /> Add person
            </button>
          )}
          <button onClick={() => go("qbank", { tab: "progress" })}>
            <Icon name="chart" size={18} /> Student progress
          </button>
          {reports > 0 && (
            <button className="hot" onClick={() => go("qbank", { tab: "reports" })}>
              <Icon name="flag" size={18} /> Review {reports} reported question{reports === 1 ? "" : "s"}
            </button>
          )}
        </div>
      </header>

      <div className="ov-tools" role="group" aria-label="Dashboard filters">
        <div className="ov-seg" role="group" aria-label="Time range">
          {([7, 30, 90] as const).map((x) => (
            <button key={x} aria-pressed={days === x} className={days === x ? "on" : ""} onClick={() => setDays(x)}>
              {x} days
            </button>
          ))}
        </div>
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
        <button className={`ov-refresh ${spin ? "spin" : ""}`} onClick={() => load()} aria-label="Refresh">
          <Icon name="refresh" size={18} />
        </button>
        <span className="ov-when" role="status">
          {spin ? "Updating…" : d ? `Updated ${ago(d.generatedAt)}` : ""}
        </span>
      </div>
      {err && (
        <div className="ov-stale">
          <Err msg={`Could not refresh: ${err}`} />
          <button className="ov-retry" onClick={() => load()} disabled={spin}>
            <Icon name="refresh" size={18} /> Try again
          </button>
        </div>
      )}

      {!d ? (
        <div className="ov-skel" aria-busy="true" aria-label="Loading the dashboard">
          <div className="k">
            {Array.from({ length: 6 }, (_, i) => (
              <i key={i} className="mo-shimmer" />
            ))}
          </div>
          <div className="w">
            <i className="mo-shimmer" />
            <i className="mo-shimmer" />
            <i className="mo-shimmer" />
            <i className="mo-shimmer" />
            <i className="mo-shimmer" />
          </div>
        </div>
      ) : (
        <>
          <section className="ov-kpis" aria-label="Key numbers">
            {kpis.map((c) => {
              const inner = (
                <>
                  <span className="lbl">
                    <Icon name={c.icon} size={16} />
                    {c.label}
                  </span>
                  <strong className={c.tone}>{c.value}</strong>
                  <span className="foot">
                    {c.foot}
                    {c.spark && <Spark values={c.spark} />}
                  </span>
                </>
              );
              return can(c.to) ? (
                <button key={c.label} className="ov-k link" onClick={c.run} title={c.hint}>
                  {inner}
                  <span className="sr">: {c.hint}</span>
                </button>
              ) : (
                <div key={c.label} className="ov-k">
                  {inner}
                </div>
              );
            })}
          </section>

          {insights.length > 0 && (
            <section className="ov-insights" aria-label="What stands out">
              <h2>What stands out</h2>
              <ul>
                {insights.map((i, n) => (
                  <li key={n} className={i.tone}>
                    <span aria-hidden>
                      <Icon name={i.icon} size={18} />
                    </span>
                    <p>{i.text}</p>
                    {i.action && <button onClick={i.action}>{i.cta}</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {layout.collapsed.length > 0 && (
            <div className="ov-bar">
              <span>Some cards are collapsed.</span>
              <button onClick={showAll}>Show all cards</button>
            </div>
          )}

          <div className="ov-grid">
            <Widget
              {...widget("activity")}
              to={{ label: "Student progress", run: () => go("qbank", { tab: "progress" }) }}
              title="Practice activity"
              hint={`Questions answered per ${d.activity.bucket}`}
            >
              {actSeries.every((s) => s.questions === 0) ? (
                <Empty
                  icon="chart"
                  title="No practice yet"
                  text="Once students answer Question Bank questions, daily activity appears here."
                />
              ) : (
                <Bars
                  label="Questions answered"
                  height={156}
                  onlyEvery={actSeries.length > 20 ? 7 : actSeries.length > 8 ? 3 : 1}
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
                <Empty icon="check" title="All on track" text="Everyone is practicing and attending." />
              ) : (
                <>
                  <ul className="ov-att">
                    {some("attention", d.attention, 3).map((a) => (
                      <li key={a.id} {...rowGo(() => go("people", { id: a.id }), `Open ${a.name}`)}>
                        <Avatar name={a.name} size={34} />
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
                        {can("inbox") && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              go("inbox", { id: a.id });
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                            aria-label={`Message ${a.name}`}
                            title="Message"
                          >
                            <Icon name="inbox" size={18} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {showMore("attention", d.attention.length, 3)}
                </>
              )}
            </Widget>

            <Widget
              {...widget("attendance")}
              to={can("attendance") ? { label: "Take attendance", run: () => go("attendance") } : undefined}
              title="Attendance"
              hint={
                d.attendance.rate != null
                  ? `${Math.round(d.attendance.rate)}% over ${d.days} days · weekly rate`
                  : "No attendance marked yet"
              }
            >
              {d.attendance.weeks.every((w) => w.rate === null) ? (
                <Empty
                  icon="calendar"
                  title="Nothing marked yet"
                  text="Take attendance and weekly trends appear here."
                />
              ) : (
                <>
                  <Bars
                    label="Weekly attendance rate"
                    unit="%"
                    height={112}
                    onlyEvery={d.attendance.weeks.length > 8 ? 4 : d.attendance.weeks.length > 4 ? 2 : 1}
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
              to={hasFinance ? { label: "Finance", run: () => go("finance") } : undefined}
              title="Payments"
              hint={
                !hasFinance
                  ? "Not part of this setup"
                  : payData
                    ? payData.summary.due
                      ? `${payData.summary.due} due now${payData.summary.expected ? ` · ${payData.summary.expected.toLocaleString()} AMD expected` : ""}`
                      : "Nothing due right now"
                    : payErr
                      ? "Could not be loaded"
                      : "Loading…"
              }
            >
              {!hasFinance ? (
                <Empty icon="card" title="Finance is off" text="Payments are switched off for this site." />
              ) : payErr ? (
                <>
                  <Empty icon="alert" title="Not available" text="Payments could not be loaded." />
                  <button className="ov-more" onClick={() => setPayTry((n) => n + 1)}>
                    Try again
                  </button>
                </>
              ) : !payData ? (
                <div className="ov-lines" aria-busy="true" aria-label="Loading payments">
                  <i />
                  <i />
                  <i />
                </div>
              ) : !due.length ? (
                <Empty icon="check" title="All paid up" text="Nobody is due or close to the next payment." />
              ) : (
                <>
                  <ul className="ov-pay">
                    {some("payments", due.slice(0, 5), 3).map((p) => (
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
                  {showMore("payments", Math.min(due.length, 5), 3)}
                </>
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
                  icon="award"
                  title="No scores yet"
                  text="Record a student's score from People and it shows up here."
                />
              ) : (
                <>
                  <Bars
                    label="Latest score per student, in bands of 100"
                    height={92}
                    onlyEvery={d.scores.buckets.length > 6 ? 2 : 1}
                    items={d.scores.buckets.map((b) => ({
                      label: `${b.from}`,
                      value: b.count,
                      tip: `${b.from}–${b.to - 1}: ${b.count} student${b.count === 1 ? "" : "s"}`,
                    }))}
                  />
                  <p className="ov-cap">Latest score per student, in bands of 100</p>
                  {d.scores.improvers.length > 0 && (
                    <>
                      <ul className="ov-imp">
                        {some("scores", d.scores.improvers, 2).map((i) => (
                          <li key={i.id} {...rowGo(() => go("people", { id: i.id }), `Open ${i.name}`)}>
                            <Avatar name={i.name} size={26} />
                            <span>{i.name}</span>
                            <i>
                              {i.from} → {i.to}
                            </i>
                            <b>+{i.delta}</b>
                          </li>
                        ))}
                      </ul>
                      {showMore("scores", d.scores.improvers.length, 2)}
                    </>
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
                <Empty icon="target" title="Not enough data" text="A topic appears after four first attempts." />
              ) : (
                <>
                  <ul className="ov-hb">
                    {some("skills", d.skills.slice(0, 6), 4).map((s) => (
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
                  {showMore("skills", Math.min(d.skills.length, 6), 4)}
                </>
              )}
            </Widget>

            <Widget {...widget("difficulty")} title="By difficulty" hint="First-try accuracy">
              {d.difficulty.every((x) => x.attempts === 0) ? (
                <Empty icon="chart" title="No data" text="Appears once students practice." />
              ) : (
                <ul className="ov-hb">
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
                <Empty icon="clock" title="Quiet week" text="Nobody has practiced in the last 7 days." />
              ) : (
                <>
                  <ol className="ov-top">
                    {some("active", d.topActive, 4).map((t, i) => (
                      <li key={t.id} {...rowGo(() => go("people", { id: t.id }), `Open ${t.name}`)}>
                        <span className="rank">{i + 1}</span>
                        <Avatar name={t.name} size={30} />
                        <span className="n">{t.name}</span>
                        <b>{t.questions}</b>
                      </li>
                    ))}
                  </ol>
                  {showMore("active", d.topActive.length, 4)}
                </>
              )}
            </Widget>

            <Widget {...widget("recent")} title="Recent results" hint="Latest scores and finished tests">
              {!d.recent.length ? (
                <Empty icon="clock" title="No results yet" text="Scores and finished practice tests show up here." />
              ) : (
                <>
                  <ul className="ov-feed">
                    {some("recent", d.recent, 6).map((r, i) => (
                      <li key={i} {...rowGo(() => go("people", { id: r.id }), `Open ${r.name}`)}>
                        <span className={`ic ${r.type}`} aria-hidden>
                          <Icon name={r.type === "score" ? "star" : "check"} size={16} />
                        </span>
                        <div>
                          <b>{r.name}</b>
                          <small>{r.detail}</small>
                        </div>
                        <time>{ago(r.at)}</time>
                      </li>
                    ))}
                  </ul>
                  {showMore("recent", d.recent.length, 6)}
                </>
              )}
            </Widget>
          </div>
        </>
      )}
    </div>
  );
}
