"use client";
import { Fragment, useEffect, useState } from "react";
import { api } from "../account/lib";
import { Chips, Empty, Fail, Skeleton } from "../staff/assess";
import { Icon } from "../staff/icons";

type Item = {
  id: number;
  title: string;
  students: number;
  opens: number;
  openSeconds: number;
  activeSeconds: number;
  lastAt: string | null;
};
type Who = {
  id: number;
  name: string;
  opens: number;
  openSeconds: number;
  activeSeconds: number;
  maxPage: number | null;
  lastAt: string | null;
};

const dur = (s: number) => {
  if (!s) return "—";
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`;
};
const when = (iso: string | null) =>
  iso ? new Date(iso.replace(" ", "T")).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Never";

/** Staff: how students use books and recordings. Teachers see only their own students. */
export default function UsageStats({ token, only }: { token: string; only?: "book" | "recording" }) {
  const [kind, setKind] = useState<"book" | "recording">(only ?? "book"),
    [days, setDays] = useState(30),
    [open, setOpen] = useState<Item | null>(null),
    [tick, setTick] = useState(0),
    [whoTick, setWhoTick] = useState(0),
    // each answer is kept with the question it answers, so a changed filter shows as loading by itself
    [got, setGot] = useState<{ key: string; rows: Item[] | null } | null>(null),
    [gotWho, setGotWho] = useState<{ key: string; who: Who[] | null } | null>(null);
  const key = `${kind}:${days}:${tick}`,
    whoKey = open ? `${kind}:${open.id}:${whoTick}` : "";
  useEffect(() => {
    api<Item[]>(token, `/usage/summary?kind=${kind}&days=${days}`)
      .then((rows) => setGot({ key, rows }))
      .catch(() => setGot({ key, rows: null }));
  }, [token, kind, days, key]);
  useEffect(() => {
    if (!open) return;
    api<Who[]>(token, `/usage/item/${kind}/${open.id}`)
      .then((who) => setGotWho({ key: whoKey, who }))
      .catch(() => setGotWho({ key: whoKey, who: null }));
  }, [token, kind, open, whoKey]);
  const rows = got?.key === key ? got.rows : null,
    failed = got?.key === key && !got.rows,
    who = gotWho?.key === whoKey ? gotWho.who : null,
    whoFailed = gotWho?.key === whoKey && !gotWho.who;
  const book = kind === "book";
  return (
    <>
      <div className="as-bar">
        {!only && (
          <Chips
            label="What to show"
            value={kind}
            onChange={(k) => {
              setKind(k);
              setOpen(null);
            }}
            options={[
              { key: "book", label: "Books" },
              { key: "recording", label: "Recordings" },
            ]}
          />
        )}
        <label className="as-select as-end">
          Period
          <select
            value={days}
            onChange={(e) => {
              setDays(+e.target.value);
              setOpen(null);
            }}
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={0}>All time</option>
          </select>
        </label>
      </div>
      <p className="as-note">
        “Open” is how long it was on screen. “Active” is real use:{" "}
        {book ? "scrolling, turning pages or touching the page" : "the video playing"}.
      </p>
      {failed ? (
        <Fail message="Could not load the usage figures." onRetry={() => setTick((n) => n + 1)} />
      ) : !rows ? (
        <Skeleton label="Loading usage figures" />
      ) : !rows.length ? (
        <Empty title={book ? "No books uploaded yet" : "No recordings uploaded yet"} />
      ) : (
        <div className="as-card">
          <table className="as-table" aria-label={book ? "Book reading" : "Recording watching"}>
            <thead>
              <tr>
                <th>{book ? "Book" : "Recording"}</th>
                <th className="num">Students</th>
                <th className="num">Times opened</th>
                <th className="num">Open time</th>
                <th className="num">Active time</th>
                <th>Last opened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <tr>
                    <td>
                      <button
                        type="button"
                        className="as-expand"
                        aria-expanded={open?.id === r.id}
                        onClick={() => setOpen(open?.id === r.id ? null : r)}
                      >
                        <Icon name={open?.id === r.id ? "down" : "right"} size={16} />
                        {r.title}
                      </button>
                    </td>
                    <td className="num" data-label="Students">
                      {r.students || "—"}
                    </td>
                    <td className="num" data-label="Times opened">
                      {r.opens || "—"}
                    </td>
                    <td className="num" data-label="Open time">
                      {dur(r.openSeconds)}
                    </td>
                    <td className="num" data-label="Active time">
                      {dur(r.activeSeconds)}
                    </td>
                    <td data-label="Last opened">{when(r.lastAt)}</td>
                  </tr>
                  {open?.id === r.id && (
                    <tr className="as-detail">
                      <td colSpan={6} className="wide">
                        {whoFailed ? (
                          <Fail message="Could not load the students." onRetry={() => setWhoTick((n) => n + 1)} />
                        ) : !who ? (
                          <Skeleton label="Loading students" rows={1} />
                        ) : !who.length ? (
                          <p className="as-note">No student has opened this yet.</p>
                        ) : (
                          <ul className="as-who" aria-label={`${r.title}, by student`}>
                            {who.map((w) => (
                              <li key={w.id}>
                                <b>{w.name}</b>
                                <span>
                                  Opened {w.opens}× · {dur(w.openSeconds)} open · {dur(w.activeSeconds)} active
                                  {book && w.maxPage ? ` · up to page ${w.maxPage}` : ""} · last {when(w.lastAt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
