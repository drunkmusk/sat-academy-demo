"use client";
import { AnswerKeys, applyKey, cleanAnswer } from "../shared/AnswerKeys";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../tests/tests.css";
import "./practice.css";
import { API } from "../config";
import { Asset, useAssets } from "../shared/assets";
import { preload } from "../shared/preload";
import { ChoiceBody, Stem } from "../shared/QContent";
import DesmosPanel from "../tests/DesmosPanel";
import ReferencePanel from "../tests/ReferencePanel";
import { type Ans, type ExamState, type Mod, type PQuestion, clock, sectionNo } from "./types";

import { useLockPage } from "../shared/useLockPage";
import { arrowNav, useDialog } from "../shared/useDialog";
const H = (t: string) => ({ Authorization: `Bearer ${t}` });
const J = (t: string) => ({ ...H(t), "Content-Type": "application/json" });
const BLANK: Ans = { answer: "", marked: false, eliminated: [] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Runs one attempt end to end: countdown, modules, breaks. The server owns the clock; this screen only displays it. */
export default function Exam({
  token,
  user,
  attemptId,
  onExit,
  onDone,
}: {
  token: string;
  user: { id: number; name: string };
  attemptId: number;
  onExit: () => void;
  onDone: (attemptId: number) => void;
}) {
  const [st, setSt] = useState<ExamState | null>(null);
  const [error, setError] = useState("");
  const offset = useRef(0);
  const apply = useCallback((d: ExamState) => {
    offset.current = d.attempt.now - Date.now();
    setSt(d);
  }, []);
  const call = useCallback(
    async (path: string, method = "GET") => {
      const r = await fetch(`${API}/pt/attempts/${attemptId}${path}`, { method, headers: H(token) });
      if (!r.ok) throw new Error(String(r.status));
      const d: ExamState = await r.json();
      apply(d);
      return d;
    },
    [attemptId, token, apply],
  );
  useEffect(() => {
    call("").catch(() => setError("Could not open this test. Please go back and try again."));
  }, [call]);
  useEffect(
    () => () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    },
    [],
  );
  useEffect(() => {
    if (st?.attempt.phase === "DONE") {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      onDone(attemptId);
    }
  }, [st?.attempt.phase, attemptId, onDone]);

  if (error)
    return (
      <div className="px-center">
        <p>{error}</p>
        <button className="bb-btn solid" onClick={onExit}>
          Back
        </button>
      </div>
    );
  if (!st)
    return (
      <div className="px-center">
        <p>Loading your test…</p>
      </div>
    );
  const ph = st.attempt.phase;
  if (ph === "COUNTDOWN")
    return (
      <Countdown
        name={st.attempt.testName}
        onCancel={onExit}
        onStart={async (fs) => {
          if (fs) {
            try {
              await document.documentElement.requestFullscreen?.();
            } catch {
              /* fullscreen is optional */
            }
          }
          try {
            await call("/begin", "POST");
          } catch {
            setError("Could not start the test.");
          }
        }}
      />
    );
  if (ph === "BETWEEN")
    return (
      <Between
        st={st}
        offsetRef={offset}
        onContinue={() => call("/continue", "POST").catch(() => setError("Could not continue."))}
        onExit={onExit}
      />
    );
  if (ph === "MODULE" && st.current)
    return (
      <ModuleView
        key={st.current.moduleId}
        st={st}
        offsetRef={offset}
        token={token}
        user={user}
        onSubmitted={(d) => apply(d)}
        onExit={onExit}
      />
    );
  return (
    <div className="px-center">
      <p>Finishing up…</p>
    </div>
  );
}

function Countdown({
  name,
  onStart,
  onCancel,
}: {
  name: string;
  onStart: (fullscreen: boolean) => void;
  onCancel: () => void;
}) {
  const [n, setN] = useState(10);
  const started = useRef(false);
  useEffect(() => {
    if (n <= 0) {
      if (!started.current) {
        started.current = true;
        onStart(false);
      }
      return;
    }
    const t = setTimeout(() => setN((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [n, onStart]);
  const go = (fs: boolean) => {
    if (started.current) return;
    started.current = true;
    onStart(fs);
  };
  // An installed app is already full screen and iPhone Safari cannot switch to it: neither has anything to choose
  const installed = typeof document !== "undefined" && document.documentElement.dataset.standalone === "1";
  const already = installed || (typeof document !== "undefined" && !document.fullscreenEnabled);
  return (
    <div className="px-center px-count" role="dialog" aria-label="Test starting">
      <div className="px-num" aria-hidden="true">
        {Math.max(0, n)}
      </div>
      <span className="px-sr" aria-live="polite">
        {n === 10 || n === 5 || (n > 0 && n <= 3) ? `${n} seconds` : ""}
      </span>
      <h1>{name}</h1>
      <h2>
        Your test starts in {Math.max(0, n)} second{n === 1 ? "" : "s"}
      </h2>
      <p>
        {installed
          ? "The app is already full screen, like the real Digital SAT. "
          : already
            ? "This browser cannot go full screen. Add the app to your Home Screen to get it. "
            : "This test runs full screen, like the real Digital SAT. "}
        There is no Check button and no explanations until the end. The timer starts when the first question appears.
      </p>
      <div className="px-actions">
        {already ? (
          <button className="bb-btn solid big" onClick={() => go(false)}>
            Start now
          </button>
        ) : (
          <>
            <button className="bb-btn solid big" onClick={() => go(true)}>
              Enter full screen and start
            </button>
            <button className="bb-btn ghost big" onClick={() => go(false)}>
              Start without full screen
            </button>
          </>
        )}
      </div>
      <button
        className="px-link"
        onClick={() => {
          started.current = true;
          onCancel();
        }}
      >
        Cancel
      </button>
    </div>
  );
}

function useNow(offsetRef: { current: number }) {
  const [now, setNow] = useState(() => Date.now() + offsetRef.current);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offsetRef.current), 250);
    return () => clearInterval(t);
  }, [offsetRef]);
  return now;
}

function Between({
  st,
  offsetRef,
  onContinue,
  onExit,
}: {
  st: ExamState;
  offsetRef: { current: number };
  onContinue: () => void;
  onExit: () => void;
}) {
  const now = useNow(offsetRef);
  const brk = st.attempt.breakUntil;
  const left = brk ? Math.max(0, Math.ceil((brk - now) / 1000)) : 0;
  const next = st.modules[st.attempt.currentIndex + 1];
  const fired = useRef(false);
  useEffect(() => {
    if (brk && left <= 0 && !fired.current) {
      fired.current = true;
      onContinue();
    }
  }, [brk, left, onContinue]);
  const done = st.modules.filter((m) => m.status === "SUBMITTED").length;
  return (
    <div className="px-center px-between">
      <span className="px-badge">
        {done} of {st.modules.length} modules complete
      </span>
      {brk ? (
        <>
          <h1>Take a break</h1>
          <div className="px-break" aria-live="off">
            {clock(left)}
          </div>
          <p>
            You can’t pause the test once it starts, but you can rest now. Your next section begins when this timer
            reaches zero, or whenever you press Resume.
          </p>
        </>
      ) : (
        <>
          <h1>Module complete</h1>
          <p>
            Great work.{" "}
            {next ? (
              <>
                Up next: <b>{next.name}</b> ({next.questionCount} questions
                {st.attempt.mode === "TIMED" ? `, ${plural(Math.round(next.durationSeconds / 60), "minute")}` : ""}).
                Its timer starts when you press Continue.
              </>
            ) : (
              ""
            )}
          </p>
        </>
      )}
      <div className="px-actions">
        <button
          className="bb-btn solid big"
          onClick={() => {
            fired.current = true;
            onContinue();
          }}
        >
          {brk ? "Resume testing" : "Continue"}
        </button>
        <button className="bb-btn ghost big" onClick={onExit}>
          Save and exit
        </button>
      </div>
    </div>
  );
}

function readDraft(key: string, questions: PQuestion[]): Map<number, Ans> {
  const answers = new Map<number, Ans>();
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!stored || typeof stored.expires !== "number" || stored.expires < Date.now()) {
      sessionStorage.removeItem(key);
      return answers;
    }
    for (const question of questions) {
      const answer = stored.answers?.[question.id];
      if (
        answer &&
        typeof answer.answer === "string" &&
        answer.answer.length <= 8 &&
        typeof answer.marked === "boolean" &&
        Array.isArray(answer.eliminated)
      ) {
        answers.set(question.id, {
          answer: answer.answer,
          marked: answer.marked,
          eliminated: answer.eliminated
            .filter((choice: unknown) => typeof choice === "string" && /^[A-D]$/.test(choice))
            .slice(0, 4),
        });
      }
    }
  } catch {
    // The exam still works with browser storage disabled.
  }
  return answers;
}

function ModuleView({
  st,
  offsetRef,
  token,
  user,
  onSubmitted,
  onExit,
}: {
  st: ExamState;
  offsetRef: { current: number };
  token: string;
  user: { id: number; name: string };
  onSubmitted: (d: ExamState) => void;
  onExit: () => void;
}) {
  const cur = st.current!;
  const mod: Mod = st.modules[st.attempt.currentIndex];
  const timed = st.attempt.mode === "TIMED";
  const { get } = useAssets(token);
  const [index, setIndex] = useState(0);
  const draftKey = `sat.exam.draft.v1:${user.id}:${st.attempt.id}:${cur.moduleId}:${cur.startedAt}`;
  const [draft] = useState(() => readDraft(draftKey, cur.questions));
  const [answers, setAnswers] = useState<Record<string, Ans>>(() => ({ ...cur.answers, ...Object.fromEntries(draft) }));
  const [page, setPage] = useState<"question" | "review">("question");
  const [navOpen, setNavOpen] = useState(false),
    [dirOpen, setDirOpen] = useState(false),
    [moreOpen, setMoreOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false),
    [refOpen, setRefOpen] = useState(false);
  const [timerHidden, setTimerHidden] = useState(false),
    [elimMode, setElimMode] = useState(false);
  const [confirm, setConfirm] = useState<null | "submit" | "exit">(null);
  const [busy, setBusy] = useState(false),
    [toast, setToast] = useState("");
  const [reporting, setReporting] = useState(false),
    [report, setReport] = useState({ category: "WRONG_KEY", note: "" });
  const reportBox = useDialog<HTMLElement>(reporting, () => setReporting(false));
  async function sendReport(questionId: number) {
    setReporting(false);
    try {
      const r = await fetch(`${API}/qb/questions/${questionId}/report`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(report),
        credentials: "include",
      });
      setToast(r.ok ? "Thanks, we’ll review this question." : "Could not send the report.");
    } catch {
      setToast("Could not send the report.");
    }
    setReport({ category: "WRONG_KEY", note: "" });
    setTimeout(() => setToast(""), 3000);
  }
  const now = useNow(offsetRef);
  const latest = useRef(answers);
  latest.current = answers;
  const dirty = useRef(new Set(draft.keys()));
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const q: PQuestion = cur.questions[index];
  const isMath = mod.section === "MATH";
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 3000);
  };

  const inFlight = useRef(new Map<number, Promise<"saved" | "failed" | "closed">>());
  const changes = useRef(new Map(draft));
  const persistDraft = useCallback(() => {
    try {
      if (changes.current.size) {
        sessionStorage.setItem(
          draftKey,
          JSON.stringify({
            expires: Date.now() + 24 * 60 * 60 * 1000,
            answers: Object.fromEntries(changes.current),
          }),
        );
      } else {
        sessionStorage.removeItem(draftKey);
      }
    } catch {
      // A browser can block session storage. Pending changes remain in memory.
    }
  }, [draftKey]);

  const send = useCallback(
    (qid: number) => {
      const existing = inFlight.current.get(qid);
      if (existing) return existing;
      const answer = changes.current.get(qid);
      if (!answer) return Promise.resolve("saved" as const);
      const request = (async () => {
        try {
          const r = await fetch(`${API}/pt/attempts/${st.attempt.id}/answers`, {
            method: "PUT",
            headers: J(token),
            body: JSON.stringify({ questionId: qid, ...answer }),
          });
          if (r.status === 409) {
            changes.current.clear();
            dirty.current.clear();
            persistDraft();
            return "closed" as const;
          }
          if (!r.ok) throw new Error();
          if (changes.current.get(qid) === answer) {
            changes.current.delete(qid);
            dirty.current.delete(qid);
            persistDraft();
          }
          return "saved" as const;
        } catch {
          return "failed" as const;
        } finally {
          inFlight.current.delete(qid);
        }
      })();
      inFlight.current.set(qid, request);
      return request;
    },
    [persistDraft, st.attempt.id, token],
  );

  useEffect(() => {
    const retryPending = () => {
      for (const qid of dirty.current) void send(qid);
    };
    retryPending();
    const retry = window.setInterval(retryPending, 2500);
    const pendingTimers = timers.current;
    return () => {
      clearInterval(retry);
      pendingTimers.forEach(clearTimeout);
      pendingTimers.clear();
    };
  }, [send]);

  const change = (patch: Partial<Ans>) => {
    const qid = q.id;
    const next = { ...(changes.current.get(qid) ?? latest.current[qid] ?? BLANK), ...patch };
    dirty.current.add(qid);
    changes.current.set(qid, next);
    persistDraft();
    setAnswers((a) => ({ ...a, [qid]: next }));
    const timer = timers.current.get(qid);
    if (timer) clearTimeout(timer);
    timers.current.set(
      qid,
      setTimeout(async () => {
        timers.current.delete(qid);
        if ((await send(qid)) === "failed") flash("Couldn’t save your last change. Retrying…");
      }, 350),
    );
  };

  const flushAll = useCallback(async () => {
    timers.current.forEach(clearTimeout);
    timers.current.clear();
    while (dirty.current.size) {
      const results = await Promise.all([...dirty.current].map(send));
      if (results.includes("failed")) throw new Error("Answers are still pending");
      if (results.includes("closed")) return;
    }
  }, [send]);

  const submit = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await flushAll();
      const r = await fetch(`${API}/pt/attempts/${st.attempt.id}/submit`, {
        method: "POST",
        headers: J(token),
        body: JSON.stringify({ moduleId: cur.moduleId }),
      });
      if (!r.ok) throw new Error();
      onSubmitted(await r.json());
    } catch {
      flash("Couldn’t submit. Check your connection and try again.");
      setBusy(false);
    }
  }, [busy, cur.moduleId, flushAll, st.attempt.id, token, onSubmitted]);

  // time's up: the server has already closed the module; just refresh state
  const remaining = timed
    ? Math.max(0, Math.ceil((cur.deadlineAt - now) / 1000))
    : Math.max(0, Math.floor((now - cur.startedAt) / 1000));
  const expired = useRef(false);
  useEffect(() => {
    if (timed && remaining <= 0 && !expired.current) {
      expired.current = true;
      setConfirm(null);
      submit();
    }
  }, [timed, remaining, submit]);
  useEffect(() => {
    if (timed && remaining === 300) flash("5 minutes remaining in this module.");
    if (timed && remaining === 60) flash("1 minute remaining.");
  }, [timed, remaining]);

  useEffect(() => {
    const h = () => {
      dirty.current.forEach((id) => {
        if (inFlight.current.has(id)) return;
        const a = changes.current.get(id) ?? latest.current[id] ?? BLANK;
        fetch(`${API}/pt/attempts/${st.attempt.id}/answers`, {
          method: "PUT",
          headers: J(token),
          body: JSON.stringify({ questionId: id, ...a }),
          keepalive: true,
        }).catch(() => {});
      });
    };
    window.addEventListener("pagehide", h);
    return () => window.removeEventListener("pagehide", h);
  }, [st.attempt.id, token]);
  // load every picture question of the module ahead, in small batches
  useEffect(
    () =>
      preload(
        cur.questions
          .filter((x) => !x.content)
          .flatMap((x) => [
            x.problemImageUrl,
            ...x.options.filter((o) => o.renderMode === "IMAGE").map((o) => o.imageUrl),
          ]),
        get,
      ),
    [cur.questions, get],
  );
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavOpen(false);
        setDirOpen(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const a = answers[q.id] ?? BLANK;
  const unanswered = cur.questions.filter((x) => !(answers[x.id]?.answer ?? "").trim()).length;
  const markedN = cur.questions.filter((x) => answers[x.id]?.marked).length;
  const goto = (i: number) => {
    setIndex(Math.min(Math.max(i, 0), cur.questions.length - 1));
    setPage("question");
    setNavOpen(false);
    setDirOpen(false);
    setMoreOpen(false);
  };
  const sectionTitle = useMemo(() => {
    const same = st.modules.filter((m) => m.section === mod.section);
    return `Section ${sectionNo(mod.section)}, Module ${same.findIndex((m) => m.id === mod.id) + 1}: ${mod.sectionName}`;
  }, [st.modules, mod]);
  const low = timed && remaining <= 60;
  const state = (x: PQuestion, i: number) => ({
    current: i === index && page === "question",
    answered: !!(answers[x.id]?.answer ?? "").trim(),
    review: !!answers[x.id]?.marked,
  });

  const submitBox = useDialog<HTMLElement>(confirm === "submit", () => setConfirm(null));
  const exitBox = useDialog<HTMLElement>(confirm === "exit", () => setConfirm(null));
  useLockPage(true);
  return (
    <div
      className="bb px-exam"
      onClick={() => {
        if (moreOpen) setMoreOpen(false);
      }}
    >
      <header className="bb-header">
        <div className="bb-title">
          <strong>{sectionTitle}</strong>
          <button
            className="bb-link"
            onClick={(e) => {
              e.stopPropagation();
              setDirOpen(!dirOpen);
              setNavOpen(false);
              setMoreOpen(false);
            }}
            aria-expanded={dirOpen}
          >
            Directions <span className="caret">{dirOpen ? "⌃" : "⌄"}</span>
          </button>
        </div>
        <div className="bb-timer">
          {timerHidden ? (
            <span className="bb-clock" aria-hidden>
              ◷
            </span>
          ) : (
            <strong className={low ? "px-low" : ""} aria-label={timed ? "Time remaining" : "Time elapsed"}>
              {clock(remaining)}
            </strong>
          )}
          <button className="bb-pill" onClick={() => setTimerHidden(!timerHidden)}>
            {timerHidden ? "Show" : "Hide"}
          </button>
        </div>
        <div className={`bb-tools${isMath ? "" : " solo"}`}>
          {isMath && (
            <button className={calcOpen ? "on" : ""} onClick={() => setCalcOpen(!calcOpen)} aria-pressed={calcOpen}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="2.5" width="16" height="19" rx="2.5" />
                <rect x="7" y="5.5" width="10" height="4" />
                <circle cx="8.5" cy="13" r="1" />
                <circle cx="12" cy="13" r="1" />
                <circle cx="15.5" cy="13" r="1" />
                <circle cx="8.5" cy="17" r="1" />
                <circle cx="12" cy="17" r="1" />
                <circle cx="15.5" cy="17" r="1" />
              </svg>
              <span>Calculator</span>
            </button>
          )}
          {isMath && (
            <button className={refOpen ? "on" : ""} onClick={() => setRefOpen(!refOpen)} aria-pressed={refOpen}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 20V4h16v16z" />
                <path d="M8 9l3 3-3 3M13 15h4" />
              </svg>
              <span>Reference</span>
            </button>
          )}
          <div className="bb-more-wrap">
            <button
              className={moreOpen ? "on" : ""}
              onClick={(e) => {
                e.stopPropagation();
                setMoreOpen(!moreOpen);
                setDirOpen(false);
                setNavOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="5" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="12" cy="19" r="1.6" />
              </svg>
              <span>More</span>
            </button>
            {moreOpen && (
              <div className="bb-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setPage("review");
                  }}
                >
                  Go to Review Page
                </button>
                <hr />
                <button
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    setMoreOpen(false);
                    setConfirm("exit");
                  }}
                >
                  Save and Exit
                </button>
              </div>
            )}
          </div>
        </div>
        {dirOpen && (
          <div className="bb-directions" role="dialog" aria-label="Directions" onClick={(e) => e.stopPropagation()}>
            <button className="bb-dir-x" onClick={() => setDirOpen(false)} aria-label="Close directions">
              ×
            </button>
            <h2>{sectionTitle}: Directions</h2>
            <p>
              The questions in this section assess a range of math skills. A calculator and a reference sheet are
              available for every question.
            </p>
            <p>
              Unless a question says otherwise: all variables and expressions represent real numbers; figures are drawn
              to scale; all figures lie in a plane; and the domain of a function <i>f</i> is the set of all real numbers{" "}
              <i>x</i> for which <i>f(x)</i> is a real number.
            </p>
            <p>
              <b>Multiple-choice questions:</b> choose the one correct answer.
            </p>
            <p>
              <b>Student-produced response questions:</b> type your answer in the box. You can enter a whole number, a
              decimal or a fraction.
            </p>
          </div>
        )}
      </header>

      <main
        className="bb-main"
        onClick={() => {
          setNavOpen(false);
          setDirOpen(false);
        }}
      >
        {page === "question" ? (
          <div className="bb-col" key={q.id}>
            <div className="bb-qbar">
              <b>{index + 1}</b>
              <button
                className={`bb-mark ${a.marked ? "on" : ""}`}
                onClick={() => change({ marked: !a.marked })}
                aria-pressed={a.marked}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 3h12v18l-6-4.5L6 21z" />
                </svg>
                Mark for Review
              </button>
              <button
                className="bb-report"
                onClick={() => setReporting(true)}
                title="Report a problem with this question"
              >
                ⚑ Report
              </button>
              {q.answerType === "MULTIPLE_CHOICE" && (
                <button
                  className={`bb-abc ${elimMode ? "on" : ""}`}
                  onClick={() => setElimMode(!elimMode)}
                  aria-pressed={elimMode}
                  title="Cross out answer choices"
                >
                  <s>ABC</s>
                </button>
              )}
            </div>
            <div className="bb-problem">
              {q.content ? (
                <Stem blocks={q.content.stem} />
              ) : (
                <Asset path={q.problemImageUrl} get={get} alt={`Question ${index + 1}`} />
              )}
            </div>
            {q.answerType === "MULTIPLE_CHOICE" ? (
              <div
                className="bb-choices"
                role="radiogroup"
                aria-label="Answer choices"
                onKeyDown={(e) => {
                  const next = arrowNav(e, ".bb-choice:not(.out) .bb-choice-main");
                  if (next?.getAttribute("aria-checked") === "false") next.click();
                }}
              >
                {q.options.map((o) => {
                  const out = a.eliminated.includes(o.choice),
                    sel = a.answer === o.choice;
                  return (
                    <div className={`bb-choice ${sel ? "selected" : ""} ${out ? "out" : ""}`} key={o.choice}>
                      <button
                        className="bb-choice-main"
                        role="radio"
                        aria-checked={sel}
                        onClick={() => change({ answer: sel ? "" : o.choice })}
                      >
                        <span className="bb-letter">{o.choice}</span>
                        <span className="bb-choice-body">
                          {q.content?.options[o.choice] ? (
                            <ChoiceBody rows={q.content.options[o.choice]} />
                          ) : o.renderMode === "TEXT" && o.text ? (
                            <span className="bb-text">{o.text}</span>
                          ) : (
                            <Asset path={o.imageUrl} get={get} alt={`Answer choice ${o.choice}`} />
                          )}
                        </span>
                      </button>
                      {elimMode && (
                        <button
                          className="bb-x"
                          onClick={() =>
                            change({
                              eliminated: out
                                ? a.eliminated.filter((x) => x !== o.choice)
                                : [...a.eliminated, o.choice],
                              answer: sel && !out ? "" : a.answer,
                            })
                          }
                          aria-label={out ? `Restore choice ${o.choice}` : `Cross out choice ${o.choice}`}
                        >
                          {out ? "Undo" : <s>{o.choice}</s>}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <label className="bb-numeric">
                <span>Enter your answer</span>
                <input
                  name="answer"
                  value={a.answer}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={6}
                  placeholder="Answer"
                  onChange={(e) => change({ answer: cleanAnswer(e.target.value) })}
                />
                <AnswerKeys onKey={(ch) => change({ answer: applyKey(a.answer, ch) })} />
                <div className="bb-preview">
                  <small>Answer preview:</small>
                  <b>{a.answer}</b>
                </div>
                <small>You can enter a decimal or a fraction (for example 3/4).</small>
              </label>
            )}
          </div>
        ) : (
          <div className="bb-col review">
            <h1>Check Your Work</h1>
            <p>You can jump to any question in this module. Once you submit, you can’t return to it.</p>
            <div className="bb-review-box">
              <header>
                <strong>{mod.name} Questions</strong>
                <div className="bb-legend">
                  <span>
                    <i className="dash" />
                    Unanswered
                  </span>
                  <span>
                    <i className="flag" />
                    For Review
                  </span>
                </div>
              </header>
              <div className="bb-grid big">
                {cur.questions.map((x, i) => {
                  const s = state(x, i);
                  return (
                    <button key={x.id} onClick={() => goto(i)} className={s.answered ? "answered" : ""}>
                      {i + 1}
                      {s.review && <u className="flag-icon" />}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="bb-review-note">
              {unanswered ? (
                <>
                  <b>{unanswered}</b> unanswered
                </>
              ) : (
                "All questions answered"
              )}
              {markedN ? (
                <>
                  {" "}
                  · <b>{markedN}</b> marked for review
                </>
              ) : null}
            </p>
          </div>
        )}
      </main>

      {navOpen && page === "question" && (
        <div className="bb-nav" role="dialog" aria-label="Question navigator" onClick={(e) => e.stopPropagation()}>
          <header>
            <strong>{mod.name} Questions</strong>
            <button onClick={() => setNavOpen(false)} aria-label="Close navigator">
              ×
            </button>
          </header>
          <div className="bb-legend">
            <span>
              <i className="pin" />
              Current
            </span>
            <span>
              <i className="dash" />
              Unanswered
            </span>
            <span>
              <i className="flag" />
              For Review
            </span>
          </div>
          <div className="bb-grid">
            {cur.questions.map((x, i) => {
              const s = state(x, i);
              return (
                <button
                  key={x.id}
                  onClick={() => goto(i)}
                  className={`${s.current ? "current" : ""} ${s.answered ? "answered" : ""}`}
                  aria-label={`Question ${i + 1}${s.answered ? ", answered" : ", unanswered"}${s.review ? ", marked for review" : ""}`}
                >
                  {s.current && <em className="pin-icon">●</em>}
                  {i + 1}
                  {s.review && <u className="flag-icon" />}
                </button>
              );
            })}
          </div>
          <button
            className="bb-review-link"
            onClick={() => {
              setPage("review");
              setNavOpen(false);
            }}
          >
            Go to Review Page
          </button>
        </div>
      )}

      <footer className="bb-footer">
        <div className="bb-name">{user.name}</div>
        {page === "question" ? (
          <button
            className="bb-counter"
            onClick={(e) => {
              e.stopPropagation();
              setNavOpen(!navOpen);
              setDirOpen(false);
              setMoreOpen(false);
            }}
            aria-expanded={navOpen}
          >
            <span className="q-long">
              Question {index + 1} of {cur.questions.length}
            </span>
            <span className="q-short">
              {index + 1} / {cur.questions.length}
            </span>{" "}
            <span>{navOpen ? "⌄" : "⌃"}</span>
          </button>
        ) : (
          <span />
        )}
        <div className="bb-actions">
          {page === "question" ? (
            <>
              <button
                className="bb-btn ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => goto(index - 1)}
                disabled={index === 0}
              >
                Back
              </button>
              <button
                className="bb-btn solid"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (index === cur.questions.length - 1 ? setPage("review") : goto(index + 1))}
              >
                {index === cur.questions.length - 1 ? "Review" : "Next"}
              </button>
            </>
          ) : (
            <>
              <button className="bb-btn ghost" onClick={() => goto(cur.questions.length - 1)}>
                Back
              </button>
              <button className="bb-btn solid" onClick={() => setConfirm("submit")}>
                Submit module
              </button>
            </>
          )}
        </div>
      </footer>

      {isMath && <DesmosPanel open={calcOpen} onClose={() => setCalcOpen(false)} />}
      {isMath && <ReferencePanel open={refOpen} onClose={() => setRefOpen(false)} />}
      {toast && (
        <div className="bb-toast" role="alert">
          {toast}
        </div>
      )}
      {reporting && (
        <div className="bb-modal-back" onClick={() => setReporting(false)}>
          <section
            className="bb-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Report question"
            tabIndex={-1}
            ref={reportBox}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2>Report this question</h2>
              <button onClick={() => setReporting(false)} aria-label="Close">
                ×
              </button>
            </header>
            <div className="bb-report-form">
              {[
                ["WRONG_KEY", "The answer key looks wrong"],
                ["TYPO", "Typo or unclear wording"],
                ["IMAGE", "Image is missing or unreadable"],
                ["OTHER", "Something else"],
              ].map(([v, l]) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="exam-report"
                    checked={report.category === v}
                    onChange={() => setReport({ ...report, category: v })}
                  />{" "}
                  {l}
                </label>
              ))}
              <textarea
                value={report.note}
                onChange={(e) => setReport({ ...report, note: e.target.value })}
                placeholder="Tell us more (optional)"
                maxLength={1000}
              />
            </div>
            <div className="bb-modal-actions">
              <button className="bb-btn ghost" onClick={() => setReporting(false)}>
                Cancel
              </button>
              <button className="bb-btn solid" onClick={() => sendReport(q.id)}>
                Send report
              </button>
            </div>
          </section>
        </div>
      )}
      {confirm === "submit" && (
        <div className="bb-modal-back" onClick={() => setConfirm(null)}>
          <section
            className="bb-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Submit module"
            tabIndex={-1}
            ref={submitBox}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2>Submit this module?</h2>
              <button onClick={() => setConfirm(null)} aria-label="Close">
                ×
              </button>
            </header>
            <p>
              {unanswered
                ? `You have ${unanswered} unanswered question${unanswered === 1 ? "" : "s"}. `
                : "You answered every question. "}
              After you submit, you can’t go back to this module.
            </p>
            <div className="bb-modal-actions">
              <button className="bb-btn ghost" onClick={() => setConfirm(null)}>
                Keep working
              </button>
              <button className="bb-btn solid" disabled={busy} onClick={submit}>
                {busy ? "Submitting…" : "Submit module"}
              </button>
            </div>
          </section>
        </div>
      )}
      {confirm === "exit" && (
        <div className="bb-modal-back" onClick={() => setConfirm(null)}>
          <section
            className="bb-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Save and exit"
            tabIndex={-1}
            ref={exitBox}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <h2>Save and exit?</h2>
              <button onClick={() => setConfirm(null)} aria-label="Close">
                ×
              </button>
            </header>
            <p>
              Your answers are saved.{" "}
              {timed
                ? "The timer keeps running on our server, so use this only if you must leave. If time runs out, the module is submitted with the answers you saved."
                : "You can continue this test later from Practice Tests."}
            </p>
            <div className="bb-modal-actions">
              <button className="bb-btn ghost" onClick={() => setConfirm(null)}>
                Keep working
              </button>
              <button
                className="bb-btn solid"
                onClick={async () => {
                  try {
                    await flushAll();
                    onExit();
                  } catch {
                    setConfirm(null);
                    flash("Some answers are still saving. Try again in a moment.");
                  }
                }}
              >
                Save and exit
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
