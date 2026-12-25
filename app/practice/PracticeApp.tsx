"use client";
import { tr } from "../shared/ui-text";
import { Burst } from "../shared/motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import "../tests/tests.css";
import "../qbank/qbank.css";
import "./practice.css";
import "./practice-student.css";
import { API } from "../config";
import KeyEditor from "../shared/KeyEditor";
import { QReview } from "../shared/QContent";
import Exam from "./Exam";
import { Asset, useAssets } from "../shared/assets";
import { Leaderboard } from "./Leaderboard";
import { AccessDialog } from "../shared/AccessRequest";
import { type Mod, type Results, type TestInfo, clock, hm } from "./types";
import { copyFor, fmt, type Lang, LOCALE } from "../shell/student-copy";

import BackLayer from "../shared/BackLayer";
import { arrowNav, useDialog } from "../shared/useDialog";
import AccessRequests from "../qbank/AccessRequests";
import { StaffAttempts, StaffTests } from "./StaffTests";
import ScoreView from "./ScoreView";
const H = (t: string) => ({ Authorization: `Bearer ${t}` });
const J = (t: string) => ({ ...H(t), "Content-Type": "application/json" });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const when = (ms: number, loc?: string) =>
  ms ? new Date(ms).toLocaleString(loc ?? [], { dateStyle: "medium", timeStyle: "short" }) : "—";
type UserInfo = { id: number; name: string; roles: string[] };
type View = { kind: "list" } | { kind: "exam"; id: number } | { kind: "results"; id: number; fresh?: boolean };
type Tab = "tests" | "attempts" | "access";
const PACKAGES = [{ no: 1 }, { no: 2 }];
/** An older backend does not send the package: those tests belong to Package 1. */
const plr = (n: number, one: string, many: string) => (n === 1 ? one : fmt(many, { n }));
const pkgOf = (t: TestInfo) => t.package ?? 1;
type Flt = "all" | "progress" | "done" | "new" | "full" | "math";
const FILTERS: [Flt, "fAll" | "fProgress" | "fDone" | "fNew" | "fFull" | "fMath"][] = [
  ["all", "fAll"],
  ["progress", "fProgress"],
  ["done", "fDone"],
  ["new", "fNew"],
  ["full", "fFull"],
  ["math", "fMath"],
];
/** Full SAT / Math-only / Reading & Writing only, read from the sections the test's modules belong to. */
const kindOf = (t: TestInfo): "full" | "math" | "rw" => {
  const s = new Set(t.modules.map((m) => m.section));
  return s.has("MATH") && s.size > 1 ? "full" : s.has("MATH") ? "math" : s.size === 1 ? "rw" : "full";
};
/** The part of the address after #/practice, so a refresh keeps the open tab or results page. */
const fromHash = () => location.hash.replace(/^#\/?/, "").split("/").slice(1);

export default function Practice({
  token,
  user,
  auto,
  onAuto,
  lang,
}: {
  token: string;
  user: UserInfo;
  auto?: { id?: number; tab?: string } | null;
  onAuto?: () => void;
  lang?: Lang;
}) {
  const isStudent = user.roles.includes("STUDENT");
  const copyLang: Lang = isStudent ? (lang ?? "EN") : "EN";
  const L = copyFor(copyLang).pt;
  const [flt, setFlt] = useState<Flt>("all");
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
      setError(copyFor(copyLang).pt.loadFail);
      setTests([]);
    }
  }, [token, copyLang]);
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
      pickPack(pkgOf(t));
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
      setError(L.startFail);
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
          lang={copyLang}
          fresh={view.fresh}
          token={token}
          isAdmin={user.roles.includes("ADMIN")}
          id={view.id}
          onBack={() => setView({ kind: "list" })}
        />
      </>
    );

  const inPack = tests?.filter((t) => pkgOf(t) === pack);
  const shown = inPack?.filter((t) => {
    if (flt === "all") return true;
    const active = t.attempts.some((a) => a.status === "IN_PROGRESS"),
      done = t.attempts.some((a) => a.status === "COMPLETED");
    return flt === "progress" ? active : flt === "done" ? done : flt === "new" ? !active && !done : kindOf(t) === flt;
  });

  return (
    <div className={`page tests-page${isStudent ? "" : " pt-staff"}`}>
      <div className="page-title">
        <div>
          <h1>{L.title}</h1>
          <p>{isStudent ? L.intro : "The tests your students can take, and how they did."}</p>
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
              tabIndex={tab === k ? 0 : -1}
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
            {L.retry}
          </button>
        </div>
      )}
      {!isStudent ? (
        <div className="as">
          {tab === "access" ? (
            <AccessRequests token={token} isAdmin={user.roles.includes("ADMIN")} onChanged={load} />
          ) : tab === "attempts" ? (
            <StaffAttempts token={token} onOpen={(id) => setView({ kind: "results", id })} />
          ) : error ? null : (
            <StaffTests
              tests={tests}
              pack={pack}
              onPack={pickPack}
              kindOf={kindOf}
              onStart={setDialog}
              onContinue={(id) => setView({ kind: "exam", id })}
              onResults={(id) => setView({ kind: "results", id })}
            />
          )}
        </div>
      ) : (
        <>
          {!!tests?.length && (
            <div className="qb-banks px-packs" role="group" aria-label={L.pkgLabel}>
              {PACKAGES.map((p) => {
                const inside = tests.filter((x) => pkgOf(x) === p.no);
                const completed = inside.filter((x) => x.attempts.some((a) => a.status === "COMPLETED")).length;
                return (
                  <div className={`qb-bank${pack === p.no ? " on" : ""}`} key={p.no}>
                    <button className="qb-bank-main" aria-pressed={pack === p.no} onClick={() => pickPack(p.no)}>
                      <span className="qb-bank-top">
                        <b>{fmt(L.pkgName, { n: p.no })}</b>
                        {pack === p.no && <i aria-hidden="true">✓</i>}
                      </span>
                      <small>{p.no === 1 ? L.pkg1 : L.pkg2}</small>
                      <span className="qb-bank-stat">
                        <strong>{inside.length === 1 ? L.testOne : fmt(L.testsN, { n: inside.length })}</strong>
                        {completed > 0 && ` · ${fmt(L.doneN, { n: completed })}`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {!!tests?.length && (
            <div className="px-filter" role="group" aria-label={L.showLabel}>
              {FILTERS.map(([k, label]) => (
                <button key={k} className="px-chip" aria-pressed={flt === k} onClick={() => setFlt(k)}>
                  {L[label]}
                </button>
              ))}
            </div>
          )}
          {tests === null && !error && (
            <div className="px-skel" role="status" aria-busy="true" aria-label={L.loading}>
              <i />
              <i />
            </div>
          )}
          <div className="px-list">
            {shown?.map((t) => {
              const active = t.attempts.find((a) => a.status === "IN_PROGRESS"),
                done = t.attempts.filter((a) => a.status === "COMPLETED");
              const sections = [...new Set(t.modules.map((m) => m.sectionName))];
              const kind = kindOf(t);
              // no approval for a new attempt; an unfinished one can still be continued
              const locked = !!t.access && t.access !== "APPROVED";
              const state = active ? "progress" : done.length ? "done" : "new";
              return (
                <article className={`px-card is-${state}`} key={t.id}>
                  <div>
                    <div className="px-tags">
                      <span className={`px-kind k-${kind}`}>
                        {kind === "full" ? L.kindFull : kind === "math" ? L.kindMath : L.kindRW}
                      </span>
                      <span className={`px-state s-${state}`}>
                        {active
                          ? L.stProgress
                          : done.length > 1
                            ? fmt(L.stDoneN, { n: done.length })
                            : done.length
                              ? L.stDone
                              : L.stNew}
                      </span>
                    </div>
                    <h2>{t.name}</h2>
                    <p>{tr(t.description)}</p>
                    <ul className="px-meta">
                      <li>{sections.join(" + ")}</li>
                      <li>{plr(t.modules.length, L.moduleOne, L.modulesN)}</li>
                      <li>{plr(t.questionCount, L.questionOne, L.questionsN)}</li>
                      <li>{fmt(L.timedFor, { t: hm(t.totalSeconds) })}</li>
                    </ul>
                    {done.length > 0 && (
                      <div className="px-past">
                        <small>{L.past}</small>
                        {done.slice(0, 3).map((a) => (
                          <button key={a.id} onClick={() => setView({ kind: "results", id: a.id })}>
                            <span>
                              {when(a.finishedAt || a.startedAt, isStudent ? LOCALE[copyLang] : undefined)} ·{" "}
                              {a.mode === "TIMED" ? L.timedM : L.untimedM}
                            </span>
                            <b>{L.viewResults}</b>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="px-side">
                    {active && !locked && <div className="px-note">{L.contHelp}</div>}
                    {active ? (
                      <button className="tp-open" onClick={() => setView({ kind: "exam", id: active.id })}>
                        {L.cont}
                      </button>
                    ) : null}
                    {active && locked && <p className="px-hint">{L.canFinish}</p>}
                    {locked ? (
                      <button className={active ? "secondary" : "tp-open"} onClick={() => setAsk(t)}>
                        {!active && <span aria-hidden="true">🔒</span>}
                        {t.access === "PENDING" ? L.sent : L.ask}
                      </button>
                    ) : (
                      <button className={active ? "secondary" : "tp-open"} onClick={() => setDialog(t)}>
                        {active ? L.startNew : done.length ? L.again : L.start}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {tests && !tests.length && !error && <div className="empty">{L.empty}</div>}
            {!!tests?.length && !inPack?.length && <div className="empty">{L.emptyPack}</div>}
            {!!inPack?.length && !shown?.length && (
              <div className="empty">
                {L.emptyFilter}{" "}
                <button className="px-retry" onClick={() => setFlt("all")}>
                  {L.clearFilter}
                </button>
              </div>
            )}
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
          L={L}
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
  L,
  test,
  busy,
  error,
  hasActive,
  onClose,
  onStart,
}: {
  L: ReturnType<typeof copyFor>["pt"];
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
  const kind = kindOf(test);
  return (
    <div className="modal-back px-dialog" onClick={onClose}>
      <section
        className="editor"
        role="dialog"
        aria-modal="true"
        aria-label={fmt(L.dTitle, { name: test.name })}
        tabIndex={-1}
        ref={box}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-x" onClick={onClose} aria-label={L.dClose}>
          ×
        </button>
        <span className={`px-kind k-${kind}`}>
          {kind === "full" ? L.kindFull : kind === "math" ? L.kindMath : L.kindRW}
        </span>
        <h2>{test.name}</h2>
        <p>{L.dIntro}</p>
        <h3>{L.dSections}</h3>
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
                  {plr(mods.length, L.moduleOne, L.modulesN)}
                </small>
              </label>
              {mods.map((m) => (
                <label className="px-mod" key={m.id}>
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} /> {m.name}
                  <small>
                    {plr(m.questionCount, L.questionOne, L.questionsN)} ·{" "}
                    {fmt(L.dMin, { m: Math.round(m.durationSeconds / 60) })}
                  </small>
                </label>
              ))}
            </div>
          );
        })}
        <h3>{L.dTimer}</h3>
        <div className="px-seg" role="group" aria-label={L.dTimer}>
          <button
            className={mode === "TIMED" ? "on" : ""}
            aria-pressed={mode === "TIMED"}
            onClick={() => setMode("TIMED")}
          >
            {L.timedM}
          </button>
          <button
            className={mode === "UNTIMED" ? "on" : ""}
            aria-pressed={mode === "UNTIMED"}
            onClick={() => setMode("UNTIMED")}
          >
            {L.untimedM}
          </button>
        </div>
        <small className="px-help">{mode === "TIMED" ? L.dTimedHelp : L.dUntimedHelp}</small>
        <div className="px-expect">
          <b>{L.dExpectTitle}</b>
          <ul>
            <li>{L.dE1}</li>
            <li>{L.dE2}</li>
            <li>{L.dE3}</li>
          </ul>
        </div>
        <div className="px-sum" aria-live="polite">
          {chosen.length
            ? fmt(L.dSummary, {
                mods: plr(chosen.length, L.moduleOne, L.modulesN),
                qs: plr(qn, L.questionOne, L.questionsN),
                time: mode === "TIMED" ? hm(secs) : L.dNoLimit,
              })
            : L.dPickOne}
        </div>
        {hasActive && <div className="px-note px-note-dlg">{L.dActive}</div>}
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
          {busy ? L.dStarting : armed ? L.dArmed : L.dStart}
        </button>
      </section>
    </div>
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
  backLabel,
  lang,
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
  lang?: Lang;
}) {
  const L = copyFor(lang ?? "EN").pt;
  const [qf, setQf] = useState<"all" | "wrong" | "blank" | "marked">("all");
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
      .catch(() => setErr(L.resFail));
  }, [id, token, reload]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err)
    return (
      <div className="page">
        <div className="bb-banner-error">{err}</div>
        <button className="primary" onClick={onBack}>
          {L.backBtn}
        </button>
      </div>
    );
  if (!res)
    return (
      <div className="page">
        <div className="empty px-resload" role="status">
          {L.resLoading}
        </div>
      </div>
    );
  const c = res.modules.reduce((a, m) => a + m.correct, 0),
    t = res.modules.reduce((a, m) => a + m.total, 0),
    ans = res.modules.reduce((a, m) => a + m.answered, 0);
  const secs = res.modules.reduce((a, m) => a + (m.seconds ?? 0), 0);
  const sections = [...new Set(res.modules.map((m) => m.sectionName))];
  const keep = (q: NonNullable<Results["modules"][number]["questions"]>[number]) =>
    trial
      ? !wrongOnly || !q.correct
      : qf === "all" ||
        (qf === "wrong" && !q.correct && !!q.yourAnswer) ||
        (qf === "blank" && !q.yourAnswer) ||
        (qf === "marked" && q.marked);
  const allQ = res.modules.flatMap((m) => m.questions ?? []);
  const nWrong = allQ.filter((q) => !q.correct && q.yourAnswer).length,
    nBlank = allQ.filter((q) => !q.yourAnswer).length,
    nMarked = allQ.filter((q) => q.marked).length;
  const bySkill = [
    ...allQ
      .reduce((m, q) => {
        if (!q.skill) return m;
        const r = m.get(q.skill) ?? { skill: q.skill, c: 0, t: 0 };
        r.t += 1;
        if (q.correct) r.c += 1;
        return m.set(q.skill, r);
      }, new Map<string, { skill: string; c: number; t: number }>())
      .values(),
  ].sort((a, b) => a.c / a.t - b.c / b.t || b.t - a.t);
  const expList = res.modules.flatMap((m) =>
      (m.questions ?? [])
        .filter((q) => q.hasExplanation && keep(q))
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
        {backLabel ?? L.back}
      </button>
      <div className="page-title">
        <div>
          <h1>{res.testName}</h1>
          <p>
            {res.student} · {res.mode === "TIMED" ? L.timedM : L.untimedM} ·{" "}
            {when(res.finishedAt || res.startedAt, lang && LOCALE[lang])}
          </p>
        </div>
      </div>
      {res.scores && res.scores.sections.length > 0 && res.scores.eligible === false && (
        <section className={`px-score raw-only${fresh ? " fresh" : ""}`} aria-label={L.ineligibleTitle}>
          <div className="px-score-main">
            <small>{L.ineligibleTitle}</small>
            <strong>
              {c} / {t}
            </strong>
            <span>{fmt(L.rawPct, { p: pct(c, t) })}</span>
            <p className="px-score-raw">
              {L.ineligibleBody}
              {res.scores.reason ? ` ${res.scores.reason}` : ""}
            </p>
          </div>
        </section>
      )}
      {res.scores && res.scores.eligible !== false && (
        <div className="mo-burstbox">
          {fresh && <Burst />}
          <ScoreView scores={res.scores} token={token} lang={lang} fresh={fresh} />
        </div>
      )}
      {after}
      <div className="report-stats">
        <article>
          <small>{L.rawTitle}</small>
          <strong>
            {c} / {t}
          </strong>
          <p>{fmt(L.rawPct, { p: pct(c, t) })}</p>
        </article>
        <article>
          <small>{L.answered}</small>
          <strong>
            {ans} / {t}
          </strong>
          <p>{fmt(L.blankN, { n: t - ans })}</p>
        </article>
        <article>
          <small>{L.time}</small>
          <strong>{secs ? clock(secs) : "—"}</strong>
          <p>{res.modules.length === 1 ? L.acrossOne : fmt(L.acrossN, { n: res.modules.length })}</p>
        </article>
      </div>
      {sections.length > 1 && (
        <section className="panel">
          <h2>{L.bySection}</h2>
          <p>{L.bySectionSub}</p>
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
      {!trial && (
        <section className="panel px-mistakes">
          <h2>{L.mistakeTitle}</h2>
          {nWrong + nBlank === 0 ? (
            <p>{L.mistakeNone}</p>
          ) : (
            <>
              <p>{fmt(L.mistakeLine, { w: nWrong, b: nBlank, m: nMarked })}</p>
              <p>{L.mistakeHint}</p>
            </>
          )}
        </section>
      )}
      {!trial && bySkill.length > 0 && (
        <section className="panel">
          <h2>{L.bySkill}</h2>
          <p>{L.bySkillSub}</p>
          {bySkill.map((k) => (
            <div className="bb-domain px-skill" key={k.skill}>
              <span>{k.skill}</span>
              <div className="tp-bar">
                <i style={{ width: `${pct(k.c, k.t)}%` }} />
              </div>
              <b>{fmt(L.skillCount, { c: k.c, t: k.t })}</b>
            </div>
          ))}
        </section>
      )}
      {!trial && <Leaderboard token={token} testId={res.testId} title={L.leaderboard} />}
      <section className="panel">
        <div
          className="panel-head"
          style={{ padding: 0, display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <h2>{L.questions}</h2>
            <p>{L.questionsSub}</p>
          </div>
          {trial ? (
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
              <input type="checkbox" checked={wrongOnly} onChange={(e) => setWrongOnly(e.target.checked)} />{" "}
              {tr("Only mistakes and blanks")}
            </label>
          ) : (
            <div className="px-filter" role="group" aria-label={L.questions}>
              {(
                [
                  ["all", L.qAll],
                  ["wrong", `${L.qWrong} · ${nWrong}`],
                  ["blank", `${L.qBlank} · ${nBlank}`],
                  ["marked", `${L.qMarked} · ${nMarked}`],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className="px-chip" aria-pressed={qf === k} onClick={() => setQf(k)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
      {res.modules.map((m) => (
        <section className="panel" key={m.moduleId}>
          <h2>{m.name}</h2>
          <p>
            {fmt(L.mCorrect, { c: m.correct, t: m.total })}
            {m.seconds ? ` · ${clock(m.seconds)}` : ""}
            {m.submitted ? "" : ` · ${L.notSubmitted}`}
          </p>
          <div className="px-qrows">
            {m.questions?.filter(keep).map((q) => (
              <div
                key={q.questionId}
                className={`px-qrow ${q.correct ? "ok" : q.yourAnswer ? "bad" : "skip"}${isAdmin ? " adm" : ""}`}
              >
                <b>{q.ordinal}</b>
                <span>{q.skill || "—"}</span>
                <span>
                  <small>{L.you}</small> {q.yourAnswer || "—"}
                </span>
                <span>
                  <small>{L.key}</small> <strong className="px-key">{q.correctAnswer}</strong>
                </span>
                <span className={q.correct ? "px-yes" : "px-no"}>
                  {q.correct ? L.correct : q.yourAnswer ? L.incorrect : L.blank}
                  {q.marked ? " ⚑" : ""}
                </span>
                <span className="px-acts">
                  {q.hasExplanation && (
                    <button className="px-exp" onClick={() => setExp({ id: q.questionId, n: q.ordinal })}>
                      {L.explanation}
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
            aria-label={tr("Explanation for question {n}", { n: exp.n })}
            tabIndex={-1}
            ref={panel}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h3>
                {tr("Question {n}", { n: exp.n })}
                <small className="px-exp-mod">{expList[expIdx]?.mod}</small>
              </h3>
              <div className="px-exp-nav">
                <button disabled={expIdx <= 0} onClick={() => go(-1)} aria-label={tr("Previous explanation")}>
                  {tr("← Previous")}
                </button>
                <span>{tr("{a} of {b}", { a: expIdx + 1, b: expList.length })}</span>
                <button
                  disabled={expIdx < 0 || expIdx >= expList.length - 1}
                  onClick={() => go(1)}
                  aria-label={tr("Next explanation")}
                >
                  {tr("Next →")}
                </button>
              </div>
              <button onClick={() => setExp(null)} aria-label={tr("Close")}>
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
                  <Asset path={`/api/tests/questions/${exp.id}/asset/problem`} get={get} alt={tr("Question")} />
                  <h4>{tr("Explanation")}</h4>
                  <Asset path={`/api/tests/questions/${exp.id}/asset/explanation`} get={get} alt={tr("Explanation")} />
                </>
              }
            />
          </aside>
        </div>
      )}
    </div>
  );
}
