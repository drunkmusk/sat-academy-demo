"use client";
import { memo, useEffect, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import "./qcontent.css";
import { API } from "../config";

/** Structured question content: text, LaTeX math and SVG drawings, instead of pictures of them. */
export type Run = { t?: string; b?: boolean; i?: boolean; m?: string; draw?: { svg: string; w: number; h: number } };
export type Fig = { svg: string; w: number; h: number };
export type Block = { p?: Run[]; d?: Run[]; fig?: Fig };
export type Row = { runs?: Run[]; fig?: Fig };
export type QContent = { stem: Block[]; options: Record<string, Row[]> };

const cache = new Map<string, string>();
function tex(src: string) {
  let h = cache.get(src);
  if (h === undefined) {
    h = katex.renderToString(src, { throwOnError: false, strict: false, output: "html" });
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(src, h);
  }
  return h;
}
const Tex = memo(function Tex({ src }: { src: string }) {
  return <span className="qc-m" dangerouslySetInnerHTML={{ __html: tex(src) }} />;
});

export const Runs = memo(function Runs({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) =>
        r.m !== undefined ? (
          <Tex key={i} src={r.m} />
        ) : r.draw ? (
          <Drawing key={i} figure={r.draw} inline />
        ) : r.b || r.i ? (
          <span key={i} style={{ fontWeight: r.b ? 700 : undefined, fontStyle: r.i ? "italic" : undefined }}>
            {r.t}
          </span>
        ) : (
          <span key={i}>{r.t}</span>
        ),
      )}
    </>
  );
});
function Drawing({ figure: { svg, w, h }, inline = false }: { figure: Fig; inline?: boolean }) {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Number(w)} ${Number(h)}">${svg}</svg>`;
  return (
    <img
      className={inline ? "qc-draw" : "qc-fig"}
      alt="Figure"
      src={`data:image/svg+xml,${encodeURIComponent(source)}`}
      style={{ width: `${w / 9.8}em`, height: inline ? `${h / 9.8}em` : undefined }}
    />
  );
}

export const Figure = memo(function Figure({ f }: { f: Fig }) {
  return <Drawing figure={f} />;
});
/** The question text, displayed equations and figures. */
export const Stem = memo(function Stem({ blocks }: { blocks: Block[] }) {
  return (
    <div className="qc-text">
      {blocks.map((b, i) =>
        b.fig ? (
          <div className="qc-figwrap" key={i}>
            <Figure f={b.fig} />
          </div>
        ) : b.d ? (
          <div className="qc-display" key={i}>
            <Runs runs={b.d} />
          </div>
        ) : (
          <p key={i}>
            <Runs runs={b.p ?? []} />
          </p>
        ),
      )}
    </div>
  );
});
/** What an answer choice shows next to its letter. */
export const ChoiceBody = memo(function ChoiceBody({ rows }: { rows: Row[] }) {
  return (
    <span className="qc-choice">
      {rows.map((r, n) =>
        r.fig ? (
          <Figure key={n} f={r.fig} />
        ) : (
          <span key={n} className="qc-orow">
            <Runs runs={r.runs ?? []} />
          </span>
        ),
      )}
    </span>
  );
});

/** The written explanation, loaded when it is opened (the server only hands it over once the student has checked an answer). */
export function Rationale({
  token,
  questionId,
  fallback,
  labels,
}: {
  token: string;
  questionId: number;
  fallback?: React.ReactNode;
  /** When given, a request that fails (network or server error) shows a message and a retry button instead of the fallback. */
  labels?: { fail: string; none: string; retry: string };
}) {
  const [paras, setParas] = useState<Run[][] | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setParas(undefined);
    setFailed(false);
    fetch(`${API}/tests/questions/${questionId}/rationale`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (r.status === 404) {
          if (live) setParas(null);
          return;
        }
        if (!r.ok) throw new Error();
        const d = await r.json();
        if (live) setParas(d.rationale);
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        setParas(null);
      });
    return () => {
      live = false;
    };
  }, [token, questionId, tick]);
  if (paras === undefined)
    return (
      <div className="qc-skel" aria-busy>
        <i />
        <i />
        <i />
      </div>
    );
  if (paras === null && failed && labels)
    return (
      <div className="qc-retry" role="alert">
        <p>{labels.fail}</p>
        <button onClick={() => setTick((n) => n + 1)}>{labels.retry}</button>
      </div>
    );
  if (paras === null)
    return <>{fallback ?? <p className="ac-muted">{labels?.none ?? "No written explanation yet."}</p>}</>;
  return (
    <div className="qc-text qc-rationale">
      {paras.map((p, i) => (
        <p key={i}>
          <Runs runs={p} />
        </p>
      ))}
    </div>
  );
}

/** A question with its choices and explanation, for review screens. Falls back to what the caller passes (the old pictures). */
export function QReview({
  token,
  questionId,
  fallback,
  yourAnswer,
  correctAnswer,
}: {
  token: string;
  questionId: number;
  fallback: React.ReactNode;
  /** What the test taker chose (empty when left blank) and the key, so the review shows both. */
  yourAnswer?: string;
  correctAnswer?: string;
}) {
  const [c, setC] = useState<QContent | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setC(undefined);
    fetch(`${API}/tests/questions/${questionId}/content`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const d = await r.json();
        if (live) setC(d);
      })
      .catch(() => live && setC(null));
    return () => {
      live = false;
    };
  }, [token, questionId]);
  if (c === undefined)
    return (
      <div className="qc-skel" aria-busy>
        <i />
        <i />
        <i />
      </div>
    );
  const hasKey = correctAnswer !== undefined,
    mine = (yourAnswer ?? "").trim(),
    key = (correctAnswer ?? "").trim();
  const verdict = !hasKey ? null : !mine ? "blank" : mine.toUpperCase() === key.toUpperCase() ? "right" : "wrong";
  const answerCard = hasKey && (
    <div className={`qc-verdict ${verdict}`} role="status">
      <div>
        <small>Your answer</small>
        <b>{mine || "No answer"}</b>
      </div>
      <div>
        <small>Correct answer</small>
        <b>{key || "—"}</b>
      </div>
      <span>{verdict === "right" ? "Correct" : verdict === "blank" ? "Left blank" : "Incorrect"}</span>
    </div>
  );
  if (c === null)
    return (
      <>
        {answerCard}
        {fallback}
      </>
    );
  return (
    <>
      <Stem blocks={c.stem} />
      {Object.keys(c.options).length > 0 && (
        <div className="qc-review-opts">
          {Object.entries(c.options).map(([k, rows]) => {
            const isKey = hasKey && k.toUpperCase() === key.toUpperCase(),
              isMine = hasKey && k.toUpperCase() === mine.toUpperCase();
            return (
              <div
                key={k}
                className={`${isKey ? "is-key" : ""} ${isMine ? (isKey ? "is-mine-right" : "is-mine-wrong") : ""}`}
              >
                <b>{k}</b>
                <ChoiceBody rows={rows} />
                {(isKey || isMine) && (
                  <em className="qc-tag">
                    {isMine && isKey ? "Your answer · correct" : isKey ? "Correct answer" : "Your answer"}
                  </em>
                )}
              </div>
            );
          })}
        </div>
      )}
      {answerCard}
      <h4>Explanation</h4>
      <Rationale token={token} questionId={questionId} />
    </>
  );
}
