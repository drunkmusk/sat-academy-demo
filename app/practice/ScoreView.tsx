"use client";
import { useEffect, useState } from "react";
import { API } from "../config";
import { fmt, type Lang } from "../shell/student-copy";
import { scoreCopy, type ScoreCopy } from "./score-copy";
import type { ScoreReport } from "./types";
import "./score-view.css";

type Row = { correct: number; low: number; high: number; percentileLow: string; percentileHigh: string };
type Model = {
  sections: { section: string; questions: number; rows: Row[] }[];
  distribution: number[];
  average: number;
};

const range = (low: number, high: number) => (low === high ? String(low) : `${low}–${high}`);
const onAxis = (score: number) => ((score - 400) / 12).toFixed(2) + "%";
const SOURCES = [
  ["srcScoring", "https://satsuite.collegeboard.org/scores/what-scores-mean/how-scores-calculated"],
  ["srcObs", "https://prepmaven.com/blog/test-prep/sat-score-calculator/"],
  ["srcPct", "https://research.collegeboard.org/reports/sat-suite/understanding-scores/sat"],
  [
    "srcDist",
    "https://reports.collegeboard.org/media/pdf/2026-total-group-sat-suite-of-assessments-annual-report-ada.pdf#page=10",
  ],
] as const;

/** The estimated score of a finished test: range, percentile, where it falls, and what it takes to do better. */
export default function ScoreView({
  scores,
  token,
  lang,
  fresh,
}: {
  scores: ScoreReport;
  token: string;
  lang?: Lang;
  fresh?: boolean;
}) {
  const t = scoreCopy(lang);
  const [model, setModel] = useState<Model | null>(null);
  useEffect(() => {
    fetch(`${API}/pt/score-model`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then(setModel)
      .catch(() => {}); // the score itself does not depend on it
  }, [token]);

  // a server from before the ranges sends one number per section; show it as a range of one
  const scored = scores.sections
    .filter((s) => s.scaled != null)
    .map((s) => ({ ...s, low: s.low ?? s.scaled!, high: s.high ?? s.scaled! }));
  if (!scored.length) return null;
  // The academy teaches Math, so Math is the headline; the total sits with the other sections underneath.
  const main = scored.find((s) => s.section === "MATH") ?? scored[0];
  const total = scores.total != null;
  const { low, high, percentileLow: pLow, percentileHigh: pHigh } = main;
  const mid = (low + high) / 2; // the middle of the range shown, as in the academy's estimator
  const totalLow = scores.totalLow ?? scores.total!;
  const totalHigh = scores.totalHigh ?? scores.total!;
  const title = fmt(t.section, { section: main.sectionName });
  const tile = (s: { correct: number; total: number; percentileLow?: string; percentileHigh?: string }) =>
    fmt(t.correct, { c: s.correct, t: s.total }) +
    (s.percentileLow
      ? ` · ${fmt(t.pct, { p: s.percentileLow === s.percentileHigh ? s.percentileLow : `${s.percentileLow}–${s.percentileHigh}` })}`
      : "");
  const peak = model ? Math.max(...model.distribution) : 1;

  return (
    <>
      <section className={`sv-card${total ? " two" : ""}${fresh ? " fresh" : ""}`} aria-label={title}>
        <div className="sv-main">
          <small>
            {title} · {t.scale800}
          </small>
          <strong>{range(low, high)}</strong>
          <p>{fmt(t.correct, { c: main.correct, t: main.total })}</p>
          <dl>
            <div>
              <dt>{t.midpoint}</dt>
              <dd>{mid}</dd>
            </div>
            {pLow && (
              <div>
                <dt>{t.percentile}</dt>
                <dd>{pLow === pHigh ? pLow : `${pLow}–${pHigh}`}</dd>
              </div>
            )}
          </dl>
        </div>
        {total && model && (
          <figure className="sv-dist">
            <figcaption>
              <b>{t.dist}</b>
              <span>{fmt(t.average, { n: model.average })}</span>
            </figcaption>
            <div
              className="sv-plot"
              role="img"
              aria-label={`${t.dist}. ${model.distribution.map((n, i) => `${400 + i * 200}–${i === 5 ? 1600 : 590 + i * 200}: ${n}%`).join("; ")}. ${t.yourRange}: ${range(totalLow, totalHigh)}.`}
            >
              <i className="sv-band" style={{ left: onAxis(totalLow), width: `${(totalHigh - totalLow) / 12}%` }} />
              <div className="sv-bars" aria-hidden>
                {model.distribution.map((n, i) => (
                  <span key={i} style={{ height: `${(87 * n) / peak}%` }}>
                    <em>{n}%</em>
                  </span>
                ))}
              </div>
              <i className="sv-avg" style={{ left: onAxis(model.average) }} />
              <i className="sv-point" style={{ left: onAxis((totalLow + totalHigh) / 2) }} />
            </div>
            <div className="sv-axis" aria-hidden>
              {[400, 600, 800, 1000, 1200, 1400, 1600].map((n) => (
                <span key={n}>{n}</span>
              ))}
            </div>
          </figure>
        )}
        {(total || scored.length > 1) && (
          <ul className="sv-secs">
            {scored
              .filter((s) => s !== main)
              .map((s) => (
                <li key={s.section}>
                  <small>{s.sectionName}</small>
                  <b>{range(s.low, s.high)}</b>
                  <span>{tile(s)}</span>
                </li>
              ))}
            {total && (
              <li>
                <small>
                  {t.total} · {t.scale1600}
                </small>
                <b>{range(totalLow, totalHigh)}</b>
                <span>
                  {tile({
                    correct: scored.reduce((a, s) => a + s.correct, 0),
                    total: scored.reduce((a, s) => a + s.total, 0),
                    percentileLow: scores.percentileLow,
                    percentileHigh: scores.percentileHigh,
                  })}
                </span>
              </li>
            )}
          </ul>
        )}
        <p className="sv-note">{t.note}</p>
      </section>
      {model && <Planner t={t} model={model} scored={scored} />}
    </>
  );
}

/** Goal planner, the full score tables and the method, each folded until it is wanted. */
function Planner({ t, model, scored }: { t: ScoreCopy; model: Model; scored: ScoreReport["sections"] }) {
  const [goal, setGoal] = useState(700);
  const parts = scored.flatMap((s) => {
    const m = model.sections.find((x) => x.section === s.section);
    // the student's own count, on the scale of the real section
    return m ? [{ ...m, name: s.sectionName, mine: Math.round((s.correct * m.questions) / s.total) }] : [];
  });
  const need = (rows: Row[], end: "low" | "high") => rows.find((r) => r[end] >= goal)!.correct;
  return (
    <section className="panel sv-plan">
      <details>
        <summary>{t.goalTitle}</summary>
        <label className="sv-goal">
          {t.goalLabel}
          <select value={goal} onChange={(e) => setGoal(Number(e.target.value))}>
            {Array.from({ length: 61 }, (_, i) => 800 - i * 10).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <p>{t.goalNote}</p>
        <table>
          <thead>
            <tr>
              <th scope="col">{t.colSection}</th>
              <th scope="col">{t.colUpper}</th>
              <th scope="col">{t.colLower}</th>
            </tr>
          </thead>
          <tbody aria-live="polite">
            {parts.map((p) => (
              <tr key={p.section}>
                <th scope="row">{p.name}</th>
                <td>
                  {need(p.rows, "high")}/{p.questions}
                </td>
                <td>
                  {need(p.rows, "low")}/{p.questions}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details>
        <summary>{t.tablesTitle}</summary>
        <div className="sv-tables">
          {parts.map((p) => (
            <div key={p.section} className="sv-scroll" tabIndex={0} role="region" aria-label={p.name}>
              <table>
                <caption>{p.name}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t.colCorrect}</th>
                    <th scope="col">{t.colMissed}</th>
                    <th scope="col">{t.colScore}</th>
                    <th scope="col">{t.colPct}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...p.rows].reverse().map((r) => (
                    <tr key={r.correct} className={r.correct === p.mine ? "mine" : ""}>
                      <th scope="row">
                        {r.correct}/{p.questions}
                      </th>
                      <td>{p.questions - r.correct}</td>
                      <td>{range(r.low, r.high)}</td>
                      <td>
                        {r.percentileLow === r.percentileHigh
                          ? r.percentileLow
                          : `${r.percentileLow}–${r.percentileHigh}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </details>
      <details>
        <summary>{t.methodTitle}</summary>
        <p>{t.method}</p>
        <ul>
          {SOURCES.map(([k, href]) => (
            <li key={k}>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {t[k]}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
