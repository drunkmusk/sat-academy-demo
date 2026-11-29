"use client";
import { useState } from "react";
import { api, Err, Field, Modal } from "../account/lib";
import { pct } from "./types";
import AddQuestion from "./AddQuestion";
import ResetProgress from "./ResetProgress";
import { AccessDialog, type Access } from "../shared/AccessRequest";
import { ChoiceBody, Stem, type QContent } from "../shared/QContent";

export type Bank = {
  id: number;
  name: string;
  description: string;
  total: number;
  solved: number;
  attempted: number;
  access?: Access;
};

/** The question banks as clickable cards. Everything below the cards shows the selected bank. */
export default function BankCards({
  token,
  banks,
  active,
  onPick,
  student,
  admin,
  onChanged,
}: {
  token: string;
  banks: Bank[];
  active: number | null;
  onPick: (id: number) => void;
  student: boolean;
  admin: boolean;
  onChanged: () => void;
}) {
  const [ask, setAsk] = useState<Bank | null>(null),
    [edit, setEdit] = useState<Bank | "new" | null>(null),
    [imp, setImp] = useState<Bank | null>(null),
    [add, setAdd] = useState<Bank | null>(null),
    [reset, setReset] = useState<Bank | null>(null);
  return (
    <section className="qb-banks" aria-label="Question banks">
      {banks.map((b) => {
        const locked = student && b.access !== undefined && b.access !== "APPROVED";
        return (
          <div key={b.id} className={`qb-bank ${active === b.id ? "on" : ""} ${locked ? "locked" : ""}`}>
            <button
              className="qb-bank-main"
              onClick={() => (locked ? setAsk(b) : onPick(b.id))}
              aria-pressed={active === b.id}
            >
              <span className="qb-bank-top">
                <b>{b.name}</b>
                {locked ? (
                  <span className="qb-lock" aria-label="Locked">
                    🔒
                  </span>
                ) : (
                  active === b.id && <i aria-hidden>✓</i>
                )}
              </span>
              {locked && (
                <span className="qb-lock-note">
                  {b.access === "PENDING"
                    ? "Request sent · waiting for approval"
                    : b.access === "DENIED"
                      ? "Not approved · tap to ask again"
                      : "Tap to ask your teacher for access"}
                </span>
              )}
              {b.description && <small>{b.description}</small>}
              <span className="qb-bank-stat">
                <strong>{b.total}</strong> question{b.total === 1 ? "" : "s"}
                {student && b.total > 0 && (
                  <>
                    {" "}
                    · <strong>{b.solved}</strong> solved
                  </>
                )}
              </span>
              {student && (
                <span className="tp-bar" aria-hidden>
                  <i style={{ width: `${pct(b.solved, b.total)}%` }} />
                </span>
              )}
            </button>
            {(admin || !student) && (
              <span className="qb-bank-tools">
                {!student && (
                  <button onClick={() => setReset(b)} aria-label={`Reset student progress in ${b.name}`}>
                    Reset progress
                  </button>
                )}
                {admin && (
                  <button onClick={() => setAdd(b)} aria-label={`Add a question to ${b.name}`}>
                    Add question
                  </button>
                )}
                {admin && (
                  <button onClick={() => setImp(b)} aria-label={`Import a question file into ${b.name}`}>
                    Import file
                  </button>
                )}
                {admin && (
                  <button onClick={() => setEdit(b)} aria-label={`Edit ${b.name}`}>
                    Edit
                  </button>
                )}
              </span>
            )}
          </div>
        );
      })}
      {admin && (
        <button className="qb-bank add" onClick={() => setEdit("new")}>
          <span>＋</span>Add a bank
        </button>
      )}
      {ask && (
        <AccessDialog
          token={token}
          kind="BANK"
          refId={ask.id}
          name={ask.name}
          status={ask.access ?? "NONE"}
          onClose={() => setAsk(null)}
          onChanged={onChanged}
        />
      )}
      {reset && (
        <ResetProgress
          token={token}
          bank={reset}
          onClose={() => setReset(null)}
          onDone={() => {
            setReset(null);
            onChanged();
          }}
        />
      )}
      {add && (
        <AddQuestion
          token={token}
          bank={add}
          onClose={() => setAdd(null)}
          onDone={(more) => {
            if (!more) setAdd(null);
            onChanged();
          }}
        />
      )}
      {imp && (
        <ImportDialog
          token={token}
          bank={imp}
          onClose={() => setImp(null)}
          onDone={() => {
            setImp(null);
            onChanged();
          }}
        />
      )}
      {edit && (
        <BankDialog
          token={token}
          bank={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function BankDialog({
  token,
  bank,
  onClose,
  onSaved,
}: {
  token: string;
  bank: Bank | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(bank?.name ?? ""),
    [desc, setDesc] = useState(bank?.description ?? ""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [sure, setSure] = useState(false);
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api(token, bank ? `/qb/banks/${bank.id}` : "/qb/banks", bank ? "PUT" : "POST", { name, description: desc });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setErr("");
    try {
      await api(token, `/qb/banks/${bank!.id}`, "DELETE");
      onSaved();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
      setSure(false);
    }
  }
  return (
    <Modal title={bank ? "Edit question bank" : "New question bank"} onClose={onClose} busy={busy}>
      <Field label="Name">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoFocus
          placeholder="e.g. Teacher-made practice set"
        />
      </Field>
      <Field label="Description" hint="optional">
        <textarea
          rows={2}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          maxLength={400}
          placeholder="One or two lines students will see on the card"
        />
      </Field>
      {!bank && (
        <p className="ac-muted" style={{ marginTop: 0 }}>
          The bank starts empty. Questions are added to it when they are imported.
        </p>
      )}
      <Err msg={err} />
      <div className="ac-actions" style={{ justifyContent: "space-between" }}>
        {bank ? (
          sure ? (
            <span className="gp-sure">
              Delete this empty bank?{" "}
              <button className="ac-link danger" onClick={remove} disabled={busy}>
                Yes, delete
              </button>{" "}
              <button className="ac-link" onClick={() => setSure(false)}>
                No
              </button>
            </span>
          ) : (
            <button className="ac-link danger" onClick={() => setSure(true)}>
              Delete bank
            </button>
          )
        ) : (
          <span />
        )}
        <span style={{ display: "flex", gap: 10 }}>
          <button className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" onClick={save} disabled={busy || name.trim().length < 2}>
            {busy ? "Saving…" : "Save"}
          </button>
        </span>
      </div>
    </Modal>
  );
}

type Check = {
  dryRun: boolean;
  count: number;
  added: number;
  updated: number;
  errorCount: number;
  errors: { n: number; externalId: string; message: string }[];
  domains: { domain: string; skills: { skill: string; count: number }[] }[];
  difficulty: Record<string, number>;
};

/** Upload a bank package (JSON), see what would happen and how the first question looks, then import it. Nothing is saved until the second button. */
function ImportDialog({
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
  const [file, setFile] = useState<string>(""),
    [data, setData] = useState<any[] | null>(null),
    [res, setRes] = useState<Check | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  async function pick(f?: File) {
    if (!f) return;
    setErr("");
    setRes(null);
    setData(null);
    setFile(f.name);
    setBusy(true);
    try {
      let parsed: any;
      try {
        parsed = JSON.parse(await f.text());
      } catch {
        throw new Error("This file is not valid JSON.");
      }
      const list = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(list) || !list.length) throw new Error("The file should contain a list of questions.");
      setData(list);
      setRes(await api<Check>(token, `/qb/banks/${bank.id}/import?dryRun=true`, "POST", list));
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  async function run() {
    if (!data) return;
    setBusy(true);
    setErr("");
    try {
      await api(token, `/qb/banks/${bank.id}/import?dryRun=false`, "POST", data);
      onDone();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  const first = data?.[0],
    content: QContent | null =
      first && Array.isArray(first.stem) ? { stem: first.stem, options: first.options ?? {} } : null;
  return (
    <Modal title={`Import into “${bank.name}”`} onClose={onClose} wide busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        Choose a question file (JSON). It is checked first; nothing is saved until you press Import. Questions with an
        id that already exists in this bank are updated, and students keep their answers.
      </p>
      <label className="qb-file">
        <input type="file" accept=".json,application/json" onChange={(e) => pick(e.target.files?.[0])} />
        <span>{file || "Choose a .json file"}</span>
      </label>
      {busy && !res && <p className="ac-muted">Checking…</p>}
      <Err msg={err} />
      {res && (
        <div className="qb-imp">
          <div className="qb-imp-sum">
            <b>{res.count}</b> questions · <b>{res.added}</b> new · <b>{res.updated}</b> to update
            {Object.entries(res.difficulty).map(([d, c]) => (
              <span key={d} className={`q2-d ${d.toLowerCase()}`} style={{ marginLeft: 8 }}>
                {d} {c}
              </span>
            ))}
          </div>
          {res.errorCount > 0 && (
            <div className="qb-imp-err" role="alert">
              <b>
                {res.errorCount} problem{res.errorCount === 1 ? "" : "s"} to fix before importing
              </b>
              <ul>
                {res.errors.map((e, i) => (
                  <li key={i}>
                    Question {e.n}
                    {e.externalId ? ` (${e.externalId})` : ""}: {e.message}
                  </li>
                ))}
              </ul>
              {res.errorCount > res.errors.length && <small>…and {res.errorCount - res.errors.length} more.</small>}
            </div>
          )}
          <details className="qb-imp-topics">
            <summary>Topics in this file</summary>
            {res.domains.map((d) => (
              <div key={d.domain}>
                <b>{d.domain}</b>
                <ul>
                  {d.skills.map((k) => (
                    <li key={k.skill}>
                      {k.skill} <i>{k.count}</i>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
          {content && (
            <div className="qb-imp-prev">
              <small>PREVIEW · QUESTION 1</small>
              <Stem blocks={content.stem} />
              {Object.keys(content.options).length > 0 && (
                <div className="qc-review-opts">
                  {Object.entries(content.options).map(([k, rows]) => (
                    <div key={k}>
                      <b>{k}</b>
                      <ChoiceBody rows={rows as any} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <div className="ac-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={run} disabled={busy || !res || res.errorCount > 0}>
          {busy && res ? "Importing…" : res ? `Import ${res.count} question${res.count === 1 ? "" : "s"}` : "Import"}
        </button>
      </div>
    </Modal>
  );
}
