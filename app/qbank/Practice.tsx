"use client";
import { AnswerKeys, applyKey, cleanAnswer } from "../shared/AnswerKeys";
import KeyEditor from "../shared/KeyEditor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API } from "../config";
import { Asset, useAssets } from "../shared/assets";
import { ChoiceBody, Rationale, Stem } from "../shared/QContent";
import DesmosHost from "./DesmosHost";
import FloatingPanel from "../tests/FloatingPanel";
import { ReferenceSheet } from "../tests/ReferencePanel";
import { copyFor, type Copy } from "../shell/student-copy";
import { type QDetail, type QItem, type Launch, auth, jsonHeaders, fmt, pausedText } from "./types";

import { useLockPage } from "../shared/useLockPage";
export type Session = {
  id: number;
  skill: string;
  ordinal: number;
  firstTry: boolean | null;
  attempts: number;
  solved: boolean;
  seconds: number;
};
const TOUR_KEY = "qb-tour-v1";
const TOUR = [
  {
    sel: "calc",
    title: "Desmos calculator",
    body: "The same graphing calculator you get on test day. It opens beside the question and keeps your work.",
  },
  { sel: "ref", title: "Reference sheet", body: "Formulas from the exam sheet are always one click away." },
  {
    sel: "choices",
    title: "Check your answer",
    body: "Pick an answer and press Check. If it’s wrong you can try again; the key stays hidden until you open the Explanation.",
  },
  { sel: "mark", title: "Mark for review", body: "Flag a question to find it later in your Saved list." },
];

function useTimer(initial: number, paused: boolean) {
  const [seconds, setSeconds] = useState(initial);
  useEffect(() => {
    setSeconds(initial);
  }, [initial]);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);
  return [seconds, setSeconds] as const;
}

export default function Practice({
  token,
  isAdmin = false,
  launch,
  queue,
  startIndex = 0,
  onExit,
  onFinish,
  t = copyFor("EN").qb,
}: {
  t?: Copy["qb"];
  token: string;
  isAdmin?: boolean;
  launch: Launch;
  queue: QItem[];
  startIndex?: number;
  onExit: () => void;
  onFinish: (s: Session[]) => void;
}) {
  const { get, forget } = useAssets(token);
  const [index, setIndex] = useState(startIndex);
  const [detail, setDetail] = useState<QDetail | null>(null);
  const cache = useRef(new Map<number, QDetail>());
  const [answer, setAnswer] = useState("");
  const [popped, setPopped] = useState(0); // the question just answered correctly
  const [busy, setBusy] = useState(false);
  const [elim, setElim] = useState<Record<number, string[]>>({});
  const [elimMode, setElimMode] = useState(false);
  const [tool, setTool] = useState<null | "calc" | "ref">(null);
  const [floating, setFloating] = useState(false);
  const [dockW, setDockW] = useState(46);
  const [explainOpen, setExplainOpen] = useState(false);
  // On a wide screen the explanation opens beside the question; the choice is remembered in this browser.
  const [pinned, setPinnedRaw] = useState(() => {
    try {
      const v = localStorage.getItem("qb-expl-side");
      if (v !== null) return v === "1";
    } catch {
      /* ignore */
    }
    return typeof window !== "undefined" && window.innerWidth >= 1180;
  });
  const setPinned = (v: boolean) => {
    setPinnedRaw(v);
    try {
      localStorage.setItem("qb-expl-side", v ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  const [dockFull, setDockFull] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [navOpen, setNavOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false),
    [keyOpen, setKeyOpen] = useState(false);
  const [report, setReport] = useState({ category: "WRONG_KEY", note: "" });
  const [paused, setPaused] = useState(false);
  const [mistakeAsk, setMistakeAsk] = useState(() => {
    try {
      return localStorage.getItem("qb-why-off") !== "1";
    } catch {
      return true;
    }
  });
  const [why, setWhy] = useState<Record<string, string>>({});
  const whyOf = (id: number) => why[`${id}:${state?.attempts ?? 0}`];
  function tellWhy(reason: string) {
    if (!detail) return;
    setWhy((w) => ({ ...w, [`${detail.id}:${state?.attempts ?? 0}`]: reason }));
    fetch(`${API}/qb/questions/${detail.id}/mistake`, {
      method: "POST",
      headers: jsonHeaders(token),
      body: JSON.stringify({ reason }),
    }).catch(() => {});
  }
  const [timerHidden, setTimerHidden] = useState(false);
  const [toast, setToast] = useState("");
  const [tour, setTour] = useState<number | null>(null);
  const [live, setLive] = useState<Record<number, { status: string; saved: boolean }>>({});
  const session = useRef(new Map<number, Session>());
  const calcState = useRef<any>(null);
  const item = queue[index];
  const [seconds] = useTimer(
    detail?.state.seconds ?? 0,
    paused || !!(tour !== null) || !detail || (!!detail.state.solved && false),
  );
  const secondsRef = useRef(0);
  secondsRef.current = seconds;
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2600);
  };

  // first-visit tour
  // The "seen" mark lives on the account (so it follows the student to other devices) and in this browser (so it works offline).
  useEffect(() => {
    let seenHere = false;
    try {
      seenHere = !!localStorage.getItem(TOUR_KEY);
    } catch {
      /* ignore */
    }
    if (seenHere) return;
    fetch(`${API}/flags`)
      .then((r) => (r.ok ? r.json() : []))
      .then((flags: string[]) => {
        if (!flags.includes(TOUR_KEY)) setTour(0);
      })
      .catch(() => setTour(0));
  }, []);
  const endTour = () => {
    setTour(null);
    try {
      localStorage.setItem(TOUR_KEY, "1");
    } catch {
      /* ignore */
    }
    fetch(`${API}/flags/${TOUR_KEY}`, { method: "PUT" }).catch(() => {});
  };

  // load the current question (+ prefetch neighbours)
  const loadDetail = useCallback(
    async (id: number) => {
      const hit = cache.current.get(id);
      if (hit) return hit;
      const r = await fetch(`${API}/qb/questions/${id}`, { headers: auth(token) });
      if (!r.ok) throw new Error(await pausedText(r, "load"));
      const d: QDetail = await r.json();
      cache.current.set(id, d);
      return d;
    },
    [token],
  );
  useEffect(() => {
    if (!item) return;
    let alive = true;
    setDetail(null);
    setAnswer("");
    setPopped(0);
    setExplainOpen(false);
    loadDetail(item.id)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
      })
      .catch(
        (e) => alive && flash(e instanceof Error && e.message !== "load" ? e.message : "Could not load this question."),
      );
    [queue[index + 1], queue[index - 1]].forEach(
      (q) =>
        q &&
        loadDetail(q.id)
          .then((d) => {
            if (d.content) return;
            get(d.problemImageUrl).catch(() => {});
            d.options.filter((o) => o.renderMode === "IMAGE").forEach((o) => get(o.imageUrl).catch(() => {}));
          })
          .catch(() => {}),
    );
    return () => {
      alive = false;
    };
  }, [index, item, loadDetail, queue, get]);
  useEffect(() => {
    if (detail && !detail.content) {
      get(detail.problemImageUrl).catch(() => {});
      detail.options.filter((o) => o.renderMode === "IMAGE").forEach((o) => get(o.imageUrl).catch(() => {}));
    }
  }, [detail, get]);

  // pause when the tab is hidden
  useEffect(() => {
    const h = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, []);

  const saveSeconds = useCallback(
    (id: number | undefined, keepalive = false) => {
      if (!id) return;
      fetch(`${API}/qb/questions/${id}/state`, {
        method: "PUT",
        headers: jsonHeaders(token),
        body: JSON.stringify({ seconds: secondsRef.current }),
        keepalive,
      }).catch(() => {});
      const c = cache.current.get(id);
      if (c) c.state.seconds = secondsRef.current;
      const s = session.current.get(id);
      if (s) s.seconds = secondsRef.current;
    },
    [token],
  );
  const leave = useCallback(() => {
    saveSeconds(item?.id);
  }, [saveSeconds, item]);
  useEffect(() => {
    const h = () => saveSeconds(item?.id, true);
    window.addEventListener("pagehide", h);
    return () => window.removeEventListener("pagehide", h);
  }, [saveSeconds, item]);

  const go = (i: number) => {
    leave();
    setIndex(Math.min(Math.max(i, 0), queue.length - 1));
    setNavOpen(false);
    setMoreOpen(false);
  };
  const finish = () => {
    leave();
    onFinish([...session.current.values()]);
  };
  const exit = () => {
    leave();
    onExit();
  };

  const state = detail?.state;
  const solved = !!state?.solved;
  const attemptsShown = state?.attempts ?? 0;
  const wrongSet = useMemo(() => new Set(state?.wrongAnswers ?? []), [state]);

  async function check() {
    if (!detail || !answer.trim() || busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/qb/questions/${detail.id}/check`, {
        method: "POST",
        headers: jsonHeaders(token),
        body: JSON.stringify({ answer: answer.trim(), seconds, confidence: state?.confidence ?? undefined }),
      });
      if (!r.ok) throw new Error();
      const c = await r.json();
      const next: QDetail = {
        ...detail,
        state: {
          ...detail.state,
          attempts: c.attempt,
          solved: detail.state.solved || c.correct,
          lastAnswer: answer.trim(),
          lastCorrect: c.correct,
          wrongAnswers: c.correct ? detail.state.wrongAnswers : [...detail.state.wrongAnswers, answer.trim()],
          correctAnswer: c.correct ? c.correctAnswer : detail.state.correctAnswer,
          explanationUnlocked: true,
          seconds,
        },
      };
      cache.current.set(detail.id, next);
      setDetail(next);
      forget(`/api/tests/questions/${detail.id}/asset/explanation`);
      session.current.set(detail.id, {
        id: detail.id,
        skill: detail.skill,
        ordinal: detail.ordinal,
        firstTry: session.current.get(detail.id)?.firstTry ?? c.correct,
        attempts: c.attempt,
        solved: next.state.solved,
        seconds,
      });
      setLive((l) => ({
        ...l,
        [detail.id]: { status: next.state.solved ? "RIGHT" : "WRONG", saved: next.state.saved },
      }));
      if (!c.correct) setAnswer("");
      else setPopped(detail.id);
    } catch {
      flash("Could not check the answer. Please try again.");
    }
    setBusy(false);
  }
  async function toggleExplain() {
    if (explainOpen) {
      setExplainOpen(false);
      return;
    }
    setExplainOpen(true);
    if (detail && !detail.state.explanationAnswer) {
      try {
        cache.current.delete(detail.id);
        const d = await loadDetail(detail.id);
        setDetail((cur) =>
          cur && cur.id === d.id
            ? { ...cur, state: { ...cur.state, explanationAnswer: d.state.explanationAnswer } }
            : cur,
        );
      } catch {
        /* the explanation still shows without the key card */
      }
    }
  }
  async function patchState(body: Record<string, unknown>) {
    if (!detail) return;
    const next = { ...detail, state: { ...detail.state, ...body } as QDetail["state"] };
    cache.current.set(detail.id, next);
    setDetail(next);
    if ("saved" in body)
      setLive((l) => ({ ...l, [detail.id]: { status: l[detail.id]?.status ?? item.status, saved: !!body.saved } }));
    fetch(`${API}/qb/questions/${detail.id}/state`, {
      method: "PUT",
      headers: jsonHeaders(token),
      body: JSON.stringify(body),
    }).catch(() => flash("Could not save that change."));
  }
  async function sendReport() {
    if (!detail) return;
    const r = await fetch(`${API}/qb/questions/${detail.id}/report`, {
      method: "POST",
      headers: jsonHeaders(token),
      body: JSON.stringify(report),
    });
    setReportOpen(false);
    setReport({ category: "WRONG_KEY", note: "" });
    flash(r.ok ? "Thanks, we’ll review this question." : "Could not send the report.");
  }
  const toggleElim = (c: string) => {
    if (!detail) return;
    setElim((e) => {
      const cur = new Set(e[detail.id] || []);
      if (cur.has(c)) cur.delete(c);
      else cur.add(c);
      return { ...e, [detail.id]: [...cur] };
    });
    if (answer === c) setAnswer("");
  };

  // keyboard: Esc closes popovers
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavOpen(false);
        setMoreOpen(false);
        setReportOpen(false);
        setExplainOpen(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // keyboard shortcuts: A-D choose, Enter checks, arrows move between questions, E toggles the explanation
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || !detail || paused || tour !== null || reportOpen) return;
      const k = e.key.toUpperCase();
      if (detail.answerType === "MULTIPLE_CHOICE" && ["A", "B", "C", "D"].includes(k) && !solved) setAnswer(k);
      else if (e.key === "Enter" && answer.trim() && !solved) {
        e.preventDefault();
        check();
      } else if (e.key === "Enter" && solved && index < queue.length - 1) {
        e.preventDefault();
        go(index + 1);
      } else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (k === "E" && state?.explanationUnlocked) toggleExplain();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  useLockPage(true);
  const statusOf = (q: QItem) => live[q.id]?.status ?? q.status,
    savedOf = (q: QItem) => live[q.id]?.saved ?? q.saved;
  const last = index === queue.length - 1;
  if (!item)
    return (
      <div className="page">
        <div className="empty">No questions in this session.</div>
        <button className="primary" onClick={onExit}>
          Back
        </button>
      </div>
    );

  const toolContent =
    tool === "calc" ? (
      <DesmosHost saved={calcState} />
    ) : (
      <div className="qp-ref">
        <ReferenceSheet />
      </div>
    );
  const docked = tool && !floating;
  const tourStep = tour !== null ? TOUR[tour] : null;

  return (
    <div
      className="qp"
      onClick={() => {
        if (moreOpen) setMoreOpen(false);
      }}
    >
      <header className="qp-top">
        <button className="qp-back" onClick={exit}>
          ← Back
        </button>
        <div className="qp-title">
          <strong>{launch.title}</strong>
          <small>{detail?.skill ?? item.skill}</small>
        </div>
        <div className="qp-timer" aria-label="Time on this question">
          {timerHidden ? <span>Timer hidden</span> : <b>{fmt(seconds)}</b>}
          <button
            onClick={() => setPaused(!paused)}
            aria-label={paused ? "Resume timer" : "Pause timer"}
            title={paused ? "Resume" : "Pause"}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden>
              {paused ? (
                <path d="M7 4v16l13-8z" />
              ) : (
                <>
                  <rect x="5" y="4" width="5" height="16" rx="1" />
                  <rect x="14" y="4" width="5" height="16" rx="1" />
                </>
              )}
            </svg>
          </button>
          <button onClick={() => setTimerHidden(!timerHidden)}>{timerHidden ? "Show" : "Hide"}</button>
        </div>
        <div className="qp-tools">
          <button
            data-tour="calc"
            className={tool === "calc" ? "on" : ""}
            onClick={() => {
              setFloating(false);
              setTool(tool === "calc" ? null : "calc");
            }}
          >
            <svg viewBox="0 0 24 24">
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
          <button
            data-tour="ref"
            className={tool === "ref" ? "on" : ""}
            onClick={() => {
              setFloating(false);
              setTool(tool === "ref" ? null : "ref");
            }}
          >
            <svg viewBox="0 0 24 24">
              <path d="M4 20V4h16v16z" />
              <path d="M8 9l3 3-3 3M13 15h4" />
            </svg>
            <span>Reference</span>
          </button>
          <div className="qp-more">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMoreOpen(!moreOpen);
              }}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
            >
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="5" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="12" cy="19" r="1.6" />
              </svg>
              <span>More</span>
            </button>
            {moreOpen && (
              <div className="qp-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setTour(0);
                  }}
                >
                  Replay the tour
                </button>
                <div className="qp-keys">
                  <b>Shortcuts</b>
                  <span>
                    <kbd>A</kbd>–<kbd>D</kbd> choose
                  </span>
                  <span>
                    <kbd>Enter</kbd> check / next
                  </span>
                  <span>
                    <kbd>←</kbd> <kbd>→</kbd> move
                  </span>
                  <span>
                    <kbd>E</kbd> explanation
                  </span>
                </div>
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    finish();
                  }}
                >
                  Finish session
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="qp-progressbar" aria-hidden>
        <i style={{ width: `${Math.round(((index + (solved ? 1 : 0)) / queue.length) * 100)}%` }} />
      </div>
      <div className="qp-body">
        {docked && (
          <>
            <aside className={`qp-dock ${dockFull ? "full" : ""}`} style={{ width: `${dockW}%` }}>
              <header>
                <strong>{tool === "calc" ? "Calculator" : "Reference"}</strong>
                <span>
                  <button className="qp-dock-fs" onClick={() => setDockFull(!dockFull)} aria-pressed={dockFull}>
                    {dockFull ? t.calcSplit : t.calcFull}
                  </button>
                  <button onClick={() => setFloating(true)} title="Open in a floating window">
                    Pop out
                  </button>
                  <button onClick={() => setTool(null)} aria-label="Close tool">
                    ×
                  </button>
                </span>
              </header>
              <div className="qp-dock-body">{toolContent}</div>
            </aside>
            <div
              className="qp-split"
              role="separator"
              aria-orientation="vertical"
              onPointerDown={(e) => {
                const startX = e.clientX,
                  startW = dockW,
                  total = (e.currentTarget.parentElement as HTMLElement).clientWidth;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                const move = (ev: PointerEvent) =>
                  setDockW(Math.min(70, Math.max(25, startW + ((ev.clientX - startX) / total) * 100)));
                const up = () => {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
            />
          </>
        )}
        <main className="qp-main">
          {paused && !tourStep && (
            <div className="qp-paused" role="alertdialog" aria-label="Paused">
              <div>
                <h3>Paused</h3>
                <p>The timer is stopped. Resume when you’re ready.</p>
                <button className="bb-btn solid" onClick={() => setPaused(false)} autoFocus>
                  Resume
                </button>
              </div>
            </div>
          )}
          {!detail ? (
            <div className="qp-col">
              <div className="bb-skeleton" style={{ height: 140 }} />
            </div>
          ) : (
            <div className="qp-col">
              <div className="qp-qbar">
                <b>{index + 1}</b>
                <span className="qp-pill">{detail.difficulty || "—"}</span>
                <button
                  data-tour="mark"
                  className={`qp-flag ${state?.saved ? "on" : ""}`}
                  onClick={() => patchState({ saved: !state?.saved })}
                  aria-pressed={!!state?.saved}
                >
                  <svg viewBox="0 0 24 24">
                    <path d="M6 3h12v18l-6-4.5L6 21z" />
                  </svg>
                  Mark for Review
                </button>
                <span className="qp-sp" />
                <button className="qp-ghost" onClick={() => setReportOpen(true)} aria-label="Report">
                  ⚑ <span className="qp-lbl">Report</span>
                </button>
                {isAdmin && (
                  <button className="qp-ghost" onClick={() => setKeyOpen(true)}>
                    ✎ Answer key
                  </button>
                )}
                {detail.answerType === "MULTIPLE_CHOICE" && (
                  <button
                    className={`qp-abc ${elimMode ? "on" : ""}`}
                    onClick={() => setElimMode(!elimMode)}
                    aria-pressed={elimMode}
                    title="Cross out answer choices"
                  >
                    <s>ABC</s>
                  </button>
                )}
              </div>
              <div className="qp-problem">
                {detail.content ? (
                  <Stem blocks={detail.content.stem} />
                ) : (
                  <Asset path={detail.problemImageUrl} get={get} alt={`Question ${detail.ordinal}`} />
                )}
              </div>
              {attemptsShown > 0 && !solved && (
                <p className="qp-attempt" role="status">
                  Attempt {attemptsShown} · not quite. Try again, or open the Explanation.
                </p>
              )}
              {attemptsShown > 0 && !solved && state?.lastCorrect === false && mistakeAsk && (
                <div className="qp-why" role="group" aria-label="Why was it wrong?">
                  <span>What kind of mistake was that?</span>
                  {(
                    [
                      ["CONCEPT", "Didn’t know the concept"],
                      ["SLIP", "Knew it, just slipped"],
                      ["MISREAD", "Misread the question"],
                      ["TIME", "Ran out of time"],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} className={whyOf(detail.id) === k ? "on" : ""} onClick={() => tellWhy(k)}>
                      {l}
                    </button>
                  ))}
                  <button
                    className="x"
                    onClick={() => {
                      try {
                        localStorage.setItem("qb-why-off", "1");
                      } catch {
                        /* ignore */
                      }
                      setMistakeAsk(false);
                    }}
                    title="Stop asking"
                    aria-label="Stop asking"
                  >
                    ×
                  </button>
                </div>
              )}
              {solved && (
                <p className="qp-attempt ok" role="status">
                  Correct{state?.attempts && state.attempts > 1 ? ` on attempt ${state.attempts}` : " on the first try"}
                  .
                </p>
              )}
              {detail.answerType === "MULTIPLE_CHOICE" ? (
                <div data-tour="choices" className="qp-choices" role="radiogroup" aria-label="Answer choices">
                  {detail.options.map((o) => {
                    const out = (elim[detail.id] || []).includes(o.choice),
                      sel = answer === o.choice,
                      wasWrong = wrongSet.has(o.choice),
                      right = solved && state?.correctAnswer === o.choice;
                    return (
                      <div
                        key={o.choice}
                        className={`qp-choice ${sel ? "selected" : ""} ${out ? "out" : ""} ${wasWrong ? "wrong" : ""} ${right ? "right" : ""} ${right && popped === detail.id ? "pop" : ""}`}
                      >
                        <button
                          className="qp-choice-main"
                          role="radio"
                          aria-checked={sel}
                          disabled={solved}
                          onClick={() => setAnswer(o.choice)}
                        >
                          <span className="bb-letter">{right ? "✓" : wasWrong ? "✕" : o.choice}</span>
                          <span className="bb-choice-body">
                            {detail.content?.options[o.choice] ? (
                              <ChoiceBody rows={detail.content.options[o.choice]} />
                            ) : o.renderMode === "TEXT" && o.text ? (
                              <span className="bb-text">{o.text}</span>
                            ) : (
                              <Asset path={o.imageUrl} get={get} alt={`Answer choice ${o.choice}`} />
                            )}
                          </span>
                          {sel && !solved && (
                            <span
                              className="qp-inline-check"
                              role="button"
                              tabIndex={0}
                              aria-label="Check answer"
                              onClick={(e) => {
                                e.stopPropagation();
                                check();
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.stopPropagation();
                                  check();
                                }
                              }}
                            >
                              {busy ? "…" : "Check"}
                            </span>
                          )}
                        </button>
                        {elimMode && !solved && (
                          <button
                            className="qp-x"
                            onClick={() => toggleElim(o.choice)}
                            aria-label={out ? `Restore ${o.choice}` : `Cross out ${o.choice}`}
                          >
                            {out ? "Undo" : <s>{o.choice}</s>}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div data-tour="choices" className="qp-numeric">
                  <label>
                    <span>Enter your answer</span>
                    <div className="qp-numrow">
                      <input
                        value={solved ? (state?.correctAnswer ?? answer) : answer}
                        disabled={solved}
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={6}
                        placeholder="Answer"
                        onChange={(e) => setAnswer(cleanAnswer(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") check();
                        }}
                      />
                      {!solved && (
                        <button className="qp-inline-check solid" onClick={check} disabled={!answer.trim() || busy}>
                          {busy ? "…" : "Check"}
                        </button>
                      )}
                    </div>
                    {!solved && <AnswerKeys onKey={(ch) => setAnswer(applyKey(answer, ch))} />}
                    <small>You can enter a decimal or a fraction (for example 3/4).</small>
                  </label>
                </div>
              )}
            </div>
          )}
        </main>
        {explainOpen && detail && state?.explanationUnlocked && (
          <aside
            className={`qp-explain ${pinned && !docked ? "pinned" : ""} ${docked ? "with-dock" : ""}`}
            style={docked ? ({ "--dockw": `${dockW}%` } as React.CSSProperties) : undefined}
            aria-label="Explanation"
          >
            <header>
              <strong>Explanation</strong>
              <button className="qp-backq" onClick={() => setExplainOpen(false)}>
                ← {t.backToQuestion}
              </button>
              <span>
                <button
                  aria-label="Smaller text"
                  onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))}
                  disabled={zoom <= 1}
                >
                  A−
                </button>
                <button
                  aria-label="Larger text"
                  onClick={() => setZoom((z) => Math.min(2, +(z + 0.25).toFixed(2)))}
                  disabled={zoom >= 2}
                >
                  A+
                </button>
                <button className="qp-pin" onClick={() => setPinned(!pinned)}>
                  {pinned ? t.explainOver : t.explainSide}
                </button>
                <button aria-label="Close explanation" onClick={() => setExplainOpen(false)}>
                  ×
                </button>
              </span>
            </header>
            <div className="qp-explain-body">
              {(state.explanationAnswer || state.correctAnswer) && (
                <div className="qp-key">
                  <span className="qp-key-badge">
                    {(state.explanationAnswer || state.correctAnswer)!.length === 1
                      ? state.explanationAnswer || state.correctAnswer
                      : "✓"}
                  </span>
                  <div>
                    <small>Correct answer</small>
                    <b>
                      {detail.answerType === "NUMERIC"
                        ? state.explanationAnswer || state.correctAnswer
                        : `Choice ${state.explanationAnswer || state.correctAnswer}`}
                    </b>
                  </div>
                </div>
              )}
              <h3 className="qp-why">Why</h3>
              {detail.content ? (
                <div className="qp-text-expl" style={{ fontSize: `${zoom}em` }}>
                  <Rationale
                    token={token}
                    questionId={detail.id}
                    labels={{ fail: t.explainFail, none: t.explainNone, retry: t.retry }}
                    fallback={
                      <div className="qp-paper">
                        <div className="qp-paper-in" style={{ width: `${Math.round(100 * zoom)}%` }}>
                          <Asset
                            path={`/api/tests/questions/${detail.id}/asset/explanation`}
                            get={get}
                            alt={`Explanation for question ${detail.ordinal}`}
                            retry={{ fail: t.imageFail, label: t.retry }}
                          />
                        </div>
                      </div>
                    }
                  />
                </div>
              ) : (
                <div className="qp-paper">
                  <div className="qp-paper-in" style={{ width: `${Math.round(100 * zoom)}%` }}>
                    <Asset
                      path={`/api/tests/questions/${detail.id}/asset/explanation`}
                      get={get}
                      alt={`Explanation for question ${detail.ordinal}`}
                      retry={{ fail: t.imageFail, label: t.retry }}
                    />
                  </div>
                </div>
              )}
              <p className="qp-explain-foot">
                Spotted a mistake? Use <b>Report</b> on the question.
              </p>
            </div>
          </aside>
        )}
      </div>

      {tool && floating && (
        <FloatingPanel
          title={tool === "calc" ? "Calculator" : "Reference"}
          open
          onClose={() => {
            setTool(null);
            setFloating(false);
          }}
          initial={{ x: 120, y: 110, w: 520, h: 560 }}
          className={tool === "calc" ? "bb-calc" : "bb-ref"}
        >
          <div style={{ position: "relative", height: "100%" }}>
            {toolContent}
            <button className="qp-dockback" onClick={() => setFloating(false)}>
              Dock
            </button>
          </div>
        </FloatingPanel>
      )}

      {navOpen && (
        <div
          className="qp-nav"
          role="dialog"
          aria-label="Questions in this session"
          onClick={(e) => e.stopPropagation()}
        >
          <header>
            <strong>Questions in this session</strong>
            <button onClick={() => setNavOpen(false)} aria-label="Close">
              ×
            </button>
          </header>
          <div className="bb-legend">
            <span>
              <i className="dash" />
              New
            </span>
            <span>
              <i className="okk" />
              Correct
            </span>
            <span>
              <i className="bad" />
              Wrong
            </span>
            <span>
              <i className="flag" />
              Marked
            </span>
          </div>
          <div className="qp-grid">
            {queue.map((q, i) => (
              <button
                key={q.id}
                className={`${i === index ? "current" : ""} ${statusOf(q).toLowerCase()} ${savedOf(q) ? "marked" : ""}`}
                onClick={() => go(i)}
              >
                {i + 1}
                {savedOf(q) && <u className="flag-icon" />}
              </button>
            ))}
          </div>
        </div>
      )}

      <footer className="qp-foot">
        <button
          className="qp-counter"
          onClick={(e) => {
            e.stopPropagation();
            setNavOpen(!navOpen);
          }}
          aria-expanded={navOpen}
        >
          Question {index + 1} of {queue.length} <span>{navOpen ? "⌄" : "⌃"}</span>
        </button>
        <div className="qp-foot-mid">
          <span className="qp-conf" role="group" aria-label="How sure are you?">
            <button
              className={state?.confidence === "SURE" ? "on" : ""}
              onClick={() => patchState({ confidence: state?.confidence === "SURE" ? null : "SURE" })}
              disabled={!detail}
            >
              Sure
            </button>
            <button
              className={state?.confidence === "UNSURE" ? "on" : ""}
              onClick={() => patchState({ confidence: state?.confidence === "UNSURE" ? null : "UNSURE" })}
              disabled={!detail}
            >
              Unsure
            </button>
          </span>
          <button
            className="qp-expl"
            disabled={!state?.explanationUnlocked}
            onClick={toggleExplain}
            title={
              state?.explanationUnlocked ? "Show the explanation" : "Check an answer first to unlock the explanation"
            }
          >
            💡 {explainOpen ? "Hide explanation" : "Explanation"}
          </button>
        </div>
        <div className="qp-actions">
          <button className="bb-btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>
            Back
          </button>
          <button className={`bb-btn solid ${solved ? "ready" : ""}`} onClick={() => (last ? finish() : go(index + 1))}>
            {last ? "Finish" : "Next"}
          </button>
        </div>
      </footer>

      {tourStep && (
        <TourCard
          step={tourStep}
          index={tour!}
          total={TOUR.length}
          onNext={() => (tour! >= TOUR.length - 1 ? endTour() : setTour(tour! + 1))}
          onSkip={endTour}
        />
      )}
      {keyOpen && item && (
        <KeyEditor
          token={token}
          questionId={item.id}
          label={`Question ${index + 1}`}
          onClose={() => setKeyOpen(false)}
          onSaved={(c, n) => {
            setKeyOpen(false);
            cache.current.delete(item.id);
            loadDetail(item.id)
              .then(setDetail)
              .catch(() => {});
            flash(`Answer key saved: ${c}${n ? ` · ${n} earlier answer${n === 1 ? "" : "s"} re-graded` : ""}`);
          }}
        />
      )}
      {reportOpen && (
        <div className="bb-modal-back" onClick={() => setReportOpen(false)}>
          <section className="bb-modal" role="dialog" aria-label="Report question" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>Report this question</h2>
              <button onClick={() => setReportOpen(false)} aria-label="Close">
                ×
              </button>
            </header>
            <div className="qp-report">
              {[
                ["WRONG_KEY", "The answer key looks wrong"],
                ["TYPO", "Typo or unclear wording"],
                ["IMAGE", "Image is missing or unreadable"],
                ["OTHER", "Something else"],
              ].map(([v, l]) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="rc"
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
              <button className="bb-btn ghost" onClick={() => setReportOpen(false)}>
                Cancel
              </button>
              <button className="bb-btn solid" onClick={sendReport}>
                Send report
              </button>
            </div>
          </section>
        </div>
      )}
      {toast && (
        <div className="bb-toast" role="alert">
          {toast}
        </div>
      )}
    </div>
  );
}

function TourCard({
  step,
  index,
  total,
  onNext,
  onSkip,
}: {
  step: { sel: string; title: string; body: string };
  index: number;
  total: number;
  onNext: () => void;
  onSkip: () => void;
}) {
  const [pos, setPos] = useState<{ left: number; top: number; r: DOMRect | null }>({ left: 40, top: 100, r: null });
  useEffect(() => {
    const place = () => {
      const el = document.querySelector(`[data-tour="${step.sel}"]`) as HTMLElement | null;
      if (!el) {
        setPos({ left: 40, top: 100, r: null });
        return;
      }
      const r = el.getBoundingClientRect();
      setPos({
        left: Math.min(Math.max(12, r.left + r.width / 2 - 150), window.innerWidth - 312),
        top: Math.min(r.bottom + 12, window.innerHeight - 190),
        r,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [step]);
  return (
    <>
      <div className="qp-tour-back" onClick={onSkip} />
      {pos.r && (
        <div
          className="qp-tour-ring"
          style={{ left: pos.r.left - 4, top: pos.r.top - 4, width: pos.r.width + 8, height: pos.r.height + 8 }}
        />
      )}
      <div className="qp-tour" style={{ left: pos.left, top: pos.top }} role="dialog" aria-label="Tour">
        <small>
          {index + 1} of {total}
        </small>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div>
          <button onClick={onSkip}>Skip</button>
          <button className="bb-btn solid" onClick={onNext}>
            {index >= total - 1 ? "Got it" : "Next"}
          </button>
        </div>
      </div>
    </>
  );
}
