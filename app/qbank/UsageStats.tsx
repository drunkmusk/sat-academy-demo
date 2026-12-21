"use client";
import { useEffect, useState } from "react";
import { api, Err } from "../account/lib";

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
const when = (iso: string | null) => (iso ? new Date(iso.replace(" ", "T")).toLocaleString() : "Never");

/** Staff: how students use books and recordings. Teachers see only their own students. */
export default function UsageStats({ token }: { token: string }) {
  const [kind, setKind] = useState<"book" | "recording">("book"),
    [days, setDays] = useState(30),
    [rows, setRows] = useState<Item[] | null>(null),
    [open, setOpen] = useState<Item | null>(null),
    [who, setWho] = useState<Who[] | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    setRows(null);
    setOpen(null);
    api<Item[]>(token, `/usage/summary?kind=${kind}&days=${days}`)
      .then(setRows)
      .catch((e) => setErr(e.message));
  }, [token, kind, days]);
  useEffect(() => {
    setWho(null);
    if (open)
      api<Who[]>(token, `/usage/item/${kind}/${open.id}`)
        .then(setWho)
        .catch((e) => setErr(e.message));
  }, [token, kind, open]);
  const book = kind === "book";
  return (
    <section className="panel tp-results" aria-label="Reading and watching">
      <div className="panel-head">
        <div>
          <h2>{book ? "Book reading" : "Recording watching"}</h2>
          <p>
            “Open” is how long it was on screen. “Active” is real use:{" "}
            {book ? "scrolling, turning pages or touching the page" : "the video playing"}.
          </p>
        </div>
        <div className="qb-tabs" role="tablist" aria-label="What to show">
          {(["book", "recording"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              className={kind === k ? "on" : ""}
              onClick={() => setKind(k)}
            >
              {k === "book" ? "Books" : "Recordings"}
            </button>
          ))}
          <select value={days} onChange={(e) => setDays(+e.target.value)} aria-label="Period">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={0}>All time</option>
          </select>
        </div>
      </div>
      <Err msg={err} />
      <table>
        <thead>
          <tr>
            <th>{book ? "Book" : "Recording"}</th>
            <th>Students</th>
            <th>Times opened</th>
            <th>Open time</th>
            <th>Active time</th>
            <th>Last opened</th>
          </tr>
        </thead>
        <tbody>
          {rows === null ? (
            <tr>
              <td colSpan={6} className="tp-empty">
                Loading…
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} onClick={() => setOpen(open?.id === r.id ? null : r)} style={{ cursor: "pointer" }}>
                <td>
                  <b>{r.title}</b>
                </td>
                <td>{r.students || "—"}</td>
                <td>{r.opens || "—"}</td>
                <td>{dur(r.openSeconds)}</td>
                <td>{dur(r.activeSeconds)}</td>
                <td>{when(r.lastAt)}</td>
              </tr>
            ))
          )}
          {rows && !rows.length && (
            <tr>
              <td colSpan={6} className="tp-empty">
                Nothing uploaded yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {open && (
        <>
          <h3 style={{ marginTop: "1.5rem" }}>{open.title}: by student</h3>
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Times opened</th>
                <th>Open time</th>
                <th>Active time</th>
                {book && <th>Furthest page</th>}
                <th>Last opened</th>
              </tr>
            </thead>
            <tbody>
              {who === null ? (
                <tr>
                  <td colSpan={6} className="tp-empty">
                    Loading…
                  </td>
                </tr>
              ) : (
                who.map((w) => (
                  <tr key={w.id}>
                    <td>
                      <b>{w.name}</b>
                    </td>
                    <td>{w.opens}</td>
                    <td>{dur(w.openSeconds)}</td>
                    <td>{dur(w.activeSeconds)}</td>
                    {book && <td>{w.maxPage ?? "—"}</td>}
                    <td>{when(w.lastAt)}</td>
                  </tr>
                ))
              )}
              {who && !who.length && (
                <tr>
                  <td colSpan={6} className="tp-empty">
                    No student has opened this yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
