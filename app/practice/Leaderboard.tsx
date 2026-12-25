"use client";
import { tr } from "../shared/ui-text";
import { useEffect, useState } from "react";
import { API } from "../config";
import { clock } from "./types";
import "./leaderboard.css";
import "./practice.css";

type Row = { rank: number; name: string; correct: number; total: number; score?: number; seconds: number; me: boolean };
type Data = { tests: { id: number; name: string }[]; testId?: number; rows: Row[] };

/** Active students ranked by their best finished full-length attempt of a practice test. */
export function Leaderboard({
  token,
  testId,
  limit = 10,
  title = "Practice test leaderboard",
}: {
  token: string;
  testId?: number;
  limit?: number;
  title?: string;
}) {
  const [data, setData] = useState<Data | null>(null),
    [pick, setPick] = useState<number | undefined>(testId),
    [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setPick(testId);
  }, [testId]);
  useEffect(() => {
    fetch(`${API}/pt/leaderboard${pick ? `?testId=${pick}` : ""}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d) => {
        setData(d);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [token, pick, attempt]);
  if (failed)
    return (
      <section className="lb" aria-label={title}>
        <p role="alert">
          {tr("Couldn’t load the leaderboard.")}{" "}
          <button className="px-retry" onClick={() => setAttempt((x) => x + 1)}>
            {tr("Try again")}
          </button>
        </p>
      </section>
    );
  if (!data) return null;
  const shown = data.rows.slice(0, limit),
    me = data.rows.find((r) => r.me),
    meHidden = me && !shown.includes(me);
  const medal = (n: number) => (n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : String(n));
  const row = (r: Row) => (
    <li key={`${r.rank}-${r.name}`} className={`lb-row${r.me ? " me" : ""}`}>
      <span className="lb-rank" aria-label={tr("Rank {n}", { n: r.rank })}>
        {medal(r.rank)}
      </span>
      <span className="lb-name">
        {r.name}
        {r.me ? <em> {tr("(you)")}</em> : null}
      </span>
      <span className="lb-score">
        <b>{r.score || "—"}</b>
        <small>
          {r.correct}/{r.total}
        </small>
      </span>
      <span className="lb-time">{r.seconds ? clock(r.seconds) : "—"}</span>
    </li>
  );
  return (
    <section className="lb" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {data.tests.length > 1 ? (
          <select
            value={data.testId}
            onChange={(e) => setPick(Number(e.target.value))}
            aria-label={tr("Practice test")}
          >
            {data.tests.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        ) : (
          <small>{data.tests[0]?.name}</small>
        )}
      </header>
      {shown.length ? (
        <>
          <div className="lb-head">
            <span>#</span>
            <span>{tr("Student")}</span>
            <span>{tr("Score")}</span>
            <span>{tr("Time")}</span>
          </div>
          <ol>
            {shown.map(row)}
            {meHidden && me && (
              <>
                <li className="lb-gap" aria-hidden>
                  ⋯
                </li>
                {row(me)}
              </>
            )}
          </ol>
          <p className="lb-note">
            {tr(
              "Estimated SAT score (out of 1600) of each active student’s best finished full-length attempt. Ties are broken by time.",
            )}
          </p>
        </>
      ) : (
        <p className="lb-empty">{tr("No one has finished this test yet. Be the first!")}</p>
      )}
    </section>
  );
}
