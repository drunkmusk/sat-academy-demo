"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../account/lib";
import { Chips, Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import { Icon } from "../staff/icons";
import { type Mod, type TestInfo, hm } from "./types";

/** Staff views of the practice tests. Students have their own screen in PracticeApp; the start dialog and the exam are shared. */

export type Kind = "full" | "math" | "rw";
const KIND: Record<Kind, string> = { full: "Full SAT", math: "Math only", rw: "Reading & Writing only" };
const KIND_TONE: Record<Kind, string> = { full: "info", math: "warn", rw: "ok" };
/** What the server uses between two sections of a timed test when a module sets no break of its own. */
const DEFAULT_BREAK = 600;
const time = (s: number) => (s < 60 ? `${s} s` : hm(s));
const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const breakAfter = (mods: Mod[], i: number) =>
  i < mods.length - 1 && mods[i].section !== mods[i + 1].section ? mods[i].breakAfterSeconds || DEFAULT_BREAK : 0;

export function StaffTests({
  tests,
  pack,
  onPack,
  kindOf,
  onStart,
  onContinue,
  onResults,
}: {
  tests: TestInfo[] | null;
  pack: number;
  onPack: (n: number) => void;
  kindOf: (t: TestInfo) => Kind;
  onStart: (t: TestInfo) => void;
  onContinue: (attemptId: number) => void;
  onResults: (attemptId: number) => void;
}) {
  const [q, setQ] = useState(""),
    [kind, setKind] = useState<"all" | Kind>("all");
  if (!tests) return <Skeleton label="Loading practice tests" />;
  if (!tests.length) return <Empty title="No practice tests yet">Tests are added by the site administrator.</Empty>;
  const inPack = tests.filter((t) => (t.package ?? 1) === pack);
  const shown = inPack
    .filter((t) => kind === "all" || kindOf(t) === kind)
    .filter((t) => `${t.name} ${t.description ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="as-bar">
        <Chips
          label="Package"
          value={String(pack)}
          onChange={(k) => onPack(Number(k))}
          options={[1, 2].map((n) => ({
            key: String(n),
            label: `Package ${n}`,
            count: tests.filter((t) => (t.package ?? 1) === n).length,
          }))}
        />
        <SearchBox value={q} onChange={setQ} label="Search tests" />
      </div>
      <Chips
        label="Kind of test"
        value={kind}
        onChange={setKind}
        options={[
          { key: "all", label: "All kinds", count: inPack.length },
          ...(["full", "math", "rw"] as const).map((k) => ({
            key: k,
            label: KIND[k],
            count: inPack.filter((t) => kindOf(t) === k).length,
          })),
        ]}
      />
      {!shown.length ? (
        <Empty
          title={inPack.length ? "No test matches" : "No tests in this package"}
          action={
            inPack.length ? (
              <button
                type="button"
                className="as-btn"
                onClick={() => {
                  setQ("");
                  setKind("all");
                }}
              >
                Show all tests
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="as-card">
          <ul className="as-list" aria-label="Practice tests">
            {shown.map((t) => {
              const active = t.attempts.find((a) => a.status === "IN_PROGRESS"),
                done = t.attempts.filter((a) => a.status === "COMPLETED"),
                k = kindOf(t);
              return (
                <li key={t.id} className="as-item">
                  <div>
                    <h3>
                      {t.name}
                      <span className={`as-pill ${KIND_TONE[k]}`}>{KIND[k]}</span>
                    </h3>
                    {t.description && <p>{t.description}</p>}
                    <p className="as-meta">
                      <span>
                        {t.modules.length} module{t.modules.length === 1 ? "" : "s"}
                      </span>
                      <span>
                        {t.questionCount} question{t.questionCount === 1 ? "" : "s"}
                      </span>
                      <span>{time(t.totalSeconds)} timed</span>
                    </p>
                  </div>
                  <div className="as-actions">
                    {active && (
                      <button type="button" className="as-btn gold" onClick={() => onContinue(active.id)}>
                        Continue my attempt
                      </button>
                    )}
                    <button
                      type="button"
                      className="as-btn"
                      onClick={() => onStart(t)}
                      aria-label={`${active ? "Start a new attempt of" : done.length ? "Take again" : "Take"} ${t.name}`}
                    >
                      {active ? "Start new attempt" : done.length ? "Take again" : "Take test"}
                    </button>
                  </div>
                  <details className="as-details">
                    <summary>
                      <Icon name="right" size={16} />
                      Modules and timing
                    </summary>
                    <table className="as-table" aria-label={`Modules of ${t.name}`}>
                      <thead>
                        <tr>
                          <th>Module</th>
                          <th className="num">Questions</th>
                          <th className="num">Time</th>
                          <th className="num">Break after (timed)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {t.modules.map((m, i) => (
                          <tr key={m.id}>
                            <td>
                              <b>{m.name}</b>
                              <small>{m.sectionName}</small>
                            </td>
                            <td className="num" data-label="Questions">
                              {m.questionCount}
                            </td>
                            <td className="num" data-label="Time">
                              {time(m.durationSeconds)}
                            </td>
                            <td className="num" data-label="Break after (timed)">
                              {breakAfter(t.modules, i) ? time(breakAfter(t.modules, i)) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                  {done.length > 0 && (
                    <details className="as-details">
                      <summary>
                        <Icon name="right" size={16} />
                        Your own past attempts ({done.length})
                      </summary>
                      <div className="as-actions as-past">
                        {done.map((a) => (
                          <button key={a.id} type="button" className="as-btn" onClick={() => onResults(a.id)}>
                            {when(a.finishedAt || a.startedAt)} · {a.mode === "TIMED" ? "Timed" : "Untimed"} · Results
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

type AttemptRow = {
  id: number;
  student: string;
  test: string;
  mode: string;
  status: string;
  startedAt: number;
  modules: { correct: number; total: number }[];
};
type Status = "all" | "COMPLETED" | "IN_PROGRESS" | "ABANDONED";
const STATUS: Record<string, [string, string]> = {
  COMPLETED: ["Completed", "ok"],
  IN_PROGRESS: ["In progress", "warn"],
  ABANDONED: ["Closed", ""],
};

export function StaffAttempts({ token, onOpen }: { token: string; onOpen: (id: number) => void }) {
  const [rows, setRows] = useState<AttemptRow[] | null>(null),
    [failed, setFailed] = useState(false),
    [q, setQ] = useState(""),
    [status, setStatus] = useState<Status>("all"),
    [test, setTest] = useState("");
  const load = useCallback(() => {
    setFailed(false);
    setRows(null);
    api<AttemptRow[]>(token, "/pt/attempts")
      .then(setRows)
      .catch(() => setFailed(true));
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);
  if (failed) return <Fail message="Could not load attempts." onRetry={load} />;
  if (!rows) return <Skeleton label="Loading attempts" />;
  if (!rows.length) return <Empty title="No attempts yet">Practice tests your students start are listed here.</Empty>;
  const matched = rows
    .filter((r) => !test || r.test === test)
    .filter((r) => `${r.student} ${r.test}`.toLowerCase().includes(q.trim().toLowerCase()));
  const shown = matched.filter((r) => status === "all" || r.status === status);
  return (
    <>
      <div className="as-bar">
        <SearchBox value={q} onChange={setQ} label="Search by student or test" />
        <label className="as-select">
          Test
          <select value={test} onChange={(e) => setTest(e.target.value)}>
            <option value="">All tests</option>
            {[...new Set(rows.map((r) => r.test))].sort().map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <Chips
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          { key: "all", label: "All", count: matched.length },
          ...(["COMPLETED", "IN_PROGRESS", "ABANDONED"] as const).map((s) => ({
            key: s,
            label: STATUS[s][0],
            count: matched.filter((r) => r.status === s).length,
          })),
        ]}
      />
      {rows.length >= 200 && <p className="as-note">Only the newest 200 attempts are listed.</p>}
      {!shown.length ? (
        <Empty
          title="No attempt matches"
          action={
            <button
              type="button"
              className="as-btn"
              onClick={() => {
                setQ("");
                setTest("");
                setStatus("all");
              }}
            >
              Show all attempts
            </button>
          }
        />
      ) : (
        <div className="as-card">
          <table className="as-table" aria-label="Student attempts">
            <thead>
              <tr>
                <th>Student</th>
                <th>Test</th>
                <th>Mode</th>
                <th>Status</th>
                <th className="num">Correct</th>
                <th>Started</th>
                <th aria-label="Results" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const c = r.modules.reduce((a, m) => a + m.correct, 0),
                  n = r.modules.reduce((a, m) => a + m.total, 0),
                  [label, tone] = STATUS[r.status] ?? STATUS.IN_PROGRESS,
                  finished = r.status === "COMPLETED";
                return (
                  <tr key={r.id}>
                    <td>
                      <b>{r.student}</b>
                    </td>
                    <td data-label="Test">{r.test}</td>
                    <td data-label="Mode">{r.mode === "TIMED" ? "Timed" : "Untimed"}</td>
                    <td data-label="Status">
                      <span className={`as-pill ${tone}`}>{label}</span>
                    </td>
                    <td className="num" data-label="Correct">
                      {finished && n ? `${c} / ${n} (${Math.round((100 * c) / n)}%)` : "—"}
                    </td>
                    <td data-label="Started">{when(r.startedAt)}</td>
                    <td className={finished ? "actions" : "none"}>
                      {finished && (
                        <button
                          type="button"
                          className="as-btn"
                          onClick={() => onOpen(r.id)}
                          aria-label={`Results of ${r.student}, ${r.test}`}
                        >
                          Results
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
