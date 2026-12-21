"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import "../tests/tests.css";
import "../qbank/qbank.css";
import "./practice.css";
import { API } from "../config";
import KeyEditor from "../shared/KeyEditor";
import { QReview } from "../shared/QContent";
import Exam from "./Exam";
import { Asset, useAssets } from "../shared/assets";
import { Leaderboard } from "./Leaderboard";
import { AccessDialog } from "../shared/AccessRequest";
import { type Mod, type Results, type TestInfo, clock, hm } from "./types";

import BackLayer from "../shared/BackLayer";
import { arrowNav, useDialog } from "../shared/useDialog";
import AccessRequests from "../qbank/AccessRequests";
const H = (t: string) => ({ Authorization: `Bearer ${t}` });
const J = (t: string) => ({ ...H(t), "Content-Type": "application/json" });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
type UserInfo = { id: number; name: string; roles: string[] };
type View = { kind: "list" } | { kind: "exam"; id: number } | { kind: "results"; id: number; fresh?: boolean };
type Tab = "tests" | "attempts" | "access";
const PACKAGES = [
  { no: 1, name: "Package 1", about: "Full-length practice tests." },
  { no: 2, name: "Package 2", about: "Past exams, named by month and year." },
];
/** The part of the address after #/practice, so a refresh keeps the open tab or results page. */
const fromHash = () => location.hash.replace(/^#\/?/, "").split("/").slice(1);

export default function Practice({
  token,
  user,
  auto,
  onAuto,
}: {
  token: string;
  user: UserInfo;
  auto?: { id?: number; tab?: string } | null;
  onAuto?: () => void;
}) {
  const isStudent = user.roles.includes("STUDENT");
  const [view, setView] = useState<View>(() => {
    const [page, id] = fromHash();
    return page === "results" && Number(id) ? { kind: "results", id: Number(id) } : { kind: "list" };
  });
  const [tests, setTests] = useState<TestInfo[] | null>(null);
  const [pack, setPack] = useState(() => (localStorage.getItem("pt-package") === "2" ? 2 : 1));
  const pickPack = useCallback((no: number) => {
    setPack(no);
    localStorage.setItem("pt-package", String(no));
  }, []);
  const [tab, setTab] = useState<Tab>(() => {
    const [page] = fromHash();
    return !isStudent && (page === "attempts" || page === "access") ? page : "tests";
  });
  useEffect(() => {
    const write = () => {
      if (!location.hash.startsWith("#/practice")) return;
      const rest = view.kind === "results" ? `/results/${view.id}` : tab === "tests" ? "" : `/${tab}`;
      history.replaceState(history.state, "", `#/practice${rest}`);
    };
    write();
    window.addEventListener("popstate", write);
    return () => window.removeEventListener("popstate", write);
  }, [view, tab]);
  const [dialog, setDialog] = useState<TestInfo | null>(null),
    [ask, setAsk] = useState<TestInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/pt/tests`, { headers: H(token) });
      if (!r.ok) throw new Error();
      setTests(await r.json());
      setError("");
    } catch {
      setError("We couldn’t load the practice tests. Check your connection.");
      setTests([]);
    }
  }, [token]);
  useEffect(() => {
    if (view.kind === "list") load();
  }, [load, view.kind]);
  // Same as the question bank: an approval that happens while the app is open shows up without a reload.
  const waitingTest = !!tests?.some((t) => t.access === "PENDING");
  useEffect(() => {
    if (view.kind !== "list") return;
    const again = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    const iv = waitingTest ? setInterval(again, 15000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
      if (iv) clearInterval(iv);
    };
  }, [load, view.kind, waitingTest]);
  // deep link from a chat card: a test id opens its start dialog, an attempt id (tab "result") opens the results
  useEffect(() => {
    if (!auto?.id) return;
    if (auto.tab === "result") {
      setView({ kind: "results", id: auto.id });
      onAuto?.();
      return;
    }
    if (!tests) return;
    const t = tests.find((x) => x.id === auto.id);
    if (t) {
      pickPack(t.package);
      setDialog(t);
      onAuto?.();
    }
  }, [auto, tests]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(test: TestInfo, mode: "TIMED" | "UNTIMED", moduleIds: number[]) {
    setBusy(true);
    try {
      const r = await fetch(`${API}/pt/attempts`, {
        method: "POST",
        headers: J(token),
        body: JSON.stringify({ testId: test.id, mode, moduleIds }),
      });
      if (!r.ok) throw new Error();
      const d = await r.json();
      setDialog(null);
      setView({ kind: "exam", id: d.id });
    } catch {
      setError("Could not start the test. Please try again.");
    }
    setBusy(false);
  }

  // One BackLayer spans the test and its results, so the browser Back button returns to the list of tests.
  if (view.kind === "exam")
    return (
      <>
        <BackLayer onBack={() => setView({ kind: "list" })} />
        <Exam
          token={token}
          user={user}
          attemptId={view.id}
          onExit={() => setView({ kind: "list" })}
          onDone={(id) => setView({ kind: "results", id, fresh: true })}
        />
      </>
    );
  if (view.kind === "results")
    return (
      <>
        <BackLayer onBack={() => setView({ kind: "list" })} />
        <ResultsView
          fresh={view.fresh}
          token={token}
          isAdmin={user.roles.includes("ADMIN")}
          id={view.id}
          onBack={() => setView({ kind: "list" })}
        />
      </>
    );

  const shown = tests?.filter((t) => t.package === pack);

  return (
    <div className="page tests-page">
      <div className="page-title">
        <div>
          <h1>Practice Tests</h1>
          <p>
            {isStudent
              ? "Full-length tests that feel like the real Digital SAT: official module timing, full screen, no hints until you finish."
              : "Full-length tests for your students, and how they did."}
          </p>
        </div>
      </div>
      {!isStudent && (
        <div className="px-tabs" role="tablist" onKeyDown={(e) => arrowNav(e, '[role="tab"]')?.click()}>
          {(
            [
              ["tests", "Tests"],
              ["attempts", "Student attempts"],
              ["access", "Access"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "on" : ""}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="bb-banner-error" role="alert">
          {error}{" "}
          <button className="px-retry" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {tab === "access" && !isStudent ? (
        <AccessRequests token={token} isAdmin={user.roles.includes("ADMIN")} onChanged={load} />
      ) : tab === "attempts" && !isStudent ? (
        <Attempts token={token} onOpen={(id) => setView({ kind: "results", id })} />
      ) : (
        <>
          {!!tests?.length && (
            <div className="qb-banks px-packs" role="group" aria-label="Test packages">
              {PACKAGES.map((p) => {
                const inside = tests.filter((t) => t.package === p.no);
                const completed = inside.filter((t) => t.attempts.some((a) => a.status === "COMPLETED")).length;
                return (
                  <div className={`qb-bank${pack === p.no ? " on" : ""}`} key={p.no}>
                    <button className="qb-bank-main" aria-pressed={pack === p.no} onClick={() => pickPack(p.no)}>
                      <span className="qb-bank-top">
                        <b>{p.name}</b>
                        {pack === p.no && <i aria-hidden="true">✓</i>}
                      </span>
                      <small>{p.about}</small>
                      <span className="qb-bank-stat">
                        <strong>{inside.length}</strong> test{inside.length === 1 ? "" : "s"}
                        {isStudent && completed > 0 && ` · ${completed} completed`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="px-list">
            {shown?.map((t) => {
              const active = t.attempts.find((a) => a.status === "IN_PROGRESS"),
                done = t.attempts.filter((a) => a.status === "COMPLETED");
              const sections = [...new Set(t.modules.map((m) => m.sectionName))];
              // no approval for a new attempt; an unfinished one can still be continued
              const locked = isStudent && !!t.access && t.access !== "APPROVED";
              return (
                <article className="px-card" key={t.id}>
                  <div>
                    <span className="ts-kicker">FULL-LENGTH PRACTICE TEST</span>
                    <h2>{t.name}</h2>
                    <p>{t.description}</p>
                    <ul className="px-meta">
                      <li>{sections.join(" + ")}</li>
                      <li>{t.modules.length} modules</li>
                      <li>{t.questionCount} questions</li>
                      <li>{hm(t.totalSeconds)} timed</li>
                    </ul>
                    {done.length > 0 && (
                      <div className="px-past">
                        <small>Past attempts</small>
                        {done.slice(0, 3).map((a) => (
                          <button key={a.id} onClick={() => setView({ kind: "results", id: a.id })}>
                            <span>
                              {when(a.finishedAt || a.startedAt)} · {a.mode === "TIMED" ? "Timed" : "Untimed"}
                            </span>
                            <b>View results →</b>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="px-side">
                    {active && !locked && <div className="px-note">You have a test in progress.</div>}
                    {active ? (
                      <button className="tp-open" onClick={() => setView({ kind: "exam", id: active.id })}>
                        Continue test
                      </button>
                    ) : null}
                    {active && locked && (
                      <p className="px-hint">You can finish this attempt. A new one needs approval.</p>
                    )}
                    {locked ? (
                      <button className={active ? "secondary" : "tp-open"} onClick={() => setAsk(t)}>
                        {!active && <span aria-hidden="true">🔒</span>}
                        {t.access === "PENDING" ? "Request sent" : "Ask for access"}
                      </button>
                    ) : (
                      <button className={active ? "secondary" : "tp-open"} onClick={() => setDialog(t)}>
                        {active ? "Start a new attempt" : done.length ? "Take it again" : "Start test"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {tests && !tests.length && !error && <div className="empty">No practice tests are available yet.</div>}
            {!!tests?.length && !shown?.length && <div className="empty">No tests in this package yet.</div>}
          </div>
        </>
      )}
      {ask && (
        <AccessDialog
          token={token}
          kind="TEST"
          refId={ask.id}
          name={ask.name}
          status={ask.access ?? "NONE"}
          onClose={() => setAsk(null)}
          onChanged={load}
        />
      )}
      {dialog && (
        <StartDialog
          test={dialog}
          busy={busy}
          error={error}
          hasActive={dialog.attempts.some((a) => a.status === "IN_PROGRESS")}
          onClose={() => setDialog(null)}
          onStart={(mode, ids) => start(dialog, mode, ids)}
        />
      )}
    </div>
  );
}

function StartDialog({
  test,
  busy,
  error,
  hasActive,
  onClose,
  onStart,
}: {
  test: TestInfo;
  busy: boolean;
  error: string;
  hasActive: boolean;
  onClose: () => void;
  onStart: (mode: "TIMED" | "UNTIMED", ids: number[]) => void;
}) {
  const [mode, setMode] = useState<"TIMED" | "UNTIMED">("TIMED");
  const [picked, setPicked] = useState<Set<number>>(() => new Set(test.modules.map((m) => m.id)));
  const groups = useMemo(() => {
    const g = new Map<string, Mod[]>();
    test.modules.forEach((m) => g.set(m.sectionName, [...(g.get(m.sectionName) ?? []), m]));
    return [...g.entries()];
  }, [test]);
  const chosen = test.modules.filter((m) => picked.has(m.id));
  const qn = chosen.reduce((a, m) => a + m.questionCount, 0),
    secs = chosen.reduce((a, m) => a + m.durationSeconds, 0);
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleSection = (mods: Mod[]) =>
    setPicked((p) => {
      const n = new Set(p),
        all = mods.every((m) => n.has(m.id));
      mods.forEach((m) => (all ? n.delete(m.id) : n.add(m.id)));
      return n;
    });
  const [armed, setArmed] = useState(false);
  const box = useDialog<HTMLElement>(true, onClose);
  return (
    <div className="modal-back px-dialog" onClick={onClose}>
      <section
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label={`Start ${test.name}`}
        tabIndex={-1}
        ref={box}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-x" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>{test.name}</h2>
        <p>Choose what to take and how you want to take it.</p>
        <h3>Sections and modules</h3>
        {groups.map(([name, mods]) => {
          const all = mods.every((m) => picked.has(m.id)),
            some = mods.some((m) => picked.has(m.id));
          return (
            <div className="px-sec" key={name}>
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = some && !all;
                  }}
                  onChange={() => toggleSection(mods)}
                />{" "}
                {name}
                <small style={{ marginLeft: "auto", color: "var(--muted)", fontWeight: 500 }}>
                  {mods.length} modules
                </small>
              </label>
              {mods.map((m) => (
                <label className="px-mod" key={m.id}>
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} /> {m.name}
                  <small>
                    {m.questionCount} questions · {Math.round(m.durationSeconds / 60)} min
                  </small>
                </label>
              ))}
            </div>
          );
        })}
        <h3>Timer</h3>
        <div className="px-seg" role="group" aria-label="Timer">
          <button className={mode === "TIMED" ? "on" : ""} onClick={() => setMode("TIMED")}>
            Timed
          </button>
          <button className={mode === "UNTIMED" ? "on" : ""} onClick={() => setMode("UNTIMED")}>
            Untimed
          </button>
        </div>
        <small style={{ display: "block", marginTop: 8, color: "var(--muted)", lineHeight: 1.5 }}>
          {mode === "TIMED"
            ? "Official time limits. Each module submits itself when the clock reaches zero."
            : "No time limit. Your time is still recorded."}
        </small>
        <div className="px-sum">
          {chosen.length} module{chosen.length === 1 ? "" : "s"} · {qn} questions ·{" "}
          {mode === "TIMED" ? hm(secs) : "no time limit"}
        </div>
        {hasActive && (
          <div className="px-note" style={{ marginBottom: 12 }}>
            Starting a new attempt closes your unfinished one.
          </div>
        )}
        {error && (
          <div className="bb-banner-error" role="alert">
            {error}
          </div>
        )}
        <button
          className="primary full"
          disabled={!chosen.length || busy}
          onClick={() => {
            // closing an unfinished attempt cannot be undone, so it takes a second tap
            if (hasActive && !armed) return setArmed(true);
            onStart(
              mode,
              chosen.map((m) => m.id),
            );
          }}
        >
          {busy ? "Starting…" : armed ? "Close unfinished attempt and start" : "Start"}
        </button>
      </section>
    </div>
  );
}

function Attempts({ token, onOpen }: { token: string; onOpen: (id: number) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    setRows(null);
    fetch(`${API}/pt/attempts`, { headers: H(token) })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(setRows)
      .catch(() => setFailed(true));
  }, [token]);
  useEffect(load, [load]);
  return (
    <section className="panel tp-results">
      <div className="panel-head">
        <div>
          <h2>Student attempts</h2>
          <p>Every practice test your students started</p>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Student</th>
            <th>Test</th>
            <th>Mode</th>
            <th>Status</th>
            <th>Score</th>
            <th>Started</th>
            <th>
              <span className="px-sr">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {failed ? (
            <tr>
              <td colSpan={7} className="tp-empty" role="alert">
                Couldn’t load attempts.{" "}
                <button className="px-retry" onClick={load}>
                  Try again
                </button>
              </td>
            </tr>
          ) : rows === null ? (
            <tr>
              <td colSpan={7} className="tp-empty">
                Loading…
              </td>
            </tr>
          ) : (
            rows.map((r) => {
              const c = r.modules.reduce((a: number, m: any) => a + m.correct, 0),
                t = r.modules.reduce((a: number, m: any) => a + m.total, 0);
              return (
                <tr key={r.id}>
                  <td>
                    <b>{r.student}</b>
                  </td>
                  <td>{r.test}</td>
                  <td>{r.mode === "TIMED" ? "Timed" : "Untimed"}</td>
                  <td>
                    <span className={`tp-pill ${r.status === "COMPLETED" ? "completed" : "in_progress"}`}>
                      {r.status === "COMPLETED" ? "Completed" : r.status === "ABANDONED" ? "Closed" : "In progress"}
                    </span>
                  </td>
                  <td>{r.status === "COMPLETED" && t ? `${c} / ${t} (${pct(c, t)}%)` : "—"}</td>
                  <td>{when(r.startedAt)}</td>
                  <td>
                    {r.status === "COMPLETED" && (
                      <button className="secondary" onClick={() => onOpen(r.id)}>
                        Results
                      </button>
                    )}
                  </td>
                </tr>
              );
            })
          )}
          {rows && !rows.length && (
            <tr>
              <td colSpan={7} className="tp-empty">
                No attempts yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

export function ResultsView({
  token,
  isAdmin = false,
  id,
  fresh = false,
  onBack,
  trial = false,
  after,
  backLabel = "← Practice Tests",
}: {
  token: string;
  isAdmin?: boolean;
  id: number;
  fresh?: boolean;
  onBack: () => void;
  /** Free website test: no leaderboard of other students. */
  trial?: boolean;
  /** Shown right under the score (the website uses it for the sign-up message). */
  after?: React.ReactNode;
  backLabel?: string;
}) {
  const [res, setRes] = useState<Results | null>(null),
    [wrongOnly, setWrongOnly] = useState(false),
    [err, setErr] = useState(""),
    [exp, setExp] = useState<{ id: number; n: number } | null>(null),
    [keyFor, setKeyFor] = useState<{ id: number; n: number } | null>(null),
    [reload, setReload] = useState(0);
  const { get } = useAssets(token);
  const panel = useDialog<HTMLElement>(!!exp, () => setExp(null));
  useEffect(() => {
    fetch(`${API}/pt/attempts/${id}/results`, { headers: H(token) })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(setRes)
      .catch(() => setErr("Could not load these results."));
  }, [id, token, reload]);
  if (err)
    return (
      <div className="page">
        <div className="bb-banner-error">{err}</div>
        <button className="primary" onClick={onBack}>
          Back
        </button>
      </div>
    );
  if (!res)
    return (
      <div className="page">
        <div className="empty">Loading results…</div>
      </div>
    );
  const c = res.modules.reduce((a, m) => a + m.correct, 0),
    t = res.modules.reduce((a, m) => a + m.total, 0),
    ans = res.modules.reduce((a, m) => a + m.answered, 0);
  const secs = res.modules.reduce((a, m) => a + (m.seconds ?? 0), 0);
  const sections = [...new Set(res.modules.map((m) => m.sectionName))];
  const expList = res.modules.flatMap((m) =>
      (m.questions ?? [])
        .filter((q) => q.hasExplanation && (!wrongOnly || !q.correct))
        .map((q) => ({ id: q.questionId, n: q.ordinal, mod: m.name, mine: q.yourAnswer, key: q.correctAnswer })),
    ),
    expIdx = exp ? expList.findIndex((e) => e.id === exp.id) : -1;
  const go = (d: number) => {
    const t = expList[expIdx + d];
    if (t) setExp({ id: t.id, n: t.n });
  };
  return (
    <div className="page tests-page px-res">
      <button className="back" onClick={onBack}>
        {backLabel}
      </button>
      <div className="page-title">
        <div>
          <h1>{res.testName}</h1>
          <p>
            {res.student} · {res.mode === "TIMED" ? "Timed" : "Untimed"} · {when(res.finishedAt || res.startedAt)}
          </p>
        </div>
      </div>
      {res.scores && res.scores.sections.length > 0 && (
        <section className={`px-score${fresh ? " fresh" : ""}`} aria-label="Estimated score">
          <div className="px-score-main">
            <small>{res.scores.total ? "ESTIMATED SAT SCORE" : "ESTIMATED SECTION SCORE"}</small>
            <strong>{res.scores.total ?? res.scores.sections[0].scaled}</strong>
            <span>{res.scores.total ? "out of 1600" : "out of 800"}</span>
          </div>
          <div className="px-score-secs">
            {res.scores.sections.map((s) => (
              <div key={s.section}>
                <small>{s.sectionName.toUpperCase()}</small>
                <b>{s.scaled}</b>
                <span>
                  {s.correct} of {s.total} correct · out of 800
                </span>
              </div>
            ))}
          </div>
          <p className="px-score-note">
            An estimate: the College Board does not publish its scoring formula (real scores also depend on which Module
            2 you get and on each question’s difficulty). Expect the real test to differ by about ±40 points per
            section.
          </p>
        </section>
      )}
      {after}
      <div className="report-stats">
        <article>
          <small>RAW SCORE</small>
          <strong>
            {c} / {t}
          </strong>
          <p>{pct(c, t)}% correct</p>
        </article>
        <article>
          <small>ANSWERED</small>
          <strong>
            {ans} / {t}
          </strong>
          <p>{t - ans} left blank</p>
        </article>
        <article>
          <small>TIME</small>
          <strong>{secs ? clock(secs) : "—"}</strong>
          <p>
            across {res.modules.length} module{res.modules.length === 1 ? "" : "s"}
          </p>
        </article>
      </div>
      {sections.length > 1 && (
        <section className="panel">
          <h2>By section</h2>
          <p>Number of correct answers in each section.</p>
          {sections.map((s) => {
            const ms = res.modules.filter((m) => m.sectionName === s),
              cc = ms.reduce((a, m) => a + m.correct, 0),
              tt = ms.reduce((a, m) => a + m.total, 0);
            return (
              <div className="bb-domain" key={s}>
                <span>{s}</span>
                <div className="tp-bar">
                  <i style={{ width: `${pct(cc, tt)}%` }} />
                </div>
                <b>
                  {cc} / {tt}
                </b>
              </div>
            );
          })}
        </section>
      )}
      {!trial && <Leaderboard token={token} testId={res.testId} title="Leaderboard" />}
      <section className="panel">
        <div
          className="panel-head"
          style={{ padding: 0, display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <h2>Questions</h2>
            <p>Your answers compared with the key</p>
          </div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" checked={wrongOnly} onChange={(e) => setWrongOnly(e.target.checked)} /> Only mistakes
            and blanks
          </label>
        </div>
      </section>
      {res.modules.map((m) => (
        <section className="panel" key={m.moduleId}>
          <h2>{m.name}</h2>
          <p>
            {m.correct} of {m.total} correct{m.seconds ? ` · ${clock(m.seconds)}` : ""}
            {m.submitted ? "" : " · not submitted"}
          </p>
          <div className="px-qrows">
            {m.questions
              ?.filter((q) => !wrongOnly || !q.correct)
              .map((q) => (
                <div
                  key={q.questionId}
                  className={`px-qrow ${q.correct ? "ok" : q.yourAnswer ? "bad" : "skip"}${isAdmin ? " adm" : ""}`}
                >
                  <b>{q.ordinal}</b>
                  <span>{q.skill || "—"}</span>
                  <span>
                    <small>You</small> {q.yourAnswer || "—"}
                  </span>
                  <span>
                    <small>Key</small> <strong className="px-key">{q.correctAnswer}</strong>
                  </span>
                  <span className={q.correct ? "px-yes" : "px-no"}>
                    {q.correct ? "Correct" : q.yourAnswer ? "Incorrect" : "Blank"}
                    {q.marked ? " ⚑" : ""}
                  </span>
                  <span className="px-acts">
                    {q.hasExplanation && (
                      <button className="px-exp" onClick={() => setExp({ id: q.questionId, n: q.ordinal })}>
                        Explanation
                      </button>
                    )}
                    {isAdmin && (
                      <button className="px-exp" onClick={() => setKeyFor({ id: q.questionId, n: q.ordinal })}>
                        ✎ Key
                      </button>
                    )}
                  </span>
                </div>
              ))}
          </div>
        </section>
      ))}
      {keyFor && (
        <KeyEditor
          token={token}
          questionId={keyFor.id}
          label={`Question ${keyFor.n}`}
          onClose={() => setKeyFor(null)}
          onSaved={() => {
            setKeyFor(null);
            setReload((x) => x + 1);
          }}
        />
      )}
      {exp && (
        <div className="px-exp-panel" onClick={() => setExp(null)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`Explanation for question ${exp.n}`}
            tabIndex={-1}
            ref={panel}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h3>
                Question {exp.n}
                <small className="px-exp-mod">{expList[expIdx]?.mod}</small>
              </h3>
              <div className="px-exp-nav">
                <button disabled={expIdx <= 0} onClick={() => go(-1)} aria-label="Previous explanation">
                  ← Previous
                </button>
                <span>
                  {expIdx + 1} of {expList.length}
                </span>
                <button
                  disabled={expIdx < 0 || expIdx >= expList.length - 1}
                  onClick={() => go(1)}
                  aria-label="Next explanation"
                >
                  Next →
                </button>
              </div>
              <button onClick={() => setExp(null)} aria-label="Close">
                ×
              </button>
            </header>
            <QReview
              token={token}
              questionId={exp.id}
              yourAnswer={expList[expIdx]?.mine}
              correctAnswer={expList[expIdx]?.key}
              fallback={
                <>
                  <Asset path={`/api/tests/questions/${exp.id}/asset/problem`} get={get} alt="Question" />
                  <h4>Explanation</h4>
                  <Asset path={`/api/tests/questions/${exp.id}/asset/explanation`} get={get} alt="Explanation" />
                </>
              }
            />
          </aside>
        </div>
      )}
    </div>
  );
}
