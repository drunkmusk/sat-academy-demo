"use client";
import { useState } from "react";
import { Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import { Icon } from "../staff/icons";
import Layer from "../people/Layer";
import AddQuestion from "./AddQuestion";
import ResetProgress from "./ResetProgress";
import { BankDialog, ImportDialog } from "./BankDialogs";
import type { Bank } from "./BankCards";

/** Staff: the question banks themselves and everything that can be done to them. */
export default function BankManager({
  token,
  banks,
  failed,
  admin,
  onRetry,
  onChanged,
  onPreview,
}: {
  token: string;
  banks: Bank[] | null;
  failed: boolean;
  admin: boolean;
  onRetry: () => void;
  onChanged: () => void;
  onPreview: (id: number) => void;
}) {
  const [q, setQ] = useState(""),
    [edit, setEdit] = useState<Bank | "new" | null>(null),
    [imp, setImp] = useState<Bank | null>(null),
    [add, setAdd] = useState<Bank | null>(null),
    [reset, setReset] = useState<Bank | null>(null);
  const shown = (banks ?? []).filter((b) =>
    `${b.name} ${b.description ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const total = (banks ?? []).reduce((a, b) => a + b.total, 0);
  return (
    <>
      <div className="as-bar">
        <SearchBox value={q} onChange={setQ} label="Search question banks" />
        {banks && !failed && (
          <p className="as-note" role="status">
            {shown.length === banks.length ? banks.length : `${shown.length} of ${banks.length}`} bank
            {banks.length === 1 ? "" : "s"} · {total} question{total === 1 ? "" : "s"}
          </p>
        )}
        {admin && (
          <button type="button" className="as-btn gold as-end" onClick={() => setEdit("new")}>
            <Icon name="plus" size={18} />
            Add a bank
          </button>
        )}
      </div>
      {!admin && (
        <p className="as-note">
          Only an administrator can add, import or edit questions. You can reset your students’ progress.
        </p>
      )}
      {failed ? (
        <Fail message="Could not load the question banks." onRetry={onRetry} />
      ) : banks === null ? (
        <Skeleton label="Loading question banks" />
      ) : !banks.length ? (
        <Empty title="No question banks yet">{admin ? "Add a bank, then add or import its questions." : null}</Empty>
      ) : !shown.length ? (
        <Empty
          title="No bank matches"
          action={
            <button type="button" className="as-btn" onClick={() => setQ("")}>
              Clear search
            </button>
          }
        />
      ) : (
        <div className="as-card">
          <ul className="as-list" aria-label="Question banks">
            {shown.map((b) => (
              <li key={b.id} className="as-item stack">
                <div>
                  <h3>
                    {b.name}
                    <span className={`as-pill ${b.total ? "" : "warn"}`}>
                      {b.total ? `${b.total} question${b.total === 1 ? "" : "s"}` : "Empty"}
                    </span>
                  </h3>
                  {b.description && <p>{b.description}</p>}
                </div>
                <div className="as-actions">
                  {admin && (
                    <button
                      type="button"
                      className="as-btn"
                      onClick={() => setAdd(b)}
                      aria-label={`Add a question to ${b.name}`}
                    >
                      <Icon name="plus" size={16} />
                      Add question
                    </button>
                  )}
                  {admin && (
                    <button
                      type="button"
                      className="as-btn"
                      onClick={() => setImp(b)}
                      aria-label={`Import a question file into ${b.name}`}
                    >
                      Import file
                    </button>
                  )}
                  {admin && (
                    <button type="button" className="as-btn" onClick={() => setEdit(b)} aria-label={`Edit ${b.name}`}>
                      <Icon name="edit" size={16} />
                      Edit bank
                    </button>
                  )}
                  <button
                    type="button"
                    className="as-btn"
                    onClick={() => onPreview(b.id)}
                    aria-label={`Preview ${b.name}`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    className="as-btn danger"
                    onClick={() => setReset(b)}
                    aria-label={`Reset student progress in ${b.name}`}
                  >
                    Reset progress
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {reset && (
        <Layer>
          <ResetProgress
            token={token}
            bank={reset}
            onClose={() => setReset(null)}
            onDone={() => {
              setReset(null);
              onChanged();
            }}
          />
        </Layer>
      )}
      {add && (
        <Layer>
          <AddQuestion
            token={token}
            bank={add}
            onClose={() => setAdd(null)}
            onDone={(more) => {
              if (!more) setAdd(null);
              onChanged();
            }}
          />
        </Layer>
      )}
      {imp && (
        <Layer>
          <ImportDialog
            token={token}
            bank={imp}
            onClose={() => setImp(null)}
            onDone={() => {
              setImp(null);
              onChanged();
            }}
          />
        </Layer>
      )}
      {edit && (
        <Layer>
          <BankDialog
            token={token}
            bank={edit === "new" ? null : edit}
            onClose={() => setEdit(null)}
            onSaved={() => {
              setEdit(null);
              onChanged();
            }}
          />
        </Layer>
      )}
    </>
  );
}
