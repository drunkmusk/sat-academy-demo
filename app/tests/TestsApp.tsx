"use client";
import { cleanAnswer } from "../shared/AnswerKeys";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./tests.css";
import { API, API_ORIGIN } from "../config";
import DesmosPanel from "./DesmosPanel";
import ReferencePanel from "./ReferencePanel";

import { useLockPage } from "../shared/useLockPage";
type Progress = {
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
  total: number;
  answered: number;
  checked: number;
  correct: number;
  elapsedSeconds: number;
  updatedAt?: string | null;
  completedAt?: string | null;
};
type Collection = {
  id: number;
  name: string;
  description: string;
  sourceTitle: string;
  questionCount: number;
  progress: Progress;
};
type Option = { choice: string; text: string; renderMode: "TEXT" | "IMAGE"; imageUrl: string };
type Question = {
  id: number;
  ordinal: number;
  domain: string;
  skill: string;
  difficulty: string;
  answerType: "MULTIPLE_CHOICE" | "NUMERIC";
  problemImageUrl: string;
  options: Option[];
  answered: boolean;
  responseAnswer?: string | null;
  responseCorrect?: boolean | null;
  responseCorrectAnswer?: string | null;
};
type SavedState = {
  current?: number;
  marked?: number[];
  answers?: Record<string, string>;
  eliminated?: Record<string, string[]>;
};
type Result = { userId: number; name: string; email: string; studentStatus: string; progress: Progress };
type UserInfo = { id: number; name: string; roles: string[] };

const SECTION = "Section 2: Math";
const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const json = (token: string) => ({ ...headers(token), "Content-Type": "application/json" });

function fmtTime(total: number) {
  const h = Math.floor(total / 3600),
    m = Math.floor((total % 3600) / 60),
    s = total % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Fetches protected question images once and caches them as object URLs. */
function useAssets(token: string) {
  const cache = useRef(new Map<string, Promise<string>>());
  const get = useCallback(
    (path: string) => {
      let p = cache.current.get(path);
      if (!p) {
        p = fetch(API_ORIGIN + path, { headers: headers(token) }).then(async (r) => {
          if (!r.ok) throw new Error("asset");
          return URL.createObjectURL(await r.blob());
        });
        p.catch(() => cache.current.delete(path));
        cache.current.set(path, p);
      }
      return p;
    },
    [token],
  );
  useEffect(
    () => () => {
      cache.current.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {}));
      cache.current.clear();
    },
    [],
  );
  return get;
}

function Asset({
  path,
  get,
  alt,
  className,
}: {
  path: string;
  get: (p: string) => Promise<string>;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl("");
    setFailed(false);
    get(path)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [path, get]);
  if (failed) return <div className="bb-asset-missing">Could not load image</div>;
  return url ? <img className={className} src={url} alt={alt} /> : <div className="bb-skeleton" aria-busy />;
}

/* ------------------------------------------------------------------ list */

export default function Tests({
  token,
  user,
  autoOpen,
  onOpened,
}: {
  token: string;
  user: UserInfo;
  autoOpen?: number;
  onOpened?: () => void;
}) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{
    collection: Collection;
    questions: Question[];
    saved: SavedState | null;
    progress: Progress;
    view: "player" | "summary";
  } | null>(null);
  const [results, setResults] = useState<Record<number, Result[]>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const isStudent = user.roles.includes("STUDENT");

  const loadList = useCallback(async () => {
    try {
      const r = await fetch(`${API}/tests`, { headers: headers(token) });
      if (!r.ok) throw new Error();
      const list: Collection[] = await r.json();
      setCollections(list);
      if (!isStudent) {
        const entries = await Promise.all(
          list.map(async (c) => {
            const rr = await fetch(`${API}/tests/${c.id}/results`, { headers: headers(token) });
            return [c.id, rr.ok ? await rr.json() : []] as const;
          }),
        );
        setResults(Object.fromEntries(entries));
      }
    } catch {
      setError("Could not load tests. Is the server running?");
    }
  }, [token, isStudent]);
  useEffect(() => {
    loadList();
  }, [loadList]);
  useEffect(() => {
    if (autoOpen && collections.length) {
      const c = collections.find((x) => x.id === autoOpen);
      if (c) {
        onOpened?.();
        openCollection(c);
      }
    }
  }, [autoOpen, collections]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openCollection(c: Collection) {
    setBusy(c.id);
    setError("");
    try {
      const r = await fetch(`${API}/tests/${c.id}/questions`, { headers: headers(token) });
      if (!r.ok) throw new Error();
      const data = await r.json();
      setOpen({
        collection: c,
        questions: data.questions,
        saved: data.state,
        progress: data.progress,
        view: data.progress.status === "COMPLETED" ? "summary" : "player",
      });
    } catch {
      setError("Could not open this test.");
    }
    setBusy(null);
  }
  const close = () => {
    setOpen(null);
    loadList();
  };

  if (open) {
    return open.view === "summary" ? (
      <Summary
        token={token}
        collection={open.collection}
        questions={open.questions}
        elapsed={open.progress.elapsedSeconds}
        onReview={(i) => setOpen({ ...open, view: "player", saved: { ...(open.saved || {}), current: i ?? 0 } })}
        onExit={close}
        onRetake={async () => {
          await fetch(`${API}/tests/${open.collection.id}/reset`, { method: "POST", headers: headers(token) });
          await openCollection(open.collection);
        }}
      />
    ) : (
      <Player
        token={token}
        user={user}
        collection={open.collection}
        initialQuestions={open.questions}
        saved={open.saved}
        initialElapsed={open.progress.elapsedSeconds}
        onExit={close}
        completed={open.progress.status === "COMPLETED"}
        onFinish={(qs, el) =>
          setOpen({
            ...open,
            questions: qs,
            progress: { ...open.progress, status: "COMPLETED", elapsedSeconds: el },
            view: "summary",
          })
        }
      />
    );
  }

  return (
    <div className="page tests-page">
      <div className="page-title">
        <div>
          <h1>Tests</h1>
          <p>
            {isStudent
              ? "Practice with full question sets. Your progress is saved for every test set."
              : "Test sets available to your students, with each student’s progress."}
          </p>
        </div>
      </div>
      {error && <div className="bb-banner-error">{error}</div>}
      <div className="ts-list">
        {collections.map((c) => {
          const p = c.progress,
            status = p.status,
            p100 = pct(p.answered, p.total);
          return (
            <article className="ts-card" key={c.id}>
              <div className="ts-main">
                <span className="ts-kicker">SAT MATH · ORIGINAL QUESTIONS</span>
                <h2>{c.name}</h2>
                <p>{c.description}</p>
                <ul className="ts-meta">
                  <li>{c.questionCount} questions</li>
                  <li>Explanations included</li>
                  <li>Desmos calculator</li>
                </ul>
              </div>
              <div className="ts-side">
                <div className="ts-progress">
                  <div className="ts-ring" style={{ ["--p" as any]: `${p100}%` }}>
                    <b>{p100}%</b>
                  </div>
                  <div>
                    <strong>
                      {p.answered} / {p.total} answered
                    </strong>
                    <span className={`tp-pill ${status.toLowerCase()}`}>
                      {status === "NOT_STARTED" ? "Not started" : status === "COMPLETED" ? "Completed" : "In progress"}
                    </span>
                    {p.checked > 0 && (
                      <small>
                        {pct(p.correct, p.checked)}% correct · {fmtTime(p.elapsedSeconds)} spent
                      </small>
                    )}
                  </div>
                </div>
                <button className="tp-open" onClick={() => openCollection(c)} disabled={busy === c.id}>
                  {busy === c.id
                    ? "Opening…"
                    : status === "NOT_STARTED"
                      ? isStudent
                        ? "Start test"
                        : "Preview test"
                      : status === "COMPLETED"
                        ? "View results"
                        : "Continue"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {!isStudent &&
        collections.map((c) => (
          <section className="panel tp-results" key={c.id}>
            <div className="panel-head">
              <div>
                <h2>Student progress</h2>
                <p>{c.name} · each student’s status in this test set</p>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Answered</th>
                  <th>Correct</th>
                  <th>Accuracy</th>
                  <th>Time</th>
                  <th>Last activity</th>
                </tr>
              </thead>
              <tbody>
                {(results[c.id] || []).map((r) => (
                  <tr key={r.userId} className={r.studentStatus === "PASSIVE" ? "passive" : ""}>
                    <td>
                      <b>{r.name}</b>
                      {r.studentStatus === "PASSIVE" && <span className="tp-pill">Archived</span>}
                      <small>{r.email}</small>
                    </td>
                    <td>
                      <span className={`tp-pill ${r.progress.status.toLowerCase()}`}>
                        {r.progress.status === "NOT_STARTED"
                          ? "Not started"
                          : r.progress.status === "COMPLETED"
                            ? "Completed"
                            : "In progress"}
                      </span>
                    </td>
                    <td>
                      <div className="tp-bar small">
                        <i style={{ width: `${pct(r.progress.answered, r.progress.total)}%` }} />
                      </div>
                      <small>
                        {r.progress.answered} / {r.progress.total}
                      </small>
                    </td>
                    <td>{r.progress.checked ? `${r.progress.correct} / ${r.progress.checked}` : "—"}</td>
                    <td>{r.progress.checked ? `${pct(r.progress.correct, r.progress.checked)}%` : "—"}</td>
                    <td>{r.progress.elapsedSeconds ? fmtTime(r.progress.elapsedSeconds) : "—"}</td>
                    <td>{r.progress.updatedAt ? new Date(r.progress.updatedAt).toLocaleString() : "—"}</td>
                  </tr>
                ))}
                {!(results[c.id] || []).length && (
                  <tr>
                    <td colSpan={7} className="tp-empty">
                      No students yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        ))}
    </div>
  );
}

/* ---------------------------------------------------------------- player */

function Player({
  token,
  user,
  collection,
  initialQuestions,
  saved,
  initialElapsed,
  completed,
  onExit,
  onFinish,
}: {
  completed: boolean;
  token: string;
  user: UserInfo;
  collection: Collection;
  initialQuestions: Question[];
  saved: SavedState | null;
  initialElapsed: number;
  onExit: () => void;
  onFinish: (questions: Question[], elapsed: number) => void;
}) {
  const get = useAssets(token);
  const [questions, setQuestions] = useState(initialQuestions);
  const [index, setIndex] = useState(() => Math.min(Math.max(saved?.current ?? 0, 0), initialQuestions.length - 1));
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    const a: Record<string, string> = { ...(saved?.answers || {}) };
    initialQuestions.forEach((q) => {
      if (q.responseAnswer && !a[q.id]) a[q.id] = q.responseAnswer;
    });
    return a;
  });
  const [marked, setMarked] = useState<Set<number>>(() => new Set(saved?.marked || []));
  const [eliminated, setEliminated] = useState<Record<string, string[]>>(saved?.eliminated || {});
  const [elapsed, setElapsed] = useState(initialElapsed);
  const [timerHidden, setTimerHidden] = useState(false);
  const [page, setPage] = useState<"question" | "review">("question");
  const [navOpen, setNavOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [dirOpen, setDirOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [elimMode, setElimMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [confirmFinish, setConfirmFinish] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  const question = questions[index];
  const answerOf = (q: Question) => (answers[q.id] || "").trim();
  const isChecked = !!question && question.answered && question.responseAnswer === answerOf(question);

  // ---- persistence: debounce on change, plus a heartbeat, plus on exit
  const snapshot = useRef({ index, answers, marked, eliminated, elapsed });
  snapshot.current = { index, answers, marked, eliminated, elapsed };
  const persist = useCallback(
    (status: "IN_PROGRESS" | "COMPLETED" = completed ? "COMPLETED" : "IN_PROGRESS", keepalive = false) => {
      const s = snapshot.current;
      const body = JSON.stringify({
        status,
        elapsedSeconds: s.elapsed,
        state: { current: s.index, marked: [...s.marked], answers: s.answers, eliminated: s.eliminated },
      });
      return fetch(`${API}/tests/${collection.id}/progress`, {
        method: "PUT",
        headers: json(token),
        body,
        keepalive,
      }).catch(() => {});
    },
    [collection.id, token, completed],
  );
  useEffect(() => {
    const t = setTimeout(() => persist(), 700);
    return () => clearTimeout(t);
  }, [index, answers, marked, eliminated, persist]);
  useEffect(() => {
    if (completed) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [completed]);
  useEffect(() => {
    const t = setInterval(() => persist(), 15000);
    return () => clearInterval(t);
  }, [persist]);
  useEffect(() => {
    const h = () => persist(undefined, true);
    window.addEventListener("pagehide", h);
    return () => window.removeEventListener("pagehide", h);
  }, [persist]);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2600);
  };

  // prefetch neighbouring question images for instant navigation
  useEffect(() => {
    [index, index + 1, index - 1].forEach((i) => {
      const q = questions[i];
      if (!q) return;
      get(q.problemImageUrl).catch(() => {});
      q.options.filter((o) => o.renderMode === "IMAGE").forEach((o) => get(o.imageUrl).catch(() => {}));
    });
  }, [index, questions, get]);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [index, page]);

  // Esc closes popovers
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavOpen(false);
        setDirOpen(false);
        setMoreOpen(false);
        setHelp(false);
        setConfirmFinish(false);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  function closePopovers() {
    setNavOpen(false);
    setDirOpen(false);
    setMoreOpen(false);
  }
  function go(i: number) {
    setIndex(Math.min(Math.max(i, 0), questions.length - 1));
    setPage("question");
    closePopovers();
  }
  function select(choice: string) {
    setAnswers((a) => ({ ...a, [question.id]: choice }));
  }
  function toggleMark() {
    setMarked((m) => {
      const n = new Set(m);
      if (n.has(question.id)) n.delete(question.id);
      else n.add(question.id);
      return n;
    });
  }
  function toggleElim(choice: string) {
    setEliminated((e) => {
      const cur = new Set(e[question.id] || []);
      if (cur.has(choice)) cur.delete(choice);
      else cur.add(choice);
      return { ...e, [question.id]: [...cur] };
    });
    if (answers[question.id] === choice) setAnswers((a) => ({ ...a, [question.id]: "" }));
  }
  async function check() {
    const a = answerOf(question);
    if (!a || busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/tests/questions/${question.id}/check`, {
        method: "POST",
        headers: json(token),
        body: JSON.stringify({ answer: a }),
      });
      if (!r.ok) throw new Error();
      const c = await r.json();
      setQuestions((cur) =>
        cur.map((x) =>
          x.id === question.id
            ? {
                ...x,
                answered: true,
                responseAnswer: a,
                responseCorrect: c.correct,
                responseCorrectAnswer: c.correctAnswer,
              }
            : x,
        ),
      );
    } catch {
      flash("Could not check the answer. Please try again.");
    }
    setBusy(false);
  }
  async function exit() {
    await persist();
    onExit();
  }
  async function finish() {
    setConfirmFinish(false);
    await persist("COMPLETED");
    onFinish(questions, snapshot.current.elapsed);
  }
  function clearAnswer() {
    setAnswers((a) => ({ ...a, [question.id]: "" }));
    setMoreOpen(false);
  }

  const state = (q: Question, i: number) => ({
    current: i === index && page === "question",
    answered: !!answerOf(q),
    review: marked.has(q.id),
    right: q.answered && q.responseCorrect === true && q.responseAnswer === answerOf(q),
    wrong: q.answered && q.responseCorrect === false && q.responseAnswer === answerOf(q),
  });
  const unanswered = questions.filter((q) => !answerOf(q)).length;
  const reviewCount = marked.size;

  useLockPage(true);
  if (!question)
    return (
      <div className="page">
        <div className="empty">No questions were found in this test set</div>
        <button className="primary" onClick={onExit}>
          Back
        </button>
      </div>
    );

  const Navigator = (
    <div className="bb-nav" role="dialog" aria-label="Question navigator">
      <header>
        <strong>{SECTION} Questions</strong>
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
        {questions.map((q, i) => {
          const s = state(q, i);
          return (
            <button
              key={q.id}
              onClick={() => go(i)}
              className={[
                s.current ? "current" : "",
                s.answered ? "answered" : "",
                s.right ? "right" : "",
                s.wrong ? "wrong" : "",
              ].join(" ")}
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
  );

  return (
    <div
      className="bb"
      onClick={() => {
        if (moreOpen) setMoreOpen(false);
      }}
    >
      <header className="bb-header">
        <div className="bb-title">
          <strong>{SECTION}</strong>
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
            <strong aria-live="off">{fmtTime(elapsed)}</strong>
          )}
          <button className="bb-pill" onClick={() => setTimerHidden(!timerHidden)}>
            {timerHidden ? "Show" : "Hide"}
          </button>
        </div>
        <div className="bb-tools">
          <button className={calcOpen ? "on" : ""} onClick={() => setCalcOpen(!calcOpen)} aria-pressed={calcOpen}>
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
          <button className={refOpen ? "on" : ""} onClick={() => setRefOpen(!refOpen)} aria-pressed={refOpen}>
            <svg viewBox="0 0 24 24">
              <path d="M4 20V4h16v16z" />
              <path d="M8 9l3 3-3 3M13 15h4" />
            </svg>
            <span>Reference</span>
          </button>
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
              <svg viewBox="0 0 24 24">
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
                    setHelp(true);
                    setMoreOpen(false);
                  }}
                >
                  Help &amp; shortcuts
                </button>
                <button role="menuitem" onClick={clearAnswer}>
                  Clear my answer
                </button>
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
                <button role="menuitem" className="danger" onClick={exit}>
                  Save &amp; exit
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="bb-ribbon">THIS IS A TEST PREVIEW</div>
        {dirOpen && <Directions onClose={() => setDirOpen(false)} />}
      </header>

      <main
        className="bb-main"
        ref={mainRef}
        onClick={() => {
          setNavOpen(false);
          setDirOpen(false);
        }}
      >
        {page === "question" ? (
          <div className="bb-col">
            <div className="bb-qbar">
              <b>{index + 1}</b>
              <button
                className={`bb-mark ${marked.has(question.id) ? "on" : ""}`}
                onClick={toggleMark}
                aria-pressed={marked.has(question.id)}
              >
                <svg viewBox="0 0 24 24">
                  <path d="M6 3h12v18l-6-4.5L6 21z" />
                </svg>
                Mark for Review
              </button>
              {question.answerType === "MULTIPLE_CHOICE" && (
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
            <p className="bb-scroll-hint">Swipe sideways to read wide questions →</p>
            <div className="bb-problem">
              <Asset path={question.problemImageUrl} get={get} alt={`Question ${question.ordinal}`} />
            </div>
            {question.answerType === "MULTIPLE_CHOICE" ? (
              <div className="bb-choices" role="radiogroup" aria-label="Answer choices">
                {question.options.map((o) => {
                  const out = (eliminated[question.id] || []).includes(o.choice),
                    sel = answers[question.id] === o.choice;
                  return (
                    <div
                      className={`bb-choice ${sel ? "selected" : ""} ${out ? "out" : ""} ${isChecked && sel ? (question.responseCorrect ? "right" : "wrong") : ""}`}
                      key={o.choice}
                    >
                      <button
                        className="bb-choice-main"
                        role="radio"
                        aria-checked={sel}
                        onClick={() => select(o.choice)}
                      >
                        <span className="bb-letter">{o.choice}</span>
                        <span className="bb-choice-body">
                          {o.renderMode === "TEXT" && o.text ? (
                            <span className="bb-text">{o.text}</span>
                          ) : (
                            <Asset path={o.imageUrl} get={get} alt={`Answer choice ${o.choice}`} />
                          )}
                        </span>
                      </button>
                      {elimMode && (
                        <button
                          className="bb-x"
                          onClick={() => toggleElim(o.choice)}
                          aria-label={out ? `Restore choice ${o.choice}` : `Cross out choice ${o.choice}`}
                          title={out ? "Undo cross-out" : "Cross out"}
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
                  value={answers[question.id] || ""}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={6}
                  placeholder="Answer"
                  onChange={(e) => select(cleanAnswer(e.target.value))}
                />
                <div className="bb-preview">
                  <small>Answer preview:</small>
                  <b>{answers[question.id] || ""}</b>
                </div>
                <small>You can enter a decimal or a fraction (for example 3/4).</small>
              </label>
            )}
            {isChecked && (
              <div className={`bb-feedback ${question.responseCorrect ? "right" : "wrong"}`} role="status">
                <b>{question.responseCorrect ? "Correct" : "Incorrect"}</b>
                <span>
                  {question.responseCorrect
                    ? "That’s the correct answer."
                    : `The correct answer is ${question.responseCorrectAnswer ?? "shown in the explanation"}.`}
                </span>
              </div>
            )}
            {isChecked && (
              <section className="bb-explain">
                <h2>Explanation</h2>
                <Asset
                  path={`/api/tests/questions/${question.id}/asset/explanation`}
                  get={get}
                  alt={`Explanation for question ${question.ordinal}`}
                />
              </section>
            )}
          </div>
        ) : (
          <div className="bb-col review">
            <h1>Check Your Work</h1>
            <p>
              On test day, you won’t be able to move on to the next module until time expires. Here you can jump to any
              question.
            </p>
            <div className="bb-review-box">
              <header>
                <strong>{SECTION} Questions</strong>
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
                {questions.map((q, i) => {
                  const s = state(q, i);
                  return (
                    <button
                      key={q.id}
                      onClick={() => go(i)}
                      className={[s.answered ? "answered" : "", s.right ? "right" : "", s.wrong ? "wrong" : ""].join(
                        " ",
                      )}
                    >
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
              {reviewCount ? (
                <>
                  {" "}
                  · <b>{reviewCount}</b> marked for review
                </>
              ) : null}
            </p>
          </div>
        )}
      </main>

      {navOpen && page === "question" && Navigator}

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
              Question {index + 1} of {questions.length}
            </span>
            <span className="q-short">
              {index + 1} / {questions.length}
            </span>{" "}
            <span>{navOpen ? "⌄" : "⌃"}</span>
          </button>
        ) : (
          <span />
        )}
        <div className="bb-actions">
          {page === "question" ? (
            <>
              <button className="bb-btn ghost" onClick={() => go(index - 1)} disabled={index === 0}>
                Back
              </button>
              <button className="bb-btn check" onClick={check} disabled={!answerOf(question) || busy}>
                {busy ? "Checking…" : isChecked ? "Check again" : "Check"}
              </button>
              <button
                className="bb-btn solid"
                onClick={() => (index === questions.length - 1 ? setPage("review") : go(index + 1))}
              >
                {index === questions.length - 1 ? "Review" : "Next"}
              </button>
            </>
          ) : (
            <>
              <button className="bb-btn ghost" onClick={() => go(questions.length - 1)}>
                Back
              </button>
              <button className="bb-btn solid" onClick={() => setConfirmFinish(true)}>
                Finish test
              </button>
            </>
          )}
        </div>
      </footer>

      <DesmosPanel open={calcOpen} onClose={() => setCalcOpen(false)} />
      <ReferencePanel open={refOpen} onClose={() => setRefOpen(false)} />
      {toast && (
        <div className="bb-toast" role="alert">
          {toast}
        </div>
      )}
      {help && (
        <Modal title="Help & shortcuts" onClose={() => setHelp(false)}>
          <ul className="bb-help">
            <li>
              <b>Mark for Review</b> flags a question so you can find it on the Review Page.
            </li>
            <li>
              <b>ABC</b> lets you cross out answer choices you want to eliminate.
            </li>
            <li>
              <b>Check</b> tells you whether your answer is correct and shows the explanation (practice only).
            </li>
            <li>
              <b>Calculator</b> opens the Desmos graphing calculator. Drag its title bar to move it and its corner to
              resize it.
            </li>
            <li>
              <b>Reference</b> shows the formula sheet.
            </li>
            <li>Your answers, marks and time are saved automatically, so you can leave and continue later.</li>
            <li>
              <kbd>Esc</kbd> closes open menus.
            </li>
          </ul>
        </Modal>
      )}
      {confirmFinish && (
        <Modal title="Finish this test?" onClose={() => setConfirmFinish(false)}>
          <p>
            {unanswered
              ? `You still have ${unanswered} unanswered question${unanswered === 1 ? "" : "s"}.`
              : "You answered every question."}{" "}
            You can retake the test afterwards.
          </p>
          <div className="bb-modal-actions">
            <button className="bb-btn ghost" onClick={() => setConfirmFinish(false)}>
              Keep working
            </button>
            <button className="bb-btn solid" onClick={finish}>
              Finish &amp; see results
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="bb-modal-back" onClick={onClose}>
      <section className="bb-modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function Directions({ onClose }: { onClose: () => void }) {
  return (
    <div className="bb-directions" role="dialog" aria-label="Directions" onClick={(e) => e.stopPropagation()}>
      <button className="bb-dir-x" onClick={onClose} aria-label="Close directions">
        ×
      </button>
      <h2>Section 2: Math — Directions</h2>
      <p>
        The questions in this section assess a range of math skills. A calculator and a reference sheet are available
        for every question.
      </p>
      <p>Unless a question says otherwise:</p>
      <ul>
        <li>All variables and expressions represent real numbers.</li>
        <li>Figures are drawn to scale.</li>
        <li>All figures lie in a plane.</li>
        <li>
          The domain of a function <i>f</i> is the set of all real numbers <i>x</i> for which <i>f(x)</i> is a real
          number.
        </li>
      </ul>
      <p>
        <b>Multiple-choice questions:</b> solve the problem and choose the one correct answer.
      </p>
      <p>
        <b>Student-produced response questions:</b> solve the problem and type your answer in the box. You can enter a
        whole number, a decimal or a fraction. Answers that are equal in value are all accepted.
      </p>
    </div>
  );
}

/* --------------------------------------------------------------- summary */

function Summary({
  token,
  collection,
  questions,
  elapsed,
  onReview,
  onExit,
  onRetake,
}: {
  token: string;
  collection: Collection;
  questions: Question[];
  elapsed: number;
  onReview: (index?: number) => void;
  onExit: () => void;
  onRetake: () => void;
}) {
  void token;
  const total = questions.length,
    checked = questions.filter((q) => q.answered),
    correct = checked.filter((q) => q.responseCorrect).length,
    incorrect = checked.length - correct,
    notChecked = total - checked.length;
  const domains = useMemo(() => {
    const map = new Map<string, { total: number; checked: number; correct: number }>();
    questions.forEach((q) => {
      const k = q.skill || q.domain || "Other";
      const d = map.get(k) || { total: 0, checked: 0, correct: 0 };
      d.total++;
      if (q.answered) {
        d.checked++;
        if (q.responseCorrect) d.correct++;
      }
      map.set(k, d);
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [questions]);
  const [confirmRetake, setConfirmRetake] = useState(false);
  return (
    <div className="page tests-page bb-summary">
      <button className="back" onClick={onExit}>
        ← All tests
      </button>
      <div className="page-title">
        <div>
          <h1>{collection.name}</h1>
          <p>Your results for this test set</p>
        </div>
        <div className="bb-summary-actions">
          <button
            className="secondary"
            onClick={() =>
              onReview(
                incorrect > 0
                  ? Math.max(
                      0,
                      questions.findIndex((q) => q.answered && q.responseCorrect === false),
                    )
                  : 0,
              )
            }
          >
            {incorrect > 0 ? `Review ${incorrect} mistake${incorrect === 1 ? "" : "s"}` : "Review questions"}
          </button>
          <button className="primary" onClick={() => setConfirmRetake(true)}>
            Retake test
          </button>
        </div>
      </div>
      <div className="report-stats">
        <article>
          <small>ACCURACY</small>
          <strong>{checked.length ? `${pct(correct, checked.length)}%` : "—"}</strong>
          <p>
            {correct} of {checked.length} checked answers correct
          </p>
        </article>
        <article>
          <small>QUESTIONS CHECKED</small>
          <strong>
            {checked.length} / {total}
          </strong>
          <p>
            {correct} correct · {incorrect} incorrect · {notChecked} not checked yet
          </p>
        </article>
        <article>
          <small>TIME SPENT</small>
          <strong>{fmtTime(elapsed)}</strong>
          <p>Total time in this test</p>
        </article>
      </div>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Performance by skill</h2>
            <p>Correct answers out of all questions in each skill</p>
          </div>
        </div>
        {domains.map(([name, d]) => (
          <div className="bb-domain" key={name}>
            <span>{name}</span>
            <div className="tp-bar">
              <i style={{ width: `${pct(d.correct, d.total)}%` }} />
            </div>
            <b>
              {d.correct} / {d.total}
            </b>
          </div>
        ))}
      </section>
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Question overview</h2>
            <p>Green = correct, red = incorrect, grey = not checked</p>
          </div>
        </div>
        <div className="bb-chips">
          {questions.map((q) => (
            <span
              key={q.id}
              className={q.answered ? (q.responseCorrect ? "right" : "wrong") : ""}
              title={`${q.domain} · ${q.skill}`}
            >
              {q.ordinal}
            </span>
          ))}
        </div>
      </section>
      {confirmRetake && (
        <Modal title="Retake this test?" onClose={() => setConfirmRetake(false)}>
          <p>This clears your answers and checked results for this test set and starts a new attempt.</p>
          <div className="bb-modal-actions">
            <button className="bb-btn ghost" onClick={() => setConfirmRetake(false)}>
              Cancel
            </button>
            <button className="bb-btn solid" onClick={onRetake}>
              Yes, retake
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------- teacher: one student's practice */

export function StudentPractice({ token, email }: { token: string; email: string }) {
  const [rows, setRows] = useState<{ name: string; progress: Progress }[] | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list: Collection[] = await (await fetch(`${API}/tests`, { headers: headers(token) })).json();
        const out = await Promise.all(
          list.map(async (c) => {
            const res: Result[] = await (
              await fetch(`${API}/tests/${c.id}/results`, { headers: headers(token) })
            ).json();
            return { name: c.name, progress: res.find((r) => r.email.toLowerCase() === email.toLowerCase())?.progress };
          }),
        );
        if (live) setRows(out.filter((o) => o.progress) as { name: string; progress: Progress }[]);
      } catch {
        if (live) setRows([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [token, email]);
  return (
    <section className="panel sp-panel">
      <div className="panel-head">
        <div>
          <h2>Test practice</h2>
          <p>Progress in each test set</p>
        </div>
      </div>
      {rows === null ? (
        <p className="sp-empty">Loading…</p>
      ) : !rows.length ? (
        <p className="sp-empty">No test sets available.</p>
      ) : (
        rows.map((r) => {
          const p = r.progress;
          return (
            <div className="sp-row" key={r.name}>
              <div>
                <strong>{r.name}</strong>
                <small>
                  {p.updatedAt ? `Last practiced ${new Date(p.updatedAt).toLocaleDateString()}` : "Not started yet"}
                </small>
              </div>
              <div className="sp-bar">
                <div className="tp-bar">
                  <i style={{ width: `${pct(p.answered, p.total)}%` }} />
                </div>
                <small>
                  {p.answered} / {p.total} answered
                </small>
              </div>
              <div className="sp-num">
                <b>{p.checked ? `${pct(p.correct, p.checked)}%` : "—"}</b>
                <small>accuracy</small>
              </div>
              <div className="sp-num">
                <b>{p.elapsedSeconds ? fmtTime(p.elapsedSeconds) : "—"}</b>
                <small>time</small>
              </div>
              <span className={`tp-pill ${p.status.toLowerCase()}`}>
                {p.status === "NOT_STARTED" ? "Not started" : p.status === "COMPLETED" ? "Completed" : "In progress"}
              </span>
            </div>
          );
        })
      )}
    </section>
  );
}
