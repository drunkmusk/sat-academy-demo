"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Modal } from "../account/lib";
import KeyEditor from "../shared/KeyEditor";
import { QReview } from "../shared/QContent";
import Layer from "../people/Layer";
import { Chips, Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import AddQuestion from "./AddQuestion";

type Report = {
  id: number;
  questionId: number;
  ordinal: number;
  skill: string;
  category: string;
  note: string;
  reporter: string;
  createdAt: string | number;
};
const CATEGORIES = ["WRONG_KEY", "TYPO", "IMAGE", "OTHER"] as const;
const LABEL: Record<string, string> = {
  WRONG_KEY: "Wrong answer key",
  TYPO: "Typo / wording",
  IMAGE: "Image problem",
  OTHER: "Other",
};
type Cat = "all" | (typeof CATEGORIES)[number];

/** Staff: questions students have reported. Admins can correct them; anyone on staff can close a report. */
export default function StaffReports({
  token,
  isAdmin,
  onCount,
}: {
  token: string;
  isAdmin: boolean;
  onCount: (n: number) => void;
}) {
  const [rows, setRows] = useState<Report[] | null>(null),
    [failed, setFailed] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(""),
    [busy, setBusy] = useState<number | null>(null),
    [cat, setCat] = useState<Cat>("all"),
    [q, setQ] = useState("");
  const [look, setLook] = useState<Report | null>(null),
    [editing, setEditing] = useState<Report | null>(null),
    [keyFor, setKeyFor] = useState<Report | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const reload = useCallback(
    () =>
      api<Report[]>(token, "/qb/reports?status=OPEN")
        .then((r) => {
          setRows(r);
          setFailed(false);
          onCount(r.length);
        })
        .catch(() => setFailed(true)),
    [token, onCount],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  async function mark(r: Report, next: "RESOLVED" | "DISMISSED") {
    setBusy(r.id);
    setError("");
    try {
      await api(token, `/qb/reports/${r.id}`, "PUT", { status: next });
      await reload();
      setDone(`Question ${r.ordinal}: report ${next === "RESOLVED" ? "marked fixed" : "dismissed"}.`);
      // the row, and the button that had focus, are gone
      requestAnimationFrame(() => status.current?.focus({ preventScroll: true }));
    } catch {
      setError("The report was not updated. Check the connection and try again.");
    }
    setBusy(null);
  }
  if (failed && !rows) return <Fail message="Could not load reported questions." onRetry={reload} />;
  if (!rows) return <Skeleton label="Loading reported questions" />;
  const shown = rows
    .filter((r) => cat === "all" || r.category === cat)
    .filter((r) => `${r.ordinal} ${r.skill} ${r.reporter} ${r.note}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      {failed && <Fail message="Could not refresh the list." onRetry={reload} />}
      {error && (
        <div className="as-fail" role="alert">
          <span>{error}</span>
        </div>
      )}
      <p className="as-note" ref={status} tabIndex={-1} role="status" hidden={!done}>
        {done}
      </p>
      {!rows.length ? (
        <Empty title="No open reports">Reports that students send from a question appear here.</Empty>
      ) : (
        <>
          <div className="as-bar">
            <SearchBox value={q} onChange={setQ} label="Search reports" />
          </div>
          <Chips
            label="Kind of problem"
            value={cat}
            onChange={setCat}
            options={[
              { key: "all", label: "All", count: rows.length },
              ...CATEGORIES.map((c) => ({
                key: c,
                label: LABEL[c],
                count: rows.filter((r) => r.category === c).length,
              })),
            ]}
          />
          {!shown.length ? (
            <Empty
              title="No report matches"
              action={
                <button
                  type="button"
                  className="as-btn"
                  onClick={() => {
                    setQ("");
                    setCat("all");
                  }}
                >
                  Show all reports
                </button>
              }
            />
          ) : (
            <div className="as-card">
              <ul className="as-list" aria-label="Open reports">
                {shown.map((r) => (
                  <li key={r.id} className="as-item stack">
                    <div>
                      <h3>
                        Question {r.ordinal} · {r.skill}
                        <span className={`as-pill ${r.category === "WRONG_KEY" ? "bad" : "warn"}`}>
                          {LABEL[r.category] ?? r.category}
                        </span>
                      </h3>
                      <p className="as-quote">{r.note || "The student did not add a note."}</p>
                      <p className="as-meta">
                        <span>{r.reporter}</span>
                        <span>
                          {new Date(r.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                      </p>
                    </div>
                    <div className="as-actions">
                      <button type="button" className="as-btn" onClick={() => setLook(r)}>
                        Open question
                      </button>
                      {isAdmin && (
                        <button type="button" className="as-btn" onClick={() => setEditing(r)}>
                          Edit question
                        </button>
                      )}
                      {isAdmin && r.category === "WRONG_KEY" && (
                        <button type="button" className="as-btn" onClick={() => setKeyFor(r)}>
                          Fix answer key
                        </button>
                      )}
                      <button
                        type="button"
                        className="as-btn"
                        disabled={busy === r.id}
                        onClick={() => mark(r, "DISMISSED")}
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        className="as-btn gold"
                        disabled={busy === r.id}
                        onClick={() => mark(r, "RESOLVED")}
                      >
                        Mark fixed
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {look && (
        <Layer>
          <Modal title={`Question ${look.ordinal} · ${look.skill}`} onClose={() => setLook(null)} wide>
            <p className="ac-muted" style={{ marginTop: 0 }}>
              {LABEL[look.category] ?? look.category}: {look.note || "no note"} · reported by {look.reporter}
            </p>
            <QReview
              token={token}
              questionId={look.questionId}
              fallback={<p className="ac-muted">The question could not be shown.</p>}
            />
            <div className="ac-actions">
              {isAdmin && (
                <button
                  className="secondary"
                  onClick={() => {
                    setEditing(look);
                    setLook(null);
                  }}
                >
                  Edit question
                </button>
              )}
              {isAdmin && (
                <button
                  className="secondary"
                  onClick={() => {
                    setKeyFor(look);
                    setLook(null);
                  }}
                >
                  Fix answer key
                </button>
              )}
              <button className="primary" onClick={() => setLook(null)}>
                Close
              </button>
            </div>
          </Modal>
        </Layer>
      )}
      {editing && (
        <Layer>
          <AddQuestion
            token={token}
            questionId={editing.questionId}
            onClose={() => setEditing(null)}
            onDone={(_, removed) => {
              setDone(`Question ${editing.ordinal} ${removed ? "deleted" : "saved"}.`);
              setEditing(null);
              // take its reports out now, so focus is not handed back to a row about to disappear
              if (removed) setRows((now) => now?.filter((r) => r.questionId !== editing.questionId) ?? null);
              reload();
              // a deleted question takes its row, and the button that had focus, with it
              if (removed) requestAnimationFrame(() => status.current?.focus({ preventScroll: true }));
            }}
          />
        </Layer>
      )}
      {keyFor && (
        <Layer>
          <KeyEditor
            token={token}
            questionId={keyFor.questionId}
            label={`Question ${keyFor.ordinal}`}
            onClose={() => setKeyFor(null)}
            onSaved={() => {
              setDone(`Question ${keyFor.ordinal}: answer key saved.`);
              setKeyFor(null);
              reload();
            }}
          />
        </Layer>
      )}
    </>
  );
}
