"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Err } from "../account/lib";
import { Fail, Skeleton } from "../staff/assess";

type Paused = { userId: number; name: string; email: string; secondsLeft: number };
type Req = {
  id: number;
  student: string;
  studentId: number;
  kind: "BANK" | "TEST" | "RECORDING";
  item: string;
  requestedAt: string;
};
const KIND = { BANK: "Question bank", TEST: "Practice test", RECORDING: "Recording" } as const;
/** How many granted rows show before "Show all". */
const FIRST = 15;
const ago = (iso: string) => {
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso.replace(" ", "T")).getTime()) / 60000));
  return m < 2
    ? "just now"
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.floor(m / 60)} h ago`
        : `${Math.floor(m / 1440)} d ago`;
};

/** Staff: students who asked to open a question bank or practice test. */
export default function AccessRequests({
  token,
  onChanged,
  isAdmin,
}: {
  token: string;
  onChanged?: () => void;
  isAdmin?: boolean;
}) {
  const [rows, setRows] = useState<Req[] | null>(null),
    [granted, setGranted] = useState<Req[] | null>(null),
    [sure, setSure] = useState<number | null>(null),
    [q, setQ] = useState(""),
    [err, setErr] = useState(""),
    [failed, setFailed] = useState(false),
    [all, setAll] = useState(false),
    [busy, setBusy] = useState<number | null>(null),
    [paused, setPaused] = useState<Paused[]>([]);
  const waiting = useRef<HTMLElement>(null),
    holders = useRef<HTMLElement>(null);
  const load = useCallback(
    () =>
      Promise.all([
        api<Req[]>(token, "/access/requests").then(setRows),
        api<Req[]>(token, "/access/requests?status=APPROVED").then(setGranted),
        // Admins only: accounts the scraping guard has paused, so a student who is stuck can be freed at once.
        isAdmin ? api<Paused[]>(token, "/security/paused").then(setPaused) : Promise.resolve(),
      ])
        .then(() => setFailed(false))
        .catch(() => setFailed(true)),
    [token, isAdmin],
  );
  async function unblock(p: Paused) {
    setBusy(-p.userId);
    setErr("");
    try {
      await api(token, "/security/unblock", "POST", { userId: p.userId });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(null);
  }
  useEffect(() => {
    load();
  }, [load]);
  // The same list is also open from the staff top bar: a decision made in one place refreshes the others.
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  useEffect(() => {
    const h = () => {
      load();
      changed.current?.();
    };
    window.addEventListener("access-changed", h);
    return () => window.removeEventListener("access-changed", h);
  }, [load]);
  async function decide(id: number, approve: boolean) {
    setBusy(id);
    setErr("");
    try {
      await api(token, `/access/requests/${id}/decide`, "POST", { approve });
      await load();
      window.dispatchEvent(new Event("access-changed"));
      // the decided row is gone: keep the keyboard in this list, but never on another student's Approve button
      requestAnimationFrame(() => waiting.current?.querySelector("h2")?.focus({ preventScroll: true }));
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(null);
  }
  async function revoke(r: Req) {
    setBusy(r.id);
    setErr("");
    try {
      await api(token, "/access/revoke", "POST", { studentId: r.studentId, kind: r.kind, refId: (r as any).refId });
      setSure(null);
      await load();
      window.dispatchEvent(new Event("access-changed"));
      requestAnimationFrame(() => holders.current?.querySelector("h2")?.focus({ preventScroll: true }));
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(null);
  }
  const shown = (granted ?? []).filter(
    (g) => !q.trim() || `${g.student} ${g.item}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <section className="panel qb-access" aria-label="Access requests" ref={waiting}>
        <h2 tabIndex={-1}>Access requests</h2>
        <p className="ac-muted">
          Students can see every question bank and practice test, but only work on the ones you approve.
        </p>
        <Err msg={err} />
        {failed && <Fail message="Could not load the access requests." onRetry={load} />}
        {rows === null ? (
          failed ? null : (
            <Skeleton label="Loading requests" rows={2} />
          )
        ) : !rows.length ? (
          <div className="empty">No students are waiting for access.</div>
        ) : (
          <ul className="qb-access-list">
            {rows.map((r) => (
              <li key={r.id}>
                <span className="qb-access-who">
                  <b>{r.student}</b>
                  <small>
                    <em className={`qb-access-tag ${r.kind === "BANK" ? "bank" : "test"}`}>{KIND[r.kind]}</em>
                    {r.item} · asked {ago(r.requestedAt)}
                  </small>
                </span>
                <span className="qb-access-btns">
                  <button className="secondary" disabled={busy === r.id} onClick={() => decide(r.id, false)}>
                    Deny
                  </button>
                  <button className="primary" disabled={busy === r.id} onClick={() => decide(r.id, true)}>
                    Approve
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {isAdmin && paused.length > 0 && (
        <section className="panel qb-access" aria-label="Paused accounts">
          <h2>Paused accounts</h2>
          <p className="ac-muted">
            The scraping guard paused these accounts because they opened questions far faster than a person reads. The
            pause ends by itself; unblock one now if the student is studying normally.
          </p>
          <ul className="qb-access-list">
            {paused.map((p) => (
              <li key={p.userId}>
                <span className="qb-access-who">
                  <b>{p.name}</b>
                  <small>
                    {p.email} · paused for about {Math.max(1, Math.ceil(p.secondsLeft / 60))} more min
                  </small>
                </span>
                <span className="qb-access-btns">
                  <button className="primary" disabled={busy === -p.userId} onClick={() => unblock(p)}>
                    {busy === -p.userId ? "Unblocking…" : "Unblock"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel qb-access" aria-label="Who has access" ref={holders}>
        <h2 tabIndex={-1}>Who has access</h2>
        <p className="ac-muted">
          {isAdmin
            ? "Students who can work on each question bank and practice test. Revoke closes it for that student again."
            : "Students who can work on each question bank and practice test. Only an admin can revoke access."}
        </p>
        <input
          className="gp-search"
          type="search"
          placeholder="Search by student or by bank / test"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search access"
        />
        {granted === null ? (
          failed ? null : (
            <Skeleton label="Loading access" rows={2} />
          )
        ) : !shown.length ? (
          <div className="empty">{granted.length ? "Nothing matches." : "No student has been given access yet."}</div>
        ) : (
          <ul className="qb-access-list">
            {(all || q.trim() ? shown : shown.slice(0, FIRST)).map((g) => (
              <li key={g.id}>
                <span className="qb-access-who">
                  <b>{g.student}</b>
                  <small>
                    <em className={`qb-access-tag ${g.kind === "BANK" ? "bank" : "test"}`}>{KIND[g.kind]}</em>
                    {g.item}
                  </small>
                </span>
                {isAdmin && (
                  <span className="qb-access-btns">
                    {sure === g.id ? (
                      <>
                        <button className="secondary" autoFocus disabled={busy === g.id} onClick={() => setSure(null)}>
                          Keep
                        </button>
                        <button className="primary" disabled={busy === g.id} onClick={() => revoke(g)}>
                          {busy === g.id ? "Revoking…" : "Yes, revoke"}
                        </button>
                      </>
                    ) : (
                      <button className="secondary" onClick={() => setSure(g.id)}>
                        Revoke
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!q.trim() && shown.length > FIRST && (
          <button type="button" className="as-btn qb-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${shown.length}`}
          </button>
        )}
      </section>
    </>
  );
}
