"use client";
import UsageStats from "./UsageStats";
import { useCallback, useEffect, useMemo, useState } from "react";
import "../tests/tests.css";
import "./qbank.css";
import { API } from "../config";
import Practice, { type Session } from "./Practice";
import AccessRequests from "./AccessRequests";
import BankCards, { type Bank } from "./BankCards";
import { api as accApi, Modal } from "../account/lib";
import AddQuestion from "./AddQuestion";
import KeyEditor from "../shared/KeyEditor";
import { QReview } from "../shared/QContent";
import {
  type Taxonomy,
  type Summary,
  type Launch,
  type QItem,
  type Filters,
  type SectionNode,
  auth,
  jsonHeaders,
  pct,
  fmt,
  fmtLong,
  fetchQuestions,
  pausedText,
} from "./types";

import BackLayer from "../shared/BackLayer";
type UserInfo = { id: number; name: string; roles: string[] };
type Mode =
  | { kind: "browse" }
  | { kind: "practice"; launch: Launch; queue: QItem[]; start: number }
  | { kind: "summary"; launch: Launch; queue: QItem[]; sessions: Session[] };
const DIFFS = ["Easy", "Medium", "Hard"];
const STATUS: [string, string][] = [
  ["", "All questions"],
  ["NEW", "New"],
  ["WRONG", "To retry"],
  ["RIGHT", "Answered right"],
  ["SAVED", "Saved"],
];

export default function QBank({
  token,
  user,
  auto,
  onAuto,
}: {
  token: string;
  user: UserInfo;
  auto?: { skills?: string[]; status?: string[]; tab?: string } | null;
  onAuto?: () => void;
}) {
  const isStudent = user.roles.includes("STUDENT");
  const [tab, setTab] = useState<"practice" | "progress" | "reports" | "notebook" | "requests" | "usage">("practice"),
    [pending, setPending] = useState(0);
  const [mode, setMode] = useState<Mode>({ kind: "browse" });
  const [tax, setTax] = useState<Taxonomy | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [section, setSection] = useState("MATH");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<Filters>({ difficulty: [], status: [], random: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [banks, setBanks] = useState<Bank[] | null>(null),
    [bank, setBank] = useState<number | null>(null);
  const loadBanks = useCallback(async () => {
    try {
      const list = await accApi<Bank[]>(token, "/qb/banks");
      setBanks(list);
      const open = list.filter((b) => b.access === undefined || b.access === "APPROVED");
      const saved = Number(localStorage.getItem("qb-bank"));
      setBank((cur) =>
        cur && open.some((b) => b.id === cur) ? cur : open.some((b) => b.id === saved) ? saved : (open[0]?.id ?? null),
      );
    } catch (e) {
      setBanks([]);
      setError(e instanceof Error ? e.message : "Could not load the question banks.");
    }
  }, [token]);
  useEffect(() => {
    loadBanks();
  }, [loadBanks]);
  // A teacher approves access while the student has the app open: pick it up when they come back to the tab, and
  // check every 15 seconds while a request is waiting, so nobody has to reload to see the unlocked bank.
  const waiting = !!banks?.some((b) => b.access === "PENDING");
  useEffect(() => {
    const again = () => {
      if (!document.hidden) loadBanks();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    const iv = waiting ? setInterval(again, 15000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      if (iv) clearInterval(iv);
    };
  }, [loadBanks, waiting]);
  const loadPending = useCallback(() => {
    if (!isStudent)
      accApi<unknown[]>(token, "/access/requests")
        .then((r) => setPending(r.length))
        .catch(() => {});
  }, [token, isStudent]);
  useEffect(() => {
    loadPending();
  }, [loadPending, tab]);
  const pickBank = (id: number) => {
    setBank(id);
    setPicked(new Set());
    localStorage.setItem("qb-bank", String(id));
  };

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      filters.difficulty.forEach((d) => p.append("difficulty", d));
      if (bank) p.set("bank", String(bank));
      const [t, s] = await Promise.all([
        fetch(`${API}/qb/taxonomy?${p}`, { headers: auth(token) }),
        fetch(`${API}/qb/me/summary${bank ? `?bank=${bank}` : ""}`, { headers: auth(token) }),
      ]);
      if (!t.ok || !s.ok) throw new Error(await pausedText(t.ok ? s : t, ""));
      setTax(await t.json());
      setSummary(await s.json());
      setError("");
    } catch (e) {
      setError(
        e instanceof Error && e.message ? e.message : "Could not load the Question Bank. Is the server running?",
      );
    }
  }, [token, filters.difficulty, bank]);
  useEffect(() => {
    if (mode.kind === "browse" && (bank !== null || banks !== null)) load();
  }, [load, mode.kind, banks]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(l0: Launch, startAt?: number) {
    const l: Launch = { ...l0, bank: l0.bank ?? bank ?? undefined };
    setBusy(true);
    setError("");
    try {
      const queue = await fetchQuestions(token, l);
      if (!queue.length) {
        setError("No questions match these filters. Try removing a filter.");
        setBusy(false);
        return;
      }
      setMode({
        kind: "practice",
        launch: l,
        queue,
        start:
          startAt ??
          Math.max(
            0,
            queue.findIndex((q) => q.attempts === 0),
          ),
      });
    } catch {
      setError("Could not start the session.");
    }
    setBusy(false);
  }
  useEffect(() => {
    if (auto?.tab) {
      setTab(auto.tab as "practice" | "progress" | "reports" | "requests");
      onAuto?.();
    }
  }, [auto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (auto && !auto.tab && tax) {
      onAuto?.();
      start({
        skills: auto.skills ?? [],
        filters: { ...filters, status: auto.status ?? [] },
        title: auto.status?.includes("SAVED")
          ? "Saved questions"
          : auto.status?.includes("WRONG")
            ? "Questions to retry"
            : (auto.skills?.[0] ?? "Practice"),
      });
    }
  }, [auto, tax]); // eslint-disable-line react-hooks/exhaustive-deps

  const sec: SectionNode | undefined = tax?.sections.find((s) => s.key === section);
  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  const toggleDomain = (skills: string[]) =>
    setPicked((p) => {
      const n = new Set(p),
        all = skills.every((s) => n.has(s));
      skills.forEach((s) => (all ? n.delete(s) : n.add(s)));
      return n;
    });
  const selectedTotal = useMemo(() => {
    let t = 0;
    tax?.sections.forEach((s) =>
      s.domains.forEach((d) =>
        d.skills.forEach((k) => {
          if (picked.has(k.name)) t += k.total;
        }),
      ),
    );
    return t;
  }, [tax, picked]);
  const toggleDiff = (d: string) =>
    setFilters((f) => ({
      ...f,
      difficulty: f.difficulty.includes(d) ? f.difficulty.filter((x) => x !== d) : [...f.difficulty, d],
    }));
  const anyFilter = filters.difficulty.length > 0 || filters.status.length > 0;

  if (mode.kind === "practice") {
    return (
      <>
        <BackLayer onBack={() => setMode({ kind: "browse" })} />
        <Practice
          token={token}
          isAdmin={user.roles.includes("ADMIN")}
          launch={mode.launch}
          queue={mode.queue}
          startIndex={mode.start}
          onExit={() => setMode({ kind: "browse" })}
          onFinish={(sessions) => setMode({ kind: "summary", launch: mode.launch, queue: mode.queue, sessions })}
        />
      </>
    );
  }
  if (mode.kind === "summary") {
    return (
      <>
        <BackLayer onBack={() => setMode({ kind: "browse" })} />
        <SessionSummary
          sessions={mode.sessions}
          queue={mode.queue}
          onAgain={() => start(mode.launch)}
          onReview={(i) => start(mode.launch, i)}
          onExit={() => setMode({ kind: "browse" })}
        />
      </>
    );
  }

  return (
    <div className="page qb-page">
      <div className="page-title">
        <div>
          <h1>Question Bank</h1>
          <p>
            {isStudent
              ? "Practice by topic. Check each answer, learn from the explanation, and watch your accuracy grow."
              : "Practice questions by topic, and see how your students are doing."}
          </p>
        </div>
      </div>
      <div className="qb-tabs" role="tablist">
        {(isStudent
          ? ([
              ["practice", "Practice"],
              ["notebook", "Error notebook"],
            ] as const)
          : ([
              ["practice", "Practice"],
              ["progress", "Student progress"],
              ["usage", "Books & recordings"],
              ["reports", "Reported questions"],
              ["requests", "Access requests"],
            ] as const)
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "on" : ""}
            onClick={() => setTab(k)}
          >
            {l}
            {k === "requests" && pending > 0 && <span className="qb-badge">{pending}</span>}
          </button>
        ))}
      </div>
      {banks && banks.length > 0 && (
        <BankCards
          token={token}
          banks={banks}
          active={bank}
          onPick={pickBank}
          student={isStudent}
          admin={user.roles.includes("ADMIN")}
          onChanged={() => {
            loadBanks();
            load();
          }}
        />
      )}
      {error && <div className="bb-banner-error">{error}</div>}
      {tab === "notebook" && isStudent && (
        <Notebook
          token={token}
          bank={bank}
          onPractice={(ids, title) =>
            start({ skills: [], filters: { ...filters, status: [], difficulty: [], random: false }, title, ids })
          }
        />
      )}
      {tab === "progress" && !isStudent && <StudentProgress token={token} bank={bank} />}
      {tab === "usage" && !isStudent && <UsageStats token={token} />}
      {tab === "requests" && !isStudent && (
        <AccessRequests token={token} onChanged={loadPending} isAdmin={user.roles.includes("ADMIN")} />
      )}
      {tab === "reports" && !isStudent && <Reports token={token} isAdmin={user.roles.includes("ADMIN")} />}
      {tab === "practice" && isStudent && bank === null && banks !== null && (
        <div className="qb-locked-hint">
          Pick a question bank above and ask your teacher to open it. You will get a notification when it is approved.
        </div>
      )}
      {tab === "practice" && !(isStudent && bank === null) && (
        <>
          {summary && (summary.saved > 0 || summary.wrong > 0 || summary.weakest.length > 0) && (
            <section className="qb-shortcuts" aria-label="Quick practice">
              {summary.wrong > 0 && (
                <button
                  onClick={() =>
                    start({ skills: [], filters: { ...filters, status: ["WRONG"] }, title: "Questions to retry" })
                  }
                >
                  <b>{summary.wrong}</b>
                  <span>
                    To retry<small>Questions you haven’t solved yet</small>
                  </span>
                </button>
              )}
              {summary.saved > 0 && (
                <button
                  onClick={() =>
                    start({ skills: [], filters: { ...filters, status: ["SAVED"] }, title: "Saved questions" })
                  }
                >
                  <b>{summary.saved}</b>
                  <span>
                    Saved<small>Marked for review</small>
                  </span>
                </button>
              )}
              {summary.weakest[0] && (
                <button
                  onClick={() =>
                    start({ skills: [summary.weakest[0].skill], filters, title: summary.weakest[0].skill })
                  }
                >
                  <b>{pct(summary.weakest[0].firstTryCorrect, summary.weakest[0].attempted)}%</b>
                  <span>
                    Focus next<small>{summary.weakest[0].skill}</small>
                  </span>
                </button>
              )}
            </section>
          )}
          <div className="qb-sections" role="tablist" aria-label="Section">
            {tax?.sections.map((s) => (
              <button
                key={s.key}
                role="tab"
                aria-selected={section === s.key}
                className={section === s.key ? "on" : ""}
                onClick={() => setSection(s.key)}
              >
                <strong>{s.name}</strong>
                <span>{s.total ? `${s.solved} of ${s.total} solved` : "Coming soon"}</span>
                <div className="tp-bar">
                  <i style={{ width: `${pct(s.solved, s.total)}%` }} />
                </div>
              </button>
            ))}
          </div>
          <div className="qb-filters">
            <span className="qb-flabel">Difficulty</span>
            <div className="qb-chips" role="group" aria-label="Difficulty">
              {DIFFS.map((d) => (
                <button
                  key={d}
                  className={filters.difficulty.includes(d) ? "on" : ""}
                  onClick={() => toggleDiff(d)}
                  aria-pressed={filters.difficulty.includes(d)}
                >
                  {d}
                </button>
              ))}
            </div>
            <label>
              Status
              <select
                value={filters.status[0] ?? ""}
                onChange={(e) => setFilters({ ...filters, status: e.target.value ? [e.target.value] : [] })}
              >
                {STATUS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="qb-switch">
              <input
                type="checkbox"
                checked={filters.random}
                onChange={(e) => setFilters({ ...filters, random: e.target.checked })}
              />
              <span>Randomize</span>
            </label>
            {anyFilter && (
              <button className="qb-clear" onClick={() => setFilters({ ...filters, difficulty: [], status: [] })}>
                Clear filters
              </button>
            )}
          </div>
          {sec && sec.total === 0 && (
            <div className="qb-soon">There are no {sec.name} questions yet. Your teacher will add them soon.</div>
          )}
          {sec &&
            (() => {
              const every = sec.domains.flatMap((d) => d.skills.filter((k) => k.total > 0).map((k) => k.name)),
                allSel = every.length > 0 && every.every((n) => picked.has(n));
              return every.length > 1 ? (
                <div className="qb-selectall">
                  <label className="qb-check">
                    <input
                      type="checkbox"
                      checked={allSel}
                      onChange={() =>
                        setPicked(
                          allSel
                            ? new Set([...picked].filter((n) => !every.includes(n)))
                            : new Set([...picked, ...every]),
                        )
                      }
                      aria-label="Select all topics"
                    />
                    <span />
                  </label>
                  <b>Select all topics</b>
                  <small>{every.length} topics</small>
                </div>
              ) : null;
            })()}
          {sec?.domains.map((d) => {
            const names = d.skills.filter((k) => k.total > 0).map((k) => k.name),
              allOn = names.length > 0 && names.every((n) => picked.has(n));
            return (
              <section className="qb-domain" key={d.name}>
                <header>
                  <label className="qb-check">
                    <input
                      type="checkbox"
                      disabled={!names.length}
                      checked={allOn}
                      onChange={() => toggleDomain(names)}
                      aria-label={`Select all ${d.name}`}
                    />
                    <span />
                  </label>
                  <h2>{d.name}</h2>
                  <small>{d.total ? `${d.solved} / ${d.total} solved` : "No questions yet"}</small>
                </header>
                {d.skills.map((k) => (
                  <div className={`qb-skill ${k.total ? "" : "empty"}`} key={k.name}>
                    <label className="qb-check">
                      <input
                        type="checkbox"
                        disabled={!k.total}
                        checked={picked.has(k.name)}
                        onChange={() => toggle(k.name)}
                        aria-label={k.name}
                      />
                      <span />
                    </label>
                    <button
                      className="qb-skill-name"
                      disabled={!k.total || busy}
                      onClick={() => start({ skills: [k.name], filters, title: k.name })}
                    >
                      {k.name}
                    </button>
                    <div className="tp-bar">
                      <i style={{ width: `${pct(k.solved, k.total)}%` }} />
                    </div>
                    <span className="qb-count">
                      {k.solved}/{k.total}
                    </span>
                    <span
                      className={`qb-acc ${k.attempted >= 1 ? (pct(k.firstTryCorrect, k.attempted) >= 70 ? "good" : pct(k.firstTryCorrect, k.attempted) >= 40 ? "mid" : "low") : ""}`}
                      title="Answered correctly on the first try"
                    >
                      {k.attempted ? `${pct(k.firstTryCorrect, k.attempted)}%` : "–"}
                    </span>
                  </div>
                ))}
              </section>
            );
          })}
          {picked.size > 0 && (
            <div className="qb-startbar" role="region" aria-label="Start practice">
              <span>
                <b>{picked.size}</b> topic{picked.size === 1 ? "" : "s"} · {selectedTotal} question
                {selectedTotal === 1 ? "" : "s"}
              </span>
              <button className="qb-clear dark" onClick={() => setPicked(new Set())}>
                Clear
              </button>
              <button
                className="qb-start"
                disabled={busy}
                onClick={() =>
                  start({
                    skills: [...picked],
                    filters,
                    title: picked.size === 1 ? [...picked][0] : `${picked.size} topics`,
                  })
                }
              >
                {busy ? "Starting…" : "Start"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SessionSummary({
  sessions,
  queue,
  onAgain,
  onReview,
  onExit,
}: {
  sessions: Session[];
  queue: QItem[];
  onAgain: () => void;
  onReview: (i: number) => void;
  onExit: () => void;
}) {
  const answered = sessions.length,
    first = sessions.filter((s) => s.firstTry).length,
    solved = sessions.filter((s) => s.solved).length;
  const secs = sessions.reduce((a, s) => a + s.seconds, 0);
  const skills = useMemo(() => {
    const m = new Map<string, { n: number; ok: number }>();
    sessions.forEach((s) => {
      const e = m.get(s.skill) || { n: 0, ok: 0 };
      e.n++;
      if (s.firstTry) e.ok++;
      m.set(s.skill, e);
    });
    return [...m.entries()].sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
  }, [sessions]);
  const unsolved = queue.findIndex((q) => sessions.some((s) => s.id === q.id && !s.solved));
  return (
    <div className="page qb-page qb-summary">
      <button className="back" onClick={onExit}>
        ← Question Bank
      </button>
      <div className="page-title">
        <div>
          <h1>Session complete</h1>
          <p>{answered ? "Here’s how this session went." : "You didn’t check any answers this time."}</p>
        </div>
        <div className="bb-summary-actions">
          {unsolved >= 0 && (
            <button className="secondary" onClick={() => onReview(unsolved)}>
              Retry unsolved
            </button>
          )}
          <button className="primary" onClick={onAgain}>
            Practice again
          </button>
        </div>
      </div>
      <div className="report-stats">
        <article>
          <small>FIRST-TRY ACCURACY</small>
          <strong>{answered ? `${pct(first, answered)}%` : "—"}</strong>
          <p>
            {first} of {answered} right on the first attempt
          </p>
        </article>
        <article>
          <small>SOLVED</small>
          <strong>
            {solved} / {queue.length}
          </strong>
          <p>questions in this session</p>
        </article>
        <article>
          <small>TIME</small>
          <strong>{secs ? fmtLong(secs) : "—"}</strong>
          <p>{answered ? `${fmt(Math.round(secs / answered))} per question` : "no answers checked"}</p>
        </article>
      </div>
      {skills.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>By topic</h2>
              <p>Weakest first</p>
            </div>
          </div>
          {skills.map(([name, v]) => (
            <div className="bb-domain" key={name}>
              <span>{name}</span>
              <div className="tp-bar">
                <i style={{ width: `${pct(v.ok, v.n)}%` }} />
              </div>
              <b>
                {v.ok} / {v.n}
              </b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function StudentProgress({ token, bank }: { token: string; bank: number | null }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    fetch(`${API}/qb/students${bank ? `?bank=${bank}` : ""}`, { headers: auth(token) })
      .then((r) => (r.ok ? r.json() : []))
      .then(setRows)
      .catch(() => setRows([]));
  }, [token, bank]);
  return (
    <section className="panel tp-results">
      <div className="panel-head">
        <div>
          <h2>Student progress</h2>
          <p>Question Bank activity per student</p>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Student</th>
            <th>Questions tried</th>
            <th>Solved</th>
            <th>First-try accuracy</th>
            <th>Time</th>
            <th>Last activity</th>
          </tr>
        </thead>
        <tbody>
          {rows === null ? (
            <tr>
              <td colSpan={6} className="tp-empty">
                Loading…
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.userId} className={r.studentStatus === "PASSIVE" ? "passive" : ""}>
                <td>
                  <b>{r.name}</b>
                  {r.studentStatus === "PASSIVE" && <span className="tp-pill">Archived</span>}
                  <small>{r.email}</small>
                </td>
                <td>{r.attempted}</td>
                <td>{r.solved}</td>
                <td>{r.attempted ? `${pct(r.firstTryCorrect, r.attempted)}%` : "—"}</td>
                <td>{r.seconds ? fmtLong(r.seconds) : "—"}</td>
                <td>{r.lastActivity ? new Date(r.lastActivity).toLocaleString() : "Never"}</td>
              </tr>
            ))
          )}
          {rows && !rows.length && (
            <tr>
              <td colSpan={6} className="tp-empty">
                No students yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

const WHY: Record<string, string> = {
  CONCEPT: "Didn’t know the concept",
  SLIP: "Knew it, slipped",
  MISREAD: "Misread the question",
  TIME: "Ran out of time",
};
/** The student's error notebook: wrong and marked questions of the selected bank, filterable, with a button to practise them. */
function Notebook({
  token,
  bank,
  onPractice,
}: {
  token: string;
  bank: number | null;
  onPractice: (ids: number[], title: string) => void;
}) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [view, setView] = useState<"all" | "retry" | "fixed" | "marked">("all"),
    [why, setWhy] = useState(""),
    [skill, setSkill] = useState("");
  useEffect(() => {
    setRows(null);
    fetch(`${API}/qb/notebook${bank ? `?bank=${bank}` : ""}`, { headers: auth(token) })
      .then((r) => (r.ok ? r.json() : []))
      .then(setRows)
      .catch(() => setRows([]));
  }, [token, bank]);
  const skills = useMemo(() => [...new Set((rows ?? []).map((r) => r.skill))].sort(), [rows]);
  const shown = (rows ?? []).filter(
    (r) =>
      (view === "all" ||
        (view === "retry" && !r.solved && r.wrongCount > 0) ||
        (view === "fixed" && r.solved && r.wrongCount > 0) ||
        (view === "marked" && r.saved)) &&
      (!why || r.mistake === why) &&
      (!skill || r.skill === skill),
  );
  const count = (f: (r: any) => boolean) => (rows ?? []).filter(f).length;
  return (
    <section className="panel qb-notebook">
      <div className="panel-head">
        <div>
          <h2>Error notebook</h2>
          <p>Every question you missed or marked, in one place. Fix them one by one and watch the list shrink.</p>
        </div>
        {shown.length > 0 && (
          <button
            className="primary"
            onClick={() =>
              onPractice(
                shown.map((r) => r.id),
                view === "retry" ? "Questions to retry" : "Error notebook",
              )
            }
          >
            Practise these {shown.length}
          </button>
        )}
      </div>
      <div className="qb-nb-filters">
        <div className="qb-chips" role="group" aria-label="Show">
          {(
            [
              ["all", `All (${rows?.length ?? 0})`],
              ["retry", `To retry (${count((r) => !r.solved && r.wrongCount > 0)})`],
              ["fixed", `Fixed (${count((r) => r.solved && r.wrongCount > 0)})`],
              ["marked", `Marked (${count((r) => r.saved)})`],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)} aria-pressed={view === k}>
              {l}
            </button>
          ))}
        </div>
        <label>
          Reason
          <select value={why} onChange={(e) => setWhy(e.target.value)}>
            <option value="">Any</option>
            {Object.entries(WHY).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Topic
          <select value={skill} onChange={(e) => setSkill(e.target.value)}>
            <option value="">All topics</option>
            {skills.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      {rows === null ? (
        <p className="tp-empty">Loading…</p>
      ) : !shown.length ? (
        <p className="tp-empty">
          {rows.length
            ? "Nothing matches these filters."
            : "Your notebook is empty. Questions you miss or mark will appear here."}
        </p>
      ) : (
        shown.map((r) => (
          <button
            className="qb-nb-row"
            key={r.id}
            onClick={() => onPractice([r.id], `Question ${r.ordinal}`)}
            title="Practise this question"
          >
            <div>
              <strong>Question {r.ordinal}</strong>
              <small>
                {r.skill} · {r.difficulty || "—"}
              </small>
            </div>
            <span className="qb-nb-tags">
              {r.solved ? <i className="ok">Fixed</i> : <i className="bad">To retry</i>}
              {r.saved && <i className="mark">Marked</i>}
              {r.mistake && <i>{WHY[r.mistake]}</i>}
            </span>
            <small>
              {r.wrongCount} wrong attempt{r.wrongCount === 1 ? "" : "s"}
            </small>
          </button>
        ))
      )}
    </section>
  );
}

function Reports({ token, isAdmin }: { token: string; isAdmin?: boolean }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [look, setLook] = useState<any | null>(null),
    [editing, setEditing] = useState<any | null>(null),
    [keyFor, setKeyFor] = useState<any | null>(null);
  const reload = useCallback(
    () =>
      fetch(`${API}/qb/reports?status=OPEN`, { headers: auth(token) })
        .then((r) => (r.ok ? r.json() : []))
        .then(setRows)
        .catch(() => setRows([])),
    [token],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  async function mark(id: number, status: string) {
    await fetch(`${API}/qb/reports/${id}`, {
      method: "PUT",
      headers: jsonHeaders(token),
      body: JSON.stringify({ status }),
    });
    reload();
  }
  const label: Record<string, string> = {
    WRONG_KEY: "Wrong answer key",
    TYPO: "Typo / wording",
    IMAGE: "Image problem",
    OTHER: "Other",
  };
  return (
    <section className="panel qb-reports">
      <div className="panel-head">
        <div>
          <h2>Reported questions</h2>
          <p>Open reports from students</p>
        </div>
      </div>
      {rows === null ? (
        <p className="tp-empty">Loading…</p>
      ) : !rows.length ? (
        <p className="tp-empty">No open reports. 🎉</p>
      ) : (
        rows.map((r) => (
          <div className="qb-report" key={r.id}>
            <div>
              <strong>
                <button className="qb-report-open" onClick={() => setLook(r)} title="Open this question">
                  Question {r.ordinal} · {r.skill}
                </button>
              </strong>
              <span className="tp-pill in_progress">{label[r.category] ?? r.category}</span>
              <p>{r.note || "No note."}</p>
              <small>
                {r.reporter} · {new Date(r.createdAt).toLocaleString()}
              </small>
            </div>
            <div className="qb-report-actions">
              <button className="secondary" onClick={() => setLook(r)}>
                Open question
              </button>
              {isAdmin && (
                <button className="secondary" onClick={() => setEditing(r)}>
                  Edit
                </button>
              )}
              {isAdmin && r.category === "WRONG_KEY" && (
                <button className="secondary" onClick={() => setKeyFor(r)}>
                  Fix answer key
                </button>
              )}
              <button className="secondary" onClick={() => mark(r.id, "DISMISSED")}>
                Dismiss
              </button>
              <button className="primary" onClick={() => mark(r.id, "RESOLVED")}>
                Mark fixed
              </button>
            </div>
          </div>
        ))
      )}
      {look && (
        <Modal title={`Question ${look.ordinal} · ${look.skill}`} onClose={() => setLook(null)} wide>
          <p className="ac-muted" style={{ marginTop: 0 }}>
            {label[look.category] ?? look.category}: {look.note || "no note"} · reported by {look.reporter}
          </p>
          <QReview token={token} questionId={look.questionId} fallback={<p className="ac-muted">Loading…</p>} />
          <div className="ac-actions">
            {isAdmin && (
              <button
                className="secondary"
                onClick={() => {
                  setEditing(look);
                  setLook(null);
                }}
              >
                Edit question
              </button>
            )}
            {isAdmin && (
              <button
                className="secondary"
                onClick={() => {
                  setKeyFor(look);
                  setLook(null);
                }}
              >
                Fix answer key
              </button>
            )}
            <button className="primary" onClick={() => setLook(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <AddQuestion
          token={token}
          questionId={editing.questionId}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {keyFor && (
        <KeyEditor
          token={token}
          questionId={keyFor.questionId}
          label={`Question ${keyFor.ordinal}`}
          onClose={() => setKeyFor(null)}
          onSaved={() => {
            setKeyFor(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

/** Teacher view: one student's Question Bank statistics (used in the student report). */
export function StudentQBStats({ token, email }: { token: string; email: string }) {
  const [data, setData] = useState<any | null | false>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list = await (await fetch(`${API}/qb/students`, { headers: auth(token) })).json();
        const me = list.find((s: any) => s.email.toLowerCase() === email.toLowerCase());
        if (!me) {
          if (live) setData(false);
          return;
        }
        const r = await fetch(`${API}/qb/students/${me.userId}/stats`, { headers: auth(token) });
        if (live) setData(r.ok ? await r.json() : false);
      } catch {
        if (live) setData(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [token, email]);
  if (data === null)
    return (
      <section className="panel sp-panel">
        <div className="panel-head">
          <div>
            <h2>Question Bank practice</h2>
          </div>
        </div>
        <p className="sp-empty">Loading…</p>
      </section>
    );
  if (data === false || !data.attempted)
    return (
      <section className="panel sp-panel">
        <div className="panel-head">
          <div>
            <h2>Question Bank practice</h2>
            <p>Per-topic accuracy, time and recent mistakes</p>
          </div>
        </div>
        <p className="sp-empty">
          {data === false ? "Could not load practice data." : "This student hasn’t practiced yet."}
        </p>
      </section>
    );
  const c = data.confidence || {};
  const rows = (data.skills || [])
    .filter((s: any) => s.attempted > 0)
    .sort((a: any, b: any) => a.firstTryCorrect / a.attempted - b.firstTryCorrect / b.attempted);
  return (
    <section className="panel sp-panel">
      <div className="panel-head">
        <div>
          <h2>Question Bank practice</h2>
          <p>Last active {data.lastActivity ? new Date(data.lastActivity).toLocaleDateString() : "never"}</p>
        </div>
      </div>
      <div className="qb-mini">
        <div>
          <b>{data.attempted}</b>
          <small>questions tried</small>
        </div>
        <div>
          <b>{pct(data.firstTryCorrect, data.attempted)}%</b>
          <small>first-try accuracy</small>
        </div>
        <div>
          <b>{data.solved}</b>
          <small>solved</small>
        </div>
        <div>
          <b>{fmtLong(data.seconds)}</b>
          <small>practice time</small>
        </div>
        <div>
          <b>{data.avgAttemptsPerQuestion ? data.avgAttemptsPerQuestion.toFixed(1) : "–"}</b>
          <small>attempts per question</small>
        </div>
      </div>
      <h3 className="qb-h3">
        Accuracy by topic <small>(weakest first)</small>
      </h3>
      {rows.map((s: any) => (
        <div className="bb-domain" key={s.skill}>
          <span>{s.skill}</span>
          <div className="tp-bar">
            <i style={{ width: `${pct(s.firstTryCorrect, s.attempted)}%` }} />
          </div>
          <b>
            {pct(s.firstTryCorrect, s.attempted)}% · {fmt(Math.round(s.seconds / Math.max(1, s.attempted)))}/q
          </b>
        </div>
      ))}
      <h3 className="qb-h3">
        Confidence <small>(first attempt)</small>
      </h3>
      <div className="qb-conf">
        <div>
          <b>{c.sureRight ?? 0}</b>
          <small>Sure and right</small>
        </div>
        <div className="bad">
          <b>{c.sureWrong ?? 0}</b>
          <small>Sure but wrong</small>
        </div>
        <div>
          <b>{c.unsureRight ?? 0}</b>
          <small>Unsure, lucky right</small>
        </div>
        <div>
          <b>{c.unsureWrong ?? 0}</b>
          <small>Unsure and wrong</small>
        </div>
      </div>
      {data.mistakes && Object.values<number>(data.mistakes).some((v) => v > 0) && (
        <>
          <h3 className="qb-h3">Why mistakes happen</h3>
          <div className="qb-why">
            {(
              [
                ["CONCEPT", "Didn’t know the concept"],
                ["SLIP", "Knew it, slipped"],
                ["MISREAD", "Misread the question"],
                ["TIME", "Ran out of time"],
              ] as const
            ).map(([k, l]) => (
              <div key={k}>
                <b>{data.mistakes[k] ?? 0}</b>
                <small>{l}</small>
              </div>
            ))}
          </div>
        </>
      )}
      {data.recentWrong?.length > 0 && (
        <>
          <h3 className="qb-h3">Recent mistakes</h3>
          {data.recentWrong.map((w: any, i: number) => (
            <div className="sp-row qb-wr" key={i}>
              <div>
                <strong>Question {w.ordinal}</strong>
                <small>{w.skill}</small>
              </div>
              <span>{w.difficulty || "—"}</span>
              <span>Answered “{w.answer}”</span>
              <small>
                attempt {w.attempt} · {new Date(w.at).toLocaleString()}
              </small>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
