"use client";
import { useEffect, useState } from "react";
import { api, Err, Modal } from "../account/lib";
import { cleanAnswer } from "./AnswerKeys";
import AddQuestion from "../qbank/AddQuestion";

type Key = {
  answerType: "MULTIPLE_CHOICE" | "NUMERIC";
  correctAnswer: string;
  acceptedAnswers: string[];
  history: { at: number; by: string; from: string; to: string; reason: string }[];
};

/** Admin-only: change the correct answer of a question (no report needed). Practice tests use the same questions, so one edit fixes both. */
export default function KeyEditor({
  token,
  questionId,
  label,
  onClose,
  onSaved,
  base = "/qb",
}: {
  token: string;
  base?: string;
  questionId: number;
  label?: string;
  onClose: () => void;
  onSaved: (correct: string, regraded: number) => void;
}) {
  const [editQ, setEditQ] = useState(false),
    [k, setK] = useState<Key | null>(null),
    [correct, setCorrect] = useState(""),
    [alt, setAlt] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    api<Key>(token, `${base}/questions/${questionId}/key`)
      .then((r) => {
        setK(r);
        setCorrect(r.correctAnswer);
        setAlt(r.acceptedAnswers.filter((x) => x !== r.correctAnswer).join(", "));
      })
      .catch((e) => setErr(e.message));
  }, [token, questionId]);
  async function save() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ regraded: number; correctAnswer: string }>(
        token,
        `${base}/questions/${questionId}/key`,
        "PUT",
        { correctAnswer: correct, acceptedAnswers: alt.split(/[,;\s]+/).filter(Boolean), reason },
      );
      onSaved(r.correctAnswer, r.regraded);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const changed =
    k && (correct !== k.correctAnswer || alt !== k.acceptedAnswers.filter((x) => x !== k.correctAnswer).join(", "));
  if (editQ)
    return (
      <AddQuestion
        token={token}
        questionId={questionId}
        onClose={() => setEditQ(false)}
        onDone={() => onSaved(correct, 0)}
      />
    );
  return (
    <Modal title={`Answer key${label ? ` · ${label}` : ""}`} onClose={onClose} busy={busy}>
      {!k && !err && <p className="ac-muted">Loading…</p>}
      {k && (
        <>
          <p className="ac-muted" style={{ marginTop: 0 }}>
            Changing the key fixes this question in the Question Bank and in every practice test that uses it. Answers
            students already gave are re-graded, and the change is recorded.
          </p>
          {k.answerType === "MULTIPLE_CHOICE" ? (
            <div className="ac-field">
              <span>Correct choice</span>
              <div className="ac-seg block">
                {["A", "B", "C", "D"].map((c) => (
                  <button key={c} type="button" className={correct === c ? "on" : ""} onClick={() => setCorrect(c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <label className="ac-field">
                <span>Correct answer</span>
                <input
                  value={correct}
                  inputMode="decimal"
                  autoComplete="off"
                  onChange={(e) => setCorrect(cleanAnswer(e.target.value))}
                  placeholder="e.g. 0.75 or 3/4"
                />
              </label>
              <label className="ac-field">
                <span>
                  Also accept<small>other forms of the same answer, separated by commas</small>
                </span>
                <input
                  value={alt}
                  autoComplete="off"
                  onChange={(e) => setAlt(e.target.value.replace(/[^0-9./\-,;\s]/g, ""))}
                  placeholder="e.g. 3/4, .75"
                />
              </label>
            </>
          )}
          <label className="ac-field">
            <span>
              Why<small>optional note for the record</small>
            </span>
            <input
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. College Board key is wrong, checked by hand"
            />
          </label>
          {k.history.length > 0 && (
            <div className="ac-muted" style={{ fontSize: 13, marginBottom: 8 }}>
              <b>Earlier changes</b>
              {k.history.map((h, i) => (
                <div key={i}>
                  {new Date(h.at).toLocaleDateString()} · {h.by}: {h.from} → {h.to}
                  {h.reason ? ` (${h.reason})` : ""}
                </div>
              ))}
            </div>
          )}
          <Err msg={err} />
          <div className="ac-actions">
            <button
              className="secondary"
              style={{ marginRight: "auto" }}
              onClick={() => setEditQ(true)}
              disabled={busy}
            >
              Edit whole question…
            </button>
            <button className="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className="primary" onClick={save} disabled={busy || !correct || !changed}>
              {busy ? "Saving…" : "Save answer key"}
            </button>
          </div>
        </>
      )}
      {!k && err && <Err msg={err} />}
    </Modal>
  );
}
