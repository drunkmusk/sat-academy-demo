"use client";
import { tr } from "../shared/ui-text";
import { useState } from "react";
import { api, Err, Modal } from "../account/lib";

export type Access = "APPROVED" | "PENDING" | "DENIED" | "NONE";

/** What a student sees when they open a question bank or practice test they were not approved for yet. */
export function AccessDialog({
  token,
  kind,
  refId,
  name,
  status,
  onClose,
  onChanged,
}: {
  token: string;
  kind: "BANK" | "TEST" | "RECORDING";
  refId: number;
  name: string;
  status: Access;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [sent, setSent] = useState(status === "PENDING");
  async function send() {
    setBusy(true);
    setErr("");
    try {
      await api(token, "/access/request", "POST", { kind, refId });
      setSent(true);
      onChanged();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  }
  return (
    <Modal title={sent ? tr("Request sent") : tr("Ask your teacher for access")} onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        <b>
          {tr(
            kind === "BANK"
              ? "{name} is a question bank."
              : kind === "RECORDING"
                ? "{name} is a class recording."
                : "{name} is a practice test.",
            { name },
          )}
        </b>{" "}
        {sent
          ? tr("Your teacher was notified. You can start as soon as they approve it, and you will get a notification.")
          : status === "DENIED"
            ? tr("Your last request was not approved. You can ask again.")
            : tr("You can see it, but you need your teacher or an admin to open it for you first.")}
      </p>
      <Err msg={err} />
      <div className="ac-actions">
        {sent ? (
          <button className="primary" onClick={onClose}>
            {tr("OK")}
          </button>
        ) : (
          <>
            <button className="secondary" onClick={onClose} disabled={busy}>
              {tr("Not now")}
            </button>
            <button className="primary" onClick={send} disabled={busy}>
              {busy ? tr("Sending…") : tr("Send request")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
