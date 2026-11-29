"use client";
import { useEffect, useState } from "react";
import { api, Avatar, Err, Modal } from "../account/lib";
import type { Bank } from "./BankCards";

type Stu = { userId: number; name: string; email: string; attempted: number };

/** Teacher/admin: wipe the practice history of chosen students for ONE bank (answers, saved marks, timings). */
export default function ResetProgress({
  token,
  bank,
  onClose,
  onDone,
}: {
  token: string;
  bank: Bank;
  onClose: () => void;
  onDone: () => void;
}) {
  const [students, setStudents] = useState<Stu[] | null>(null),
    [sel, setSel] = useState<number[]>([]),
    [q, setQ] = useState(""),
    [sure, setSure] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [done, setDone] = useState<{ students: number; answersRemoved: number } | null>(null);
  useEffect(() => {
    api<Stu[]>(token, `/qb/students?bank=${bank.id}`)
      .then(setStudents)
      .catch((e) => setErr(e.message));
  }, [token, bank.id]);
  const shown = (students ?? []).filter((s) => `${s.name} ${s.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const allOn = shown.length > 0 && shown.every((s) => sel.includes(s.userId));
  async function run() {
    setBusy(true);
    setErr("");
    try {
      setDone(await api(token, `/qb/banks/${bank.id}/reset`, "POST", { studentIds: sel }));
    } catch (e: any) {
      setErr(e.message);
      setSure(false);
    }
    setBusy(false);
  }
  if (done)
    return (
      <Modal title="Progress reset" onClose={onDone}>
        <p style={{ marginTop: 0 }}>
          Cleared {done.answersRemoved} answer{done.answersRemoved === 1 ? "" : "s"} for {done.students} student
          {done.students === 1 ? "" : "s"} in “{bank.name}”.
        </p>
        <div className="ac-actions">
          <button className="primary" onClick={onDone}>
            Done
          </button>
        </div>
      </Modal>
    );
  if (sure)
    return (
      <Modal title="Are you sure?" onClose={() => setSure(false)} busy={busy}>
        <Err msg={err} />
        <p style={{ marginTop: 0 }}>
          This erases the answers, saved marks and timings of{" "}
          <b>
            {sel.length} student{sel.length === 1 ? "" : "s"}
          </b>{" "}
          in <b>“{bank.name}”</b> only. Other banks and practice tests are not touched. It cannot be undone.
        </p>
        <div className="ac-actions">
          <button className="secondary" onClick={() => setSure(false)} disabled={busy}>
            Go back
          </button>
          <button className="confirm-delete-chat" onClick={run} disabled={busy}>
            {busy ? "Resetting…" : "Yes, reset progress"}
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title={`Reset progress · ${bank.name}`} onClose={onClose}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        Choose the students whose history in this bank should start again from zero.
      </p>
      <Err msg={err} />
      {students === null && !err ? (
        <p className="ac-muted">Loading students…</p>
      ) : (
        <>
          <div className="ac-tools" style={{ margin: "0 0 10px" }}>
            <input
              type="search"
              placeholder="Search students"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search students"
              style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "10px 14px", flex: 1 }}
            />
            <button
              className="ac-link"
              onClick={() =>
                setSel(
                  allOn
                    ? sel.filter((id) => !shown.some((s) => s.userId === id))
                    : [...new Set([...sel, ...shown.map((s) => s.userId)])],
                )
              }
            >
              {allOn ? "Clear shown" : "Select all shown"}
            </button>
          </div>
          <div className="ac-picker" style={{ maxHeight: 300 }}>
            {shown.map((s) => (
              <label className="ac-pick" key={s.userId}>
                <input
                  type="checkbox"
                  checked={sel.includes(s.userId)}
                  onChange={(e) => setSel(e.target.checked ? [...sel, s.userId] : sel.filter((i) => i !== s.userId))}
                />
                <Avatar name={s.name} size={28} />
                {s.name}
                <small>
                  {s.attempted} question{s.attempted === 1 ? "" : "s"} answered
                </small>
              </label>
            ))}
            {!shown.length && (
              <p className="ac-muted" style={{ padding: 10 }}>
                No student matches.
              </p>
            )}
          </div>
        </>
      )}
      <div className="ac-actions" style={{ marginTop: 16 }}>
        <span className="ac-muted" style={{ marginRight: "auto", alignSelf: "center" }}>
          {sel.length} selected
        </span>
        <button className="secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" onClick={() => setSure(true)} disabled={!sel.length}>
          Reset progress…
        </button>
      </div>
    </Modal>
  );
}
