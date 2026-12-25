"use client";
import { useEffect, useState } from "react";
import "./home.css";
import { API } from "../config";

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
export type Go = (view: string, arg?: { id?: number; skills?: string[]; status?: string[]; tab?: string }) => void;
const H = (t: string) => ({ Authorization: `Bearer ${t}` });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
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
