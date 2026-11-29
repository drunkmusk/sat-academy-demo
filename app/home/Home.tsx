"use client";
import { useEffect, useState } from "react";
import "./home.css";
import { API } from "../config";
import { Leaderboard } from "../practice/Leaderboard";

type Summary = {
  total: number;
  attempted: number;
  firstTryCorrect: number;
  solved: number;
  seconds: number;
  saved: number;
  wrong: number;
  weakest: { skill: string; attempted: number; firstTryCorrect: number }[];
  lastActivity?: string | null;
};
type Book = {
  id: number;
  title: string;
  pageCount?: number | null;
  lastPage?: number | null;
  lastReadAt?: string | null;
};
type StudentRow = {
  userId: number;
  name: string;
  studentStatus: string;
  attempted: number;
  firstTryCorrect: number;
  solved: number;
  seconds: number;
  lastActivity?: string | null;
};
export type Go = (view: string, arg?: { id?: number; skills?: string[]; status?: string[] }) => void;
const H = (t: string) => ({ Authorization: `Bearer ${t}` });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const hours = (s: number) =>
  s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
function ago(iso?: string | null) {
  if (!iso) return "never";
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};
const get = <T,>(url: string, token: string, fallback: T): Promise<T> =>
  fetch(`${API}${url}`, { headers: H(token) })
    .then((r) => (r.ok ? r.json() : fallback))
    .catch(() => fallback);

export function StudentHome({
  token,
  name,
  go,
  testsOnly,
}: {
  token: string;
  name: string;
  go: Go;
  testsOnly?: boolean;
}) {
  const [me, setMe] = useState<{
      teachers?: { id: number; name: string }[];
      scores?: { total: number; takenOn: string; kind: string }[];
    } | null>(null),
    [s, setS] = useState<Summary | null>(null),
    [books, setBooks] = useState<Book[] | null>(null),
    [pt, setPt] = useState<{ name: string; attempts: { status: string }[] }[] | null>(null);
  useEffect(() => {
    get<Summary | null>("/qb/me/summary", token, null).then(setS);
    if (testsOnly) setBooks([]);
    else get<Book[]>("/books", token, []).then(setBooks);
    get<any>("/acc/me", token, null).then(setMe);
    get<{ name: string; attempts: { status: string }[] }[]>("/pt/tests", token, []).then(setPt);
  }, [token, testsOnly]);
  if (!s || !books || !pt)
    return (
      <div className="hm">
        <div className="hm-hello">
          <h1>
            {greeting()}, {name.split(" ")[0]}
          </h1>
        </div>
      </div>
    );
  const running = pt.find((t) => t.attempts.some((a) => a.status === "IN_PROGRESS"));
  const reading = books
    .filter((b) => b.lastPage)
    .sort((a, b) => (b.lastReadAt || "").localeCompare(a.lastReadAt || ""))[0];
  const qTime = s.lastActivity || "",
    bTime = reading?.lastReadAt || "";
  let hero: { kicker: string; title: string; sub: string; pct: number; cta: string; run: () => void };
  if (running)
    hero = {
      kicker: "TEST IN PROGRESS",
      title: running.name,
      sub: "You have an unfinished practice test. The timer on a timed test keeps running, so pick it up soon.",
      pct: 0,
      cta: "Continue the test",
      run: () => go("practice"),
    };
  else if (s.attempted && (!reading || qTime >= bTime)) {
    const w = s.weakest[0];
    hero = w
      ? {
          kicker: "FOCUS NEXT",
          title: w.skill,
          sub: `${pct(w.firstTryCorrect, w.attempted)}% right on the first try across ${w.attempted} questions. A short session will help most here.`,
          pct: pct(w.firstTryCorrect, w.attempted),
          cta: "Practice this topic",
          run: () => go("qbank", { skills: [w.skill] }),
        }
      : {
          kicker: "KEEP GOING",
          title: "Continue your practice",
          sub: `${s.solved} of ${s.total} questions solved · last practiced ${ago(s.lastActivity)}`,
          pct: pct(s.solved, s.total),
          cta: "Open the Question Bank",
          run: () => go("qbank"),
        };
  } else if (reading)
    hero = {
      kicker: "CONTINUE READING",
      title: reading.title,
      sub: `Page ${reading.lastPage}${reading.pageCount ? ` of ${reading.pageCount}` : ""} · last read ${ago(reading.lastReadAt)}`,
      pct: reading.pageCount ? pct(reading.lastPage || 0, reading.pageCount) : 0,
      cta: "Continue reading",
      run: () => go("books", { id: reading.id }),
    };
  else
    hero = {
      kicker: "GET STARTED",
      title: "Start your first practice session",
      sub: `${s.total} official questions with explanations are waiting.`,
      pct: 0,
      cta: "Open the Question Bank",
      run: () => go("qbank"),
    };
  return (
    <div className="hm">
      <div className="hm-hello">
        <h1>
          {greeting()}, {name.split(" ")[0]}
        </h1>
        <p>{s.attempted ? "Here’s where you stand." : "Welcome! Pick a topic to begin."}</p>
      </div>
      <section className="hm-continue">
        <div>
          <small>{hero.kicker}</small>
          <h2>{hero.title}</h2>
          <p>{hero.sub}</p>
          {hero.pct > 0 && (
            <div className="hm-bar">
              <i style={{ width: `${hero.pct}%` }} />
            </div>
          )}
        </div>
        <button className="hm-go" onClick={hero.run}>
          {hero.cta} →
        </button>
      </section>
      <section className="hm-stats" aria-label="Your progress">
        <div className="hm-stat">
          <small>Questions solved</small>
          <strong>{s.solved}</strong>
          <span>of {s.total}</span>
        </div>
        <div className="hm-stat">
          <small>First-try accuracy</small>
          <strong>{s.attempted ? `${pct(s.firstTryCorrect, s.attempted)}%` : "—"}</strong>
          <span>{s.attempted ? `${s.firstTryCorrect} of ${s.attempted} tried` : "Check answers to see this"}</span>
        </div>
        <div className="hm-stat">
          <small>Time practiced</small>
          <strong>{s.seconds ? hours(s.seconds) : "—"}</strong>
          <span>in the Question Bank</span>
        </div>
        <div className="hm-stat">
          <small>Books started</small>
          <strong>{books.filter((b) => b.lastPage).length}</strong>
          <span>of {books.length}</span>
        </div>
      </section>
      <section className="hm-people" aria-label="Your score and teacher">
        <div className="hm-score">
          <small>LATEST SCORE</small>
          {me?.scores?.length ? (
            <>
              <strong>{me.scores[0].total}</strong>
              <span>
                {new Date(me.scores[0].takenOn).toLocaleDateString([], {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
                {me.scores[1] ? (
                  <b className={me.scores[0].total >= me.scores[1].total ? "up" : "down"}>
                    {me.scores[0].total >= me.scores[1].total ? "▲" : "▼"}{" "}
                    {Math.abs(me.scores[0].total - me.scores[1].total)} since last
                  </b>
                ) : null}
              </span>
            </>
          ) : (
            <>
              <strong>—</strong>
              <span>Your teacher adds scores after each test</span>
            </>
          )}
          <button onClick={() => go("account")}>Score history</button>
        </div>
        <div className="hm-teacher">
          <small>YOUR TEACHER{(me?.teachers?.length ?? 0) > 1 ? "S" : ""}</small>
          {me?.teachers?.length ? (
            me.teachers.map((t) => (
              <div className="hm-t" key={t.id}>
                <span className="hm-av" aria-hidden>
                  {t.name
                    .split(" ")
                    .map((x) => x[0])
                    .slice(0, 2)
                    .join("")}
                </span>
                <b>{t.name}</b>
                <button onClick={() => go("inbox", { id: t.id })}>Message</button>
              </div>
            ))
          ) : (
            <p>Not connected yet. Your administrator will connect you with your teacher.</p>
          )}
        </div>
      </section>
      <Leaderboard token={token} limit={5} />
      <div className="hm-cols">
        <section className="hm-card">
          <header>
            <h2>Practice shortcuts</h2>
            <button onClick={() => go("qbank")}>Question Bank</button>
          </header>
          {s.wrong > 0 && (
            <button className="hm-row" onClick={() => go("qbank", { status: ["WRONG"] })}>
              <span>
                <strong>Retry unsolved questions</strong>
                <small>{s.wrong} waiting</small>
              </span>
              <span aria-hidden>→</span>
            </button>
          )}
          {s.saved > 0 && (
            <button className="hm-row" onClick={() => go("qbank", { status: ["SAVED"] })}>
              <span>
                <strong>Saved questions</strong>
                <small>{s.saved} marked for review</small>
              </span>
              <span aria-hidden>→</span>
            </button>
          )}
          {s.weakest.map((w) => (
            <button className="hm-row" key={w.skill} onClick={() => go("qbank", { skills: [w.skill] })}>
              <span>
                <strong>{w.skill}</strong>
                <small>{pct(w.firstTryCorrect, w.attempted)}% first-try accuracy</small>
              </span>
              <span aria-hidden>→</span>
            </button>
          ))}
          {!s.wrong && !s.saved && !s.weakest.length && (
            <div className="hm-empty">Answer a few questions and your shortcuts will appear here.</div>
          )}
        </section>
        <section className="hm-card">
          <header>
            <h2>Books</h2>
            <button onClick={() => go("books")}>See all</button>
          </header>
          {books.map((b) => (
            <button className="hm-row" key={b.id} onClick={() => go("books", { id: b.id })}>
              <span>
                <strong>{b.title}</strong>
                <small>
                  {b.lastPage ? `Page ${b.lastPage}${b.pageCount ? ` of ${b.pageCount}` : ""}` : "Not started"}
                </small>
              </span>
              <span aria-hidden>→</span>
            </button>
          ))}
          {!books.length && <div className="hm-empty">No books shared with you yet.</div>}
        </section>
      </div>
    </div>
  );
}

export function TeacherHome({ token, name, go }: { token: string; name: string; go: Go }) {
  const [rows, setRows] = useState<StudentRow[] | null>(null),
    [books, setBooks] = useState<Book[] | null>(null),
    [reports, setReports] = useState<unknown[] | null>(null),
    [total, setTotal] = useState(0);
  useEffect(() => {
    get<StudentRow[]>("/qb/students", token, []).then(setRows);
    get<Book[]>("/books", token, []).then(setBooks);
    get<unknown[]>("/qb/reports?status=OPEN", token, []).then(setReports);
    get<Summary | null>("/qb/me/summary", token, null).then((x) => setTotal(x?.total ?? 0));
  }, [token]);
  if (!rows || !books || !reports)
    return (
      <div className="hm">
        <div className="hm-hello">
          <h1>
            {greeting()}, {name.split(" ")[0]}
          </h1>
        </div>
      </div>
    );
  const active = rows.filter((r) => r.studentStatus !== "PASSIVE"),
    week = Date.now() - 7 * 86400000;
  const practicing = active.filter((r) => r.lastActivity && new Date(r.lastActivity).getTime() > week).length;
  const tried = active.filter((r) => r.attempted > 0),
    avg = tried.length
      ? Math.round(tried.reduce((a, r) => a + pct(r.firstTryCorrect, r.attempted), 0) / tried.length)
      : null;
  const attention = active
    .map((r) => ({
      r,
      reason: !r.lastActivity
        ? "Hasn’t started yet"
        : new Date(r.lastActivity).getTime() < week
          ? `No practice for ${Math.max(7, Math.floor((Date.now() - new Date(r.lastActivity).getTime()) / 86400000))}+ days`
          : "",
    }))
    .filter((x) => x.reason);
  const recent = active
    .filter((r) => r.lastActivity)
    .sort((a, b) => (b.lastActivity || "").localeCompare(a.lastActivity || ""))
    .slice(0, 6);
  return (
    <div className="hm">
      <div className="hm-hello">
        <h1>
          {greeting()}, {name.split(" ")[0]}
        </h1>
        <p>A quick look at how your students are doing.</p>
      </div>
      <div className="hm-actions">
        <button onClick={() => go("books")}>Upload a book</button>
        <button onClick={() => go("qbank")}>See student progress</button>
        {reports.length > 0 && (
          <button onClick={() => go("qbank")}>
            Review {reports.length} reported question{reports.length === 1 ? "" : "s"}
          </button>
        )}
        <button disabled title="Coming soon">
          Upload questions <span className="hm-flag">Soon</span>
        </button>
      </div>
      <section className="hm-stats" aria-label="Summary">
        <div className="hm-stat">
          <small>Students</small>
          <strong>{active.length}</strong>
          <span>active</span>
        </div>
        <div className="hm-stat">
          <small>Practiced this week</small>
          <strong>{practicing}</strong>
          <span>of {active.length} students</span>
        </div>
        <div className="hm-stat">
          <small>Average accuracy</small>
          <strong>{avg === null ? "—" : `${avg}%`}</strong>
          <span>{avg === null ? "No answers yet" : "first-try, per student"}</span>
        </div>
        <div className="hm-stat">
          <small>Content</small>
          <strong>{total + books.length}</strong>
          <span>
            {total} questions · {books.length} book{books.length === 1 ? "" : "s"}
          </span>
        </div>
      </section>
      <div className="hm-cols">
        <section className="hm-card">
          <header>
            <h2>Needs attention</h2>
            <button onClick={() => go("qbank")}>All students</button>
          </header>
          {attention.slice(0, 6).map((a) => (
            <div className="hm-row" key={a.r.userId}>
              <span>
                <strong>{a.r.name}</strong>
                <small>{a.reason}</small>
              </span>
            </div>
          ))}
          {!attention.length && <div className="hm-empty">Everyone is on track. Nice.</div>}
        </section>
        <section className="hm-card">
          <header>
            <h2>Recent activity</h2>
          </header>
          {recent.map((r) => (
            <div className="hm-row" key={r.userId}>
              <span>
                <strong>{r.name}</strong>
                <small>
                  {r.attempted} questions tried · {pct(r.firstTryCorrect, r.attempted)}% first-try accuracy
                </small>
              </span>
              <small>{ago(r.lastActivity)}</small>
            </div>
          ))}
          {!recent.length && <div className="hm-empty">No practice activity yet.</div>}
        </section>
      </div>
    </div>
  );
}
