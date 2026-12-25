"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "../account/lib";
import { Chips, Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import { fmtLong, pct } from "./types";

type Row = {
  userId: number;
  name: string;
  email: string;
  studentStatus?: string;
  attempted: number;
  solved: number;
  firstTryCorrect: number;
  seconds: number;
  lastActivity: string | number | null;
};
type Show = "all" | "practised" | "none";
type Sort = "name" | "accuracy" | "tried" | "recent";

/** Staff: how each student is doing in one question bank. Teachers only receive their own students. */
export default function StaffProgress({ token, bank }: { token: string; bank: number | null }) {
  const [rows, setRows] = useState<Row[] | null>(null),
    [failed, setFailed] = useState(false),
    [q, setQ] = useState(""),
    [show, setShow] = useState<Show>("all"),
    [sort, setSort] = useState<Sort>("name");
  const load = useCallback(() => {
    setFailed(false);
    setRows(null);
    api<Row[]>(token, `/qb/students${bank ? `?bank=${bank}` : ""}`)
      .then(setRows)
      .catch(() => setFailed(true));
  }, [token, bank]);
  useEffect(() => {
    load();
  }, [load]);
  if (failed) return <Fail message="Could not load student progress." onRetry={load} />;
  if (!rows) return <Skeleton label="Loading student progress" />;
  if (!rows.length) return <Empty title="No students yet">Students appear here once they are assigned to you.</Empty>;
  const accuracy = (r: Row) => (r.attempted ? r.firstTryCorrect / r.attempted : 2);
  const shown = rows
    .filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((r) => show === "all" || (show === "none") === !r.attempted)
    .sort((a, b) =>
      sort === "accuracy"
        ? accuracy(a) - accuracy(b)
        : sort === "tried"
          ? b.attempted - a.attempted
          : sort === "recent"
            ? new Date(b.lastActivity ?? 0).getTime() - new Date(a.lastActivity ?? 0).getTime()
            : a.name.localeCompare(b.name),
    );
  const practised = rows.filter((r) => r.attempted).length;
  return (
    <>
      <div className="as-bar">
        <SearchBox value={q} onChange={setQ} label="Search students" />
        <label className="as-select">
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="name">Name</option>
            <option value="accuracy">Lowest accuracy first</option>
            <option value="tried">Most questions tried</option>
            <option value="recent">Latest activity</option>
          </select>
        </label>
      </div>
      <Chips
        label="Which students"
        value={show}
        onChange={setShow}
        options={[
          { key: "all", label: "All", count: rows.length },
          { key: "practised", label: "Practised", count: practised },
          { key: "none", label: "Not started", count: rows.length - practised },
        ]}
      />
      {!shown.length ? (
        <Empty
          title="No student matches"
          action={
            <button
              type="button"
              className="as-btn"
              onClick={() => {
                setQ("");
                setShow("all");
              }}
            >
              Show everyone
            </button>
          }
        />
      ) : (
        <div className="as-card">
          <table className="as-table" aria-label="Student progress">
            <thead>
              <tr>
                <th>Student</th>
                <th className="num">Tried</th>
                <th className="num">Solved</th>
                <th>First-try accuracy</th>
                <th className="num">Time</th>
                <th>Last activity</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.userId} className={r.studentStatus === "PASSIVE" ? "dim" : ""}>
                  <td>
                    <b>
                      {r.name} {r.studentStatus === "PASSIVE" && <span className="as-pill">Archived</span>}
                    </b>
                    <small>{r.email}</small>
                  </td>
                  <td className="num" data-label="Questions tried">
                    {r.attempted}
                  </td>
                  <td className="num" data-label="Solved">
                    {r.solved}
                  </td>
                  <td data-label="First-try accuracy">
                    {r.attempted ? (
                      <span className="as-meter">
                        <span aria-hidden>
                          <i style={{ width: `${pct(r.firstTryCorrect, r.attempted)}%` }} />
                        </span>
                        {pct(r.firstTryCorrect, r.attempted)}%
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="num" data-label="Time">
                    {r.seconds ? fmtLong(r.seconds) : "—"}
                  </td>
                  <td data-label="Last activity">
                    {r.lastActivity
                      ? new Date(r.lastActivity).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
                      : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
