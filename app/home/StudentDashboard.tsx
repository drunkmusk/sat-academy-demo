"use client";
import { tr } from "../shared/ui-text";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./dashboard.css";
import { API } from "../config";
import { Leaderboard } from "../practice/Leaderboard";
import { Button, EmptyState, ErrorState, LoadingRegion, ProgressBar, Skeleton, StatusLabel } from "../shared/ui";
import { copyFor, fmt, LOCALE, type Copy, type Lang } from "../shell/student-copy";
import type { Go } from "./Home";

/*
 * Student dashboard. Every number comes from an existing endpoint; nothing is invented. Sources load independently, so one
 * slow or failing request never blanks the page: its card shows a short error with a retry button instead.
 *   /qb/me/summary  question-bank activity and skills      /acc/me   teachers and teacher-recorded scores
 *   /pt/tests       practice tests and the student's attempts, /pt/attempts/{id}/results  estimated scores
 *   /hw             assignments                            /books    study resources
 */

type Summary = {
  total: number;
  attempted: number;
  firstTryCorrect: number;
  solved: number;
  seconds: number;
  saved: number;
  wrong: number;
  skills?: Skill[];
  weakest: Skill[];
  lastActivity?: string | null;
};
type Skill = { skill: string; attempted: number; firstTryCorrect: number };
type Book = {
  id: number;
  title: string;
  pageCount?: number | null;
  lastPage?: number | null;
  lastReadAt?: string | null;
};
type Score = {
  id: number;
  takenOn: string;
  kind: string;
  math?: number | null;
  rw?: number | null;
  total: number;
  note?: string;
};
type Me = { teachers?: { id: number; name: string }[]; scores?: Score[] };
type Attempt = { id: number; mode: string; status: string; startedAt: number | null; finishedAt: number | null };
type Test = { id: number; name: string; attempts: Attempt[] };
type Hw = { id: number; title: string; due: string | null; teacher?: string; done: boolean };
type Section = {
  section: string;
  sectionName: string;
  correct: number;
  total: number;
  scaled: number;
  low?: number;
  high?: number;
};
type Result = { scores?: { total?: number; totalLow?: number; totalHigh?: number; sections?: Section[] } };
type Est = {
  attempt: Attempt;
  test: Test;
  total: number | null;
  /** The total as the range it was estimated as, "1190–1420". */
  totalRange: string;
  sections: Section[];
  at: number;
};
const span = (low: number | undefined, high: number | undefined, mid: number) =>
  low != null && high != null && low !== high ? `${low}–${high}` : String(mid);

/** Needs at least this many answered questions in a skill before it is called strong or weak (the server uses the same 5). */
const EVIDENCE = 5;

type Source<T> = { status: "loading" | "ok" | "error"; data: T | null };
function useSource<T>(load: () => Promise<T>, skip = false): [Source<T>, () => void] {
  const [state, setState] = useState<Source<T>>({ status: skip ? "ok" : "loading", data: null });
  const [n, setN] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (skip) return;
    let live = true;
    setState((s) => (s.status === "loading" ? s : { status: "loading", data: s.data }));
    loadRef.current().then(
      (data) => live && setState({ status: "ok", data }),
      () => live && setState({ status: "error", data: null }),
    );
    return () => {
      live = false;
    };
  }, [n, skip]);
  return [state, () => setN((x) => x + 1)];
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** Which sections a recorded score covers. Only scores covering the same sections are compared or drawn on one chart. */
const coverage = (s: Score): "both" | "math" | "rw" =>
  s.math != null && s.rw != null
    ? "both"
    : s.total > 800
      ? "both"
      : s.math != null
        ? "math"
        : s.rw != null
          ? "rw"
          : "math";

/** Earliest due date first (overdue ones lead), work without a date last. */
const byDue = (l: Hw[]) => [...l].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

function dayDiff(due: string) {
  return Math.round((new Date(due + "T23:59:59").getTime() - Date.now()) / 864e5);
}

export function StudentDashboard({
  token,
  name,
  go,
  testsOnly,
  lang,
}: {
  token: string;
  name: string;
  go: Go;
  testsOnly?: boolean;
  lang: Lang;
}) {
  const c = copyFor(lang),
    loc = LOCALE[lang];
  const get = useCallback(
    <T,>(url: string) =>
      fetch(`${API}${url}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<T>;
      }),
    [token],
  );
  const [sum, reloadSum] = useSource(() => get<Summary>("/qb/me/summary"));
  const [me, reloadMe] = useSource(() => get<Me>("/acc/me"));
  const [tests, reloadTests] = useSource(() => get<Test[]>("/pt/tests"));
  const [hw, reloadHw] = useSource(() => get<Hw[]>("/hw"), !!testsOnly);
  const [books, reloadBooks] = useSource(() => get<Book[]>("/books"), !!testsOnly);
  // Estimated practice scores: one request per finished attempt (the six most recent), only once the test list is known.
  const finished = (tests.data ?? [])
    .flatMap((t) => t.attempts.filter((a) => a.status === "COMPLETED").map((a) => ({ a, t })))
    .sort((x, y) => (y.a.finishedAt ?? 0) - (x.a.finishedAt ?? 0))
    .slice(0, 6);
  const key = finished.map((f) => f.a.id).join(",");
  const [est, reloadEst] = useSource<Est[]>(
    () =>
      Promise.all(
        finished.map((f) =>
          get<Result>(`/pt/attempts/${f.a.id}/results`).then((r): Est => ({
            attempt: f.a,
            test: f.t,
            total: typeof r.scores?.total === "number" ? r.scores.total : null,
            totalRange: r.scores?.total != null ? span(r.scores.totalLow, r.scores.totalHigh, r.scores.total) : "",
            sections: r.scores?.sections ?? [],
            at: f.a.finishedAt ?? f.a.startedAt ?? 0,
          })),
        ),
      ),
    tests.status !== "ok",
  );
  // refetch when the set of finished attempts changes (the first run happens when the test list arrives)
  const keyRef = useRef("");
  useEffect(() => {
    if (tests.status === "ok" && keyRef.current && keyRef.current !== key) reloadEst();
    keyRef.current = key;
  }, [key, tests.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const retryAll = () => {
    reloadSum();
    reloadMe();
    reloadTests();
    reloadHw();
    reloadBooks();
  };

  const first = name.split(" ")[0];
  const h = new Date().getHours();
  const hello = h < 12 ? c.morning : h < 18 ? c.afternoon : c.evening;

  // The whole page waits only for the question-bank summary. If that fails there is nothing to build the page on.
  if (sum.status === "error")
    return (
      <div className="sd" lang={loc}>
        <h1 className="sd-hello">
          {hello}, {first}
        </h1>
        <ErrorState text={c.errorDash} onRetry={retryAll} retryLabel={c.retry} />
      </div>
    );
  if (sum.status === "loading") return <DashboardSkeleton c={c} hello={`${hello}, ${first}`} loc={loc} />;
  const s = sum.data!;

  const open = byDue((hw.data ?? []).filter((x) => !x.done));
  const running = (tests.data ?? []).find((t) => t.attempts.some((a) => a.status === "IN_PROGRESS"));
  const reading = (books.data ?? [])
    .filter((b) => b.lastPage)
    .sort((a, b) => (b.lastReadAt || "").localeCompare(a.lastReadAt || ""))[0];
  const rel = (iso?: string | number | null) => ago(iso, loc, c);

  // Urgent = overdue or due within two days. It lifts the assignment list above the score card on small screens.
  const urgent = open.some((a) => a.due && dayDiff(a.due) <= 2);
  const noScore =
    me.status === "ok" &&
    (me.data?.scores ?? []).length === 0 &&
    est.status === "ok" &&
    !(est.data ?? []).some((e) => e.total != null);
  const pending = [sum, tests, hw, books].some((x) => x.status === "loading");
  const hero = pending ? null : nextAction();

  function nextAction() {
    const w = [...(s.weakest ?? [])].sort(
      (a, b) => a.firstTryCorrect / a.attempted - b.firstTryCorrect / b.attempted,
    )[0];
    if (running)
      return {
        title: running.name,
        eyebrow: c.actResume,
        sub: c.actResumeSub,
        value: 0,
        cta: c.actResumeCta,
        run: () => go("practice"),
      };
    if (open.length) {
      const a = open[0];
      const d = a.due ? dayDiff(a.due) : null;
      const when = a.due ? new Date(a.due).toLocaleDateString(loc, { day: "numeric", month: "short" }) : "";
      return {
        title: a.title,
        eyebrow: d != null && d < 0 ? c.actOverdue : a.due ? fmt(c.actDue, { when }) : c.actOpen,
        sub: a.teacher ? fmt(c.actAssignSub, { teacher: a.teacher }) : "",
        value: 0,
        cta: c.actAssignCta,
        run: () => go("assignments"),
      };
    }
    const qTime = s.lastActivity || "",
      bTime = reading?.lastReadAt || "";
    if (s.attempted && w && (!reading || qTime >= bTime))
      return {
        title: w.skill,
        eyebrow: c.actWeak,
        sub: fmt(c.actWeakSub, { pct: pct(w.firstTryCorrect, w.attempted), n: w.attempted }),
        value: pct(w.firstTryCorrect, w.attempted),
        cta: c.actWeakCta,
        run: () => go("qbank", { skills: [w.skill] }),
      };
    if (s.attempted && (!reading || qTime >= bTime))
      return {
        title: c.actKeep,
        eyebrow: c.nextStep,
        sub: fmt(c.actKeepSub, { solved: s.solved, total: s.total, ago: rel(s.lastActivity) }),
        value: pct(s.solved, s.total),
        cta: c.actKeepCta,
        run: () => go("qbank"),
      };
    if (reading)
      return {
        title: reading.title,
        eyebrow: c.actRead,
        sub: fmt(c.actReadSub, { pageText: pageText(c, reading), ago: rel(reading.lastReadAt) }),
        value: reading.pageCount ? pct(reading.lastPage || 0, reading.pageCount) : 0,
        cta: c.actReadCta,
        run: () => go("books", { id: reading.id }),
      };
    return {
      title: c.actStartTitle,
      eyebrow: c.actStart,
      sub: fmt(c.actStartSub, { total: s.total }),
      value: 0,
      cta: c.actStartCta,
      run: () => go("qbank"),
    };
  }

  return (
    <div className="sd" lang={loc}>
      <h1 className="sd-hello">
        {hello}, {first}
      </h1>

      {hero ? (
        <section className="sd-hero" aria-labelledby="sd-hero-t">
          <div className="sd-hero-text">
            <p className="sd-eyebrow">{hero.eyebrow}</p>
            <h2 id="sd-hero-t">{hero.title}</h2>
            {hero.sub && <p className="sd-hero-sub">{hero.sub}</p>}
            {hero.value > 0 && <ProgressBar className="on-dark" value={hero.value} label={hero.title} />}
          </div>
          <Button kind="primary" size="lg" onClick={hero.run}>
            {hero.cta} <span aria-hidden>→</span>
          </Button>
        </section>
      ) : (
        <LoadingRegion label={c.loadingDash} className="sd-hero sd-hero-skel">
          <Skeleton w="30%" h="0.75rem" />
          <Skeleton w="60%" h="1.75rem" />
          <Skeleton w="80%" h="1rem" />
        </LoadingRegion>
      )}

      <div className="sd-body" data-urgent={urgent ? "1" : undefined} data-noscore={noScore ? "1" : undefined}>
        <div className="sd-main">
          <ScoreCard c={c} loc={loc} me={me} est={est} tests={tests} retryMe={reloadMe} retryEst={reloadEst} go={go} />
          <SkillsCard c={c} s={s} go={go} />
          <RecentCard c={c} loc={loc} tests={tests} est={est} go={go} retry={reloadTests} />
        </div>
        <div className="sd-side">
          {!testsOnly && (hw.status === "error" || (hw.data ?? []).length > 0) && (
            <AssignCard c={c} loc={loc} hw={hw} go={go} retry={reloadHw} />
          )}
          <ActivityCard c={c} s={s} rel={rel} />
          <TeacherCard c={c} me={me} go={go} retry={reloadMe} />
          {!testsOnly && (books.status === "error" || (books.data ?? []).length > 0) && (
            <BooksCard c={c} books={books} go={go} retry={reloadBooks} />
          )}
        </div>
        <BoardCard c={c} token={token} />
      </div>
    </div>
  );
}

/* ---------- helpers ---------- */

function ago(v: string | number | null | undefined, loc: string, c: Copy) {
  if (!v) return c.never;
  const ms = typeof v === "number" ? v : new Date(v).getTime();
  const rtf = new Intl.RelativeTimeFormat(loc, { numeric: "auto" });
  const min = Math.round((ms - Date.now()) / 60000);
  if (Math.abs(min) < 2) return rtf.format(0, "second");
  if (Math.abs(min) < 60) return rtf.format(min, "minute");
  const hr = Math.round(min / 60);
  if (Math.abs(hr) < 24) return rtf.format(hr, "hour");
  return rtf.format(Math.round(hr / 24), "day");
}
const pageText = (c: Copy, b: Book) =>
  b.lastPage
    ? b.pageCount
      ? fmt(c.pageOf, { page: b.lastPage, of: b.pageCount })
      : fmt(c.pageOnly, { page: b.lastPage })
    : c.notStarted;
// A missing timestamp (0, "") or an unreadable one shows no date at all, never 1 January 1970.
const dateText = (v: string | number, loc: string, o: Intl.DateTimeFormatOptions) =>
  v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toLocaleDateString(loc, o) : "";
const shortDate = (v: string | number, loc: string) => dateText(v, loc, { day: "numeric", month: "short" });
const fullDate = (v: string | number, loc: string) =>
  dateText(v, loc, { day: "numeric", month: "short", year: "numeric" });
const clockText = (sec: number) =>
  sec < 60 ? `${sec} s` : sec < 3600 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`;

function Card({
  title,
  aside,
  children,
  className = "",
  id,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id: string;
}) {
  return (
    <section className={`sd-card ${className}`} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

function RowSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="sd-skel-rows" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} h="2.5rem" r="10px" />
      ))}
    </div>
  );
}

/* ---------- score progress ---------- */

function ScoreCard({
  c,
  loc,
  me,
  est,
  tests,
  retryMe,
  retryEst,
  go,
}: {
  c: Copy;
  loc: string;
  me: Source<Me>;
  est: Source<Est[]>;
  tests: Source<Test[]>;
  retryMe: () => void;
  retryEst: () => void;
  go: Go;
}) {
  const [tab, setTab] = useState<"teacher" | "estimate">("teacher");
  const [all, setAll] = useState(false);
  const scores = [...(me.data?.scores ?? [])].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  // the series is the group the newest score belongs to, so a Math-only history is not mixed with full totals
  const group = scores.length ? coverage(scores[scores.length - 1]) : "both";
  const full = scores.filter((x) => coverage(x) === group);
  const skipped = scores.length - full.length;
  const groupLabel = group === "both" ? c.bothSections : group === "math" ? c.mathOnly : c.rwOnly;
  const estPts = (est.data ?? [])
    .filter((e) => e.total != null)
    .sort((a, b) => a.at - b.at)
    .map((e) => ({ id: e.attempt.id, at: e.at, v: e.total as number, label: e.test.name }));
  const pts =
    tab === "teacher"
      ? full.map((s) => ({ id: s.id, at: new Date(s.takenOn).getTime(), v: s.total, label: s.kind }))
      : estPts;
  const src =
    tab === "teacher"
      ? me
      : est.status === "loading" || tests.status === "loading"
        ? { status: "loading" as const }
        : est;
  // Teacher scores follow the sections the newest score covers: a single section is out of 800, both sections out of 1600.
  // Estimated totals only exist when both sections were taken, so they are out of 1600.
  const scale = tab === "teacher" && group !== "both" ? 800 : 1600;
  const scaleText = scale === 800 ? c.outOf800 : c.outOf1600;
  const sectionOnly =
    tab === "estimate" && (est.data ?? []).some((e) => e.total == null && e.sections.some((x) => x.scaled != null));
  const last = pts[pts.length - 1],
    prev = pts[pts.length - 2];
  const delta = last && prev ? last.v - prev.v : null;
  const tabId = "sd-score";
  return (
    <Card
      id={tabId}
      title={c.scoreTitle}
      className="sd-score"
      aside={
        <div className="sd-seg" role="tablist" aria-label={c.scoreTitle}>
          {(["teacher", "estimate"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "on" : ""}
              onClick={() => setTab(k)}
            >
              {k === "teacher" ? c.tabTeacher : c.tabEstimate}
            </button>
          ))}
        </div>
      }
    >
      {src.status === "loading" ? (
        <div className="sd-score-body" aria-hidden>
          <Skeleton w="7rem" h="3rem" />
          <Skeleton h="10rem" r="12px" />
        </div>
      ) : src.status === "error" ? (
        <ErrorState compact text={c.errorDash} onRetry={tab === "teacher" ? retryMe : retryEst} retryLabel={c.retry} />
      ) : pts.length === 0 ? (
        <EmptyState compact title={tab === "teacher" ? c.scoreNone : c.estimateNone} />
      ) : (
        <>
          <div className="sd-score-body">
            <div className="sd-latest">
              <small>
                {c.latest} · {tab === "teacher" ? (group === "both" ? c.fullSat : groupLabel) : c.fullSat}
              </small>
              <div className="sd-big">
                <strong>{last.v}</strong>
                <i>{scaleText}</i>
              </div>
              <span>{fullDate(last.at, loc)}</span>
              {delta != null && delta !== 0 && (
                <StatusLabel tone={delta > 0 ? "correct" : "incorrect"}>
                  {delta > 0 ? "+" : "−"}
                  {Math.abs(delta)} {c.sincePrev}
                </StatusLabel>
              )}
            </div>
            <Chart
              pts={pts}
              loc={loc}
              cap={scale}
              label={fmt(c.scoreSummary, {
                first: pts[0].v,
                d1: fullDate(pts[0].at, loc) || "—",
                last: last.v,
                d2: fullDate(last.at, loc) || "—",
              })}
            />
          </div>
          <p className="sd-note">{tab === "teacher" ? c.scaleNoteTeacher : c.estimateNote}</p>
          {tab === "teacher" && skipped > 0 && <p className="sd-note">{c.notComparable}</p>}
          {sectionOnly && <p className="sd-note">{c.estimateSectionOnly}</p>}
        </>
      )}
      {pts.length === 0 && sectionOnly && src.status === "ok" && <p className="sd-note">{c.estimateSectionOnly}</p>}
      {tab === "teacher" && me.status === "ok" && scores.length > 0 && (
        <div className="sd-history">
          <div className="sd-history-bar">
            <Button kind="secondary" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? c.hideAll : fmt(c.showAll, { n: scores.length })}
            </Button>
            <Button kind="ghost" size="sm" onClick={() => go("account")}>
              {c.openAccount}
            </Button>
          </div>
          {all && (
            <table className="sd-table">
              <thead>
                <tr>
                  <th scope="col">{c.dateCol}</th>
                  <th scope="col">{c.mathOnly}</th>
                  <th scope="col">{c.rwOnly}</th>
                  <th scope="col">{c.totalCol}</th>
                </tr>
              </thead>
              <tbody>
                {[...scores].reverse().map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      {fullDate(s.takenOn, loc)}
                      <small>{tr(KIND[s.kind] ?? s.kind)}</small>
                    </th>
                    <td>{s.math ?? "—"}</td>
                    <td>{s.rw ?? "—"}</td>
                    <td>
                      <b>{s.total}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Card>
  );
}
const KIND: Record<string, string> = {
  OFFICIAL: "SAT-style",
  PRACTICE: "Practice test",
  DIAGNOSTIC: "Diagnostic",
  OTHER: "Other",
};

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setW(Math.round(el.getBoundingClientRect().width));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A plain line chart drawn at the real pixel width, so text stays 12px on a 320px phone. Points are real, dated results only. */
function Chart({
  pts,
  loc,
  label,
  cap,
}: {
  pts: { id: number; at: number; v: number }[];
  loc: string;
  label: string;
  cap: number;
}) {
  const [ref, w] = useWidth();
  const H = w > 0 && w < 480 ? 132 : 176,
    PL = 34,
    PR = 16,
    PT = 24,
    PB = 28;
  const lo = Math.min(...pts.map((p) => p.v)),
    hi = Math.max(...pts.map((p) => p.v));
  const step = hi - lo > 400 ? 200 : 100;
  // the axis never runs past the real scale (800 for one section, 1600 for a total)
  const floor = cap === 1600 ? 400 : 200;
  const min = Math.min(cap - step, Math.max(floor, Math.floor((lo - 30) / step) * step)),
    max = Math.min(cap, Math.max(min + step, Math.ceil((hi + 30) / step) * step));
  const iw = Math.max(40, w - PL - PR);
  const x = (i: number) => (pts.length === 1 ? PL + iw / 2 : PL + (i * iw) / (pts.length - 1));
  const y = (v: number) => PT + (1 - (v - min) / (max - min)) * (H - PT - PB);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const ticks = [min, (min + max) / 2, max];
  const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(iw / 78))));
  return (
    <div className="sd-chart" ref={ref}>
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={label}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PL} x2={w - PR} y1={y(v)} y2={y(v)} className="grid" />
              <text x={PL - 6} y={y(v) + 4} textAnchor="end" className="ax">
                {Math.round(v)}
              </text>
            </g>
          ))}
          {pts.length > 1 && <path d={d} className="line" />}
          {pts.map((p, i) => {
            const isLast = i === pts.length - 1;
            const showX = isLast || (i % every === 0 && pts.length - 1 - i >= every);
            return (
              <g key={p.id}>
                <circle cx={x(i)} cy={y(p.v)} r={isLast ? 6 : 4.5} className={isLast ? "dot last" : "dot"} />
                {(isLast || pts.length <= 4) && (
                  <text x={x(i)} y={y(p.v) - 11} textAnchor="middle" className="val">
                    {p.v}
                  </text>
                )}
                {showX && (
                  <text
                    x={x(i)}
                    y={H - 7}
                    textAnchor={pts.length === 1 ? "middle" : i === 0 ? "start" : isLast ? "end" : "middle"}
                    className="ax"
                  >
                    {shortDate(p.at, loc)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/* ---------- skills ---------- */

function SkillsCard({ c, s, go }: { c: Copy; s: Summary; go: Go }) {
  const eligible = (s.skills ?? s.weakest).filter((k) => k.attempted >= EVIDENCE);
  const acc = (k: Skill) => k.firstTryCorrect / k.attempted;
  const weak = [...s.weakest].filter((k) => k.attempted >= EVIDENCE).sort((a, b) => acc(a) - acc(b));
  const strong = eligible
    .filter((k) => !weak.some((w) => w.skill === k.skill) && acc(k) >= 0.75)
    .sort((a, b) => acc(b) - acc(a))
    .slice(0, 3);
  const row = (k: Skill, tone: "weak" | "strong") => (
    <li key={k.skill}>
      <button className="sd-row" onClick={() => go("qbank", { skills: [k.skill] })}>
        <span className="sd-row-main">
          <strong>{k.skill}</strong>
          <small>
            {fmt(c.firstTry, { pct: pct(k.firstTryCorrect, k.attempted), a: k.firstTryCorrect, b: k.attempted })}
          </small>
        </span>
        <ProgressBar
          className="sd-row-bar"
          value={pct(k.firstTryCorrect, k.attempted)}
          label={k.skill}
          tone={tone === "strong" ? "correct" : "gold"}
        />
        <span aria-hidden className="sd-chev">
          →
        </span>
      </button>
    </li>
  );
  const shortcuts = (s.wrong > 0 || s.saved > 0) && (
    <div className="sd-shortcuts">
      {s.wrong > 0 && (
        <Button kind="secondary" size="sm" onClick={() => go("qbank", { status: ["WRONG"] })}>
          {c.retryMissed} · {s.wrong}
        </Button>
      )}
      {s.saved > 0 && (
        <Button kind="secondary" size="sm" onClick={() => go("qbank", { status: ["SAVED"] })}>
          {c.savedQ} · {s.saved}
        </Button>
      )}
    </div>
  );
  return (
    <Card id="sd-skills" title={c.skillsTitle} className="sd-skillscard">
      {shortcuts}
      {weak.length + strong.length === 0 ? (
        <EmptyState
          compact
          title={s.attempted ? fmt(c.evidence, { n: EVIDENCE }) : c.skillsNone}
          action={s.attempted ? undefined : { label: c.actStartCta, run: () => go("qbank") }}
        />
      ) : (
        <div className="sd-skills">
          {weak.length > 0 && (
            <div>
              <h3>{c.needsWork}</h3>
              <ul>{weak.map((k) => row(k, "weak"))}</ul>
            </div>
          )}
          {strong.length > 0 && (
            <div>
              <h3>{c.goingWell}</h3>
              <ul>{strong.map((k) => row(k, "strong"))}</ul>
            </div>
          )}
        </div>
      )}
      {weak.length + strong.length > 0 && <p className="sd-note">{c.skillsObserved}</p>}
    </Card>
  );
}

/* ---------- learning activity ---------- */

function ActivityCard({ c, s, rel }: { c: Copy; s: Summary; rel: (v?: string | null) => string }) {
  return (
    <Card id="sd-activity" title={c.actTitle} className="sd-activity">
      <dl>
        <div>
          <dt>{c.questions}</dt>
          <dd>
            <strong>{s.attempted}</strong>
            <small>{fmt(c.questionsOf, { total: s.total })}</small>
          </dd>
        </div>
        <div>
          <dt>{c.accuracy}</dt>
          <dd>
            <strong>{s.attempted ? `${pct(s.firstTryCorrect, s.attempted)}%` : "—"}</strong>
            <small>{s.attempted ? fmt(c.accuracyOf, { a: s.firstTryCorrect, b: s.attempted }) : c.accuracyNone}</small>
          </dd>
        </div>
        <div>
          <dt>{c.time}</dt>
          <dd>
            <strong>{s.seconds ? clockText(s.seconds) : "—"}</strong>
            <small>{s.seconds ? c.inBank : c.timeNone}</small>
          </dd>
        </div>
      </dl>
      {s.lastActivity && <p className="sd-note">{fmt(c.lastPractised, { ago: rel(s.lastActivity) })}</p>}
    </Card>
  );
}

/* ---------- recent assessments ---------- */

function RecentCard({
  c,
  loc,
  tests,
  est,
  go,
  retry,
}: {
  c: Copy;
  loc: string;
  tests: Source<Test[]>;
  est: Source<Est[]>;
  go: Go;
  retry: () => void;
}) {
  const rows = (tests.data ?? [])
    .flatMap((t) => t.attempts.filter((a) => a.status !== "ABANDONED").map((a) => ({ a, t })))
    .sort((x, y) => (y.a.finishedAt ?? y.a.startedAt ?? 0) - (x.a.finishedAt ?? x.a.startedAt ?? 0))
    .slice(0, 4);
  return (
    <Card id="sd-recent" title={c.recent} className="sd-recentcard">
      {tests.status === "loading" ? (
        <RowSkeleton rows={2} />
      ) : tests.status === "error" ? (
        <ErrorState compact text={c.errorDash} onRetry={retry} retryLabel={c.retry} />
      ) : rows.length === 0 ? (
        <EmptyState compact title={c.recentNone} action={{ label: c.openTests, run: () => go("practice") }} />
      ) : (
        <ul className="sd-list">
          {rows.map(({ a, t }) => {
            const e = est.data?.find((x) => x.attempt.id === a.id);
            const raw = e?.sections.reduce((n, x) => ({ a: n.a + x.correct, b: n.b + x.total }), { a: 0, b: 0 });
            return (
              <li key={a.id}>
                <button
                  className="sd-row"
                  onClick={() =>
                    a.status === "COMPLETED" ? go("practice", { id: a.id, tab: "result" }) : go("practice")
                  }
                >
                  <span className="sd-row-main">
                    <strong>{t.name}</strong>
                    <small>
                      {[
                        fullDate(a.finishedAt ?? a.startedAt ?? 0, loc),
                        e && e.total == null && e.sections.length === 1 && e.sections[0].scaled != null
                          ? fmt(c.sectionEstNote, {
                              section: e.sections[0].sectionName,
                              score: span(e.sections[0].low, e.sections[0].high, e.sections[0].scaled),
                            })
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <span className="sd-row-end">
                    {a.status === "IN_PROGRESS" ? (
                      <StatusLabel tone="gold">{c.inProgress}</StatusLabel>
                    ) : e && e.total != null ? (
                      <StatusLabel tone="neutral">
                        {c.estTotal}: {e.totalRange}
                      </StatusLabel>
                    ) : raw && raw.b > 0 ? (
                      <StatusLabel tone="neutral">{fmt(c.correctOf, { a: raw.a, b: raw.b })}</StatusLabel>
                    ) : (
                      <StatusLabel tone="correct">{c.finished}</StatusLabel>
                    )}
                  </span>
                  <span aria-hidden className="sd-chev">
                    →
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ---------- assignments, teacher, books, leaderboard ---------- */

function AssignCard({ c, loc, hw, go, retry }: { c: Copy; loc: string; hw: Source<Hw[]>; go: Go; retry: () => void }) {
  const open = byDue((hw.data ?? []).filter((x) => !x.done));
  return (
    <Card
      id="sd-assign"
      className="sd-assigncard"
      title={c.upcoming}
      aside={
        hw.status === "ok" && open.length > 0 ? (
          <span className="sd-count">{fmt(c.upcomingOpen, { n: open.length })}</span>
        ) : null
      }
    >
      {hw.status === "loading" ? (
        <RowSkeleton rows={2} />
      ) : hw.status === "error" ? (
        <ErrorState compact text={c.errorDash} onRetry={retry} retryLabel={c.retry} />
      ) : open.length === 0 ? (
        <EmptyState compact title={c.noOpen} />
      ) : (
        <ul className="sd-list">
          {open.slice(0, 3).map((a) => {
            const d = a.due ? dayDiff(a.due) : null;
            const when = a.due ? shortDate(a.due, loc) : "";
            return (
              <li key={a.id}>
                <button className="sd-row" onClick={() => go("assignments")}>
                  <span className="sd-row-main">
                    <strong>{a.title}</strong>
                    <small>{a.teacher ?? ""}</small>
                  </span>
                  <span className="sd-row-end">
                    {d != null && d < 0 ? (
                      <StatusLabel tone="incorrect">{fmt(c.overdue, { when })}</StatusLabel>
                    ) : d != null && d <= 2 ? (
                      <StatusLabel tone="warning">{fmt(c.due, { when })}</StatusLabel>
                    ) : d != null ? (
                      <StatusLabel>{fmt(c.due, { when })}</StatusLabel>
                    ) : (
                      <StatusLabel>{c.noDue}</StatusLabel>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hw.status === "ok" && (
        <Button kind="secondary" size="sm" onClick={() => go("assignments")}>
          {c.allAssignments}
        </Button>
      )}
    </Card>
  );
}

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();

function TeacherCard({ c, me, go, retry }: { c: Copy; me: Source<Me>; go: Go; retry: () => void }) {
  const list = me.data?.teachers ?? [];
  return (
    <Card id="sd-teacher" title={list.length > 1 ? c.teachers : c.teacher} className="sd-teacher">
      {me.status === "loading" ? (
        <RowSkeleton rows={1} />
      ) : me.status === "error" ? (
        <ErrorState compact text={c.errorDash} onRetry={retry} retryLabel={c.retry} />
      ) : list.length === 0 ? (
        <EmptyState compact title={c.noTeacher} />
      ) : (
        <ul className="sd-list">
          {list.slice(0, 3).map((t) => (
            <li key={t.id} className="sd-t">
              <span className="sd-av" aria-hidden>
                {initials(t.name)}
              </span>
              <b>{t.name}</b>
              <Button
                kind="secondary"
                size="sm"
                aria-label={fmt(c.messageTo, { name: t.name })}
                onClick={() => go("inbox", { id: t.id })}
              >
                {c.message}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BooksCard({ c, books, go, retry }: { c: Copy; books: Source<Book[]>; go: Go; retry: () => void }) {
  const list = [...(books.data ?? [])]
    .sort((a, b) => (b.lastReadAt || "").localeCompare(a.lastReadAt || ""))
    .slice(0, 3);
  return (
    <Card id="sd-books" title={c.studyTitle} className="sd-bookscard">
      {books.status === "loading" ? (
        <RowSkeleton rows={2} />
      ) : books.status === "error" ? (
        <ErrorState compact text={c.errorDash} onRetry={retry} retryLabel={c.retry} />
      ) : (
        <ul className="sd-list">
          {list.map((b) => (
            <li key={b.id}>
              <button className="sd-row" onClick={() => go("books", { id: b.id })}>
                <span className="sd-row-main">
                  <strong>{b.title}</strong>
                  <small>{pageText(c, b)}</small>
                </span>
                <span aria-hidden className="sd-chev">
                  →
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The leaderboard is a side feature: collapsed by default and only loaded when opened. Names come from the server as it already sends them. */
function BoardCard({ c, token }: { c: Copy; token: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="sd-card sd-board" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{c.leaderboard}</summary>
      {open && <Leaderboard token={token} limit={5} title={c.leaderboard} />}
    </details>
  );
}

/* ---------- loading skeleton ---------- */

function DashboardSkeleton({ c, hello, loc }: { c: Copy; hello: string; loc: string }) {
  return (
    <div className="sd" lang={loc}>
      <h1 className="sd-hello">{hello}</h1>
      <LoadingRegion label={c.loadingDash}>
        <div className="sd-hero sd-hero-skel" aria-hidden>
          <Skeleton w="30%" h="0.75rem" />
          <Skeleton w="60%" h="1.75rem" />
          <Skeleton w="80%" h="1rem" />
        </div>
        <div className="sd-body" aria-hidden>
          <div className="sd-main">
            <section className="sd-card">
              <Skeleton w="40%" h="1.25rem" />
              <Skeleton h="9rem" r="12px" />
            </section>
            <section className="sd-card">
              <Skeleton w="30%" h="1.25rem" />
              <RowSkeleton rows={3} />
            </section>
          </div>
          <div className="sd-side">
            <section className="sd-card">
              <Skeleton w="50%" h="1.25rem" />
              <RowSkeleton rows={3} />
            </section>
            <section className="sd-card">
              <Skeleton w="40%" h="1.25rem" />
              <RowSkeleton rows={1} />
            </section>
          </div>
        </div>
      </LoadingRegion>
    </div>
  );
}
