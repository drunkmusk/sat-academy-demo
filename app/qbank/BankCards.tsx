"use client";
import { plural, tr } from "../shared/ui-text";
import { useState } from "react";
import { pct } from "./types";
import { AccessDialog, type Access } from "../shared/AccessRequest";

export type Bank = {
  id: number;
  name: string;
  description: string;
  total: number;
  solved: number;
  attempted: number;
  access?: Access;
};

/** The student's question banks as clickable cards. Everything below the cards shows the selected bank. */
export default function BankCards({
  token,
  banks,
  active,
  onPick,
  onChanged,
}: {
  token: string;
  banks: Bank[];
  active: number | null;
  onPick: (id: number) => void;
  onChanged: () => void;
}) {
  const [ask, setAsk] = useState<Bank | null>(null);
  return (
    <section className="qb-banks" aria-label={tr("Question banks")}>
      {banks.map((b) => {
        const locked = b.access !== undefined && b.access !== "APPROVED";
        return (
          <div key={b.id} className={`qb-bank ${active === b.id ? "on" : ""} ${locked ? "locked" : ""}`}>
            <button
              className="qb-bank-main"
              onClick={() => (locked ? setAsk(b) : onPick(b.id))}
              aria-pressed={active === b.id}
            >
              <span className="qb-bank-top">
                <b>{tr(b.name)}</b>
                {locked ? (
                  <span className="qb-lock" aria-label={tr("Locked")}>
                    🔒
                  </span>
                ) : (
                  active === b.id && <i aria-hidden>✓</i>
                )}
              </span>
              {locked && (
                <span className="qb-lock-note">
                  {b.access === "PENDING"
                    ? tr("Request sent · waiting for approval")
                    : b.access === "DENIED"
                      ? tr("Not approved · tap to ask again")
                      : tr("Tap to ask your teacher for access")}
                </span>
              )}
              {b.description && <small>{tr(b.description)}</small>}
              <span className="qb-bank-stat">
                <strong>{b.total}</strong>{" "}
                {plural(b.total, ["question", "questions"], "հարց", ["вопрос", "вопроса", "вопросов"])}
                {b.total > 0 && (
                  <>
                    {" "}
                    · <strong>{b.solved}</strong> {tr("solved")}
                  </>
                )}
              </span>
              <span className="tp-bar" aria-hidden>
                <i style={{ width: `${pct(b.solved, b.total)}%` }} />
              </span>
            </button>
          </div>
        );
      })}
      {ask && (
        <AccessDialog
          token={token}
          kind="BANK"
          refId={ask.id}
          name={tr(ask.name)}
          status={ask.access ?? "NONE"}
          onClose={() => setAsk(null)}
          onChanged={onChanged}
        />
      )}
    </section>
  );
}
