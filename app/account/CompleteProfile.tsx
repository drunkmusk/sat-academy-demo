"use client";
import { setUiLang, tr } from "../shared/ui-text";
import { useState } from "react";
import { api, Err, Field, PREFS, type Person } from "./lib";
import Logo from "../brand/Logo";

/** Shown once, before the app, when a signed-in person has no phone number on file. */
export default function CompleteProfile({
  token,
  me,
  onDone,
  onLogout,
}: {
  token: string;
  me: Person;
  onDone: () => void;
  onLogout: () => void;
}) {
  const [f, setF] = useState({
    name: me.name,
    phone: me.phone,
    language: me.language || "EN",
    contactPref: me.contactPref || "EMAIL",
    guardianName: me.guardianName || "",
    guardianPhone: me.guardianPhone || "",
    guardianEmail: me.guardianEmail || "",
  });
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  setUiLang(f.language); // the screen follows the language picked on it
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await api(token, "/acc/me", "PUT", f);
      onDone();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="ac-complete">
      <section className="ac-card">
        <div style={{ marginBottom: 14 }}>
          <Logo compact />
        </div>
        <h1>{tr("One more step, {name}", { name: me.name.split(" ")[0] })}</h1>
        <p className="ac-muted" style={{ fontSize: 15, marginTop: 0 }}>
          {tr("Please confirm how your teachers can reach you. You can change this later in My account.")}
        </p>
        <Err msg={err} />
        <Field label={tr("Full name")}>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" />
        </Field>
        <Field label={tr("Phone / WhatsApp")} hint={tr("Required")}>
          <input
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
            placeholder="+1 555 010 1234"
            inputMode="tel"
            autoComplete="tel"
            autoFocus
          />
        </Field>
        <div className="ac-field">
          <span>{tr("How should we contact you?")}</span>
          <div className="ac-seg block">
            {Object.entries(PREFS).map(([k, v]) => (
              <button
                type="button"
                key={k}
                className={f.contactPref === k ? "on" : ""}
                onClick={() => setF({ ...f, contactPref: k })}
              >
                {tr(v)}
              </button>
            ))}
          </div>
        </div>
        <Field label={tr("Language")}>
          <select value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })}>
            <option value="EN">English</option>
            <option value="HY">Հայերեն</option>
            <option value="RU">Русский</option>
          </select>
        </Field>
        {me.role === "STUDENT" && (
          <div className="ac-sec" style={{ background: "var(--bg-soft)" }}>
            <h3>
              {tr("Parent or guardian")} <small className="ac-muted">{tr("(optional)")}</small>
            </h3>
            <Field label={tr("Name")}>
              <input value={f.guardianName} onChange={(e) => setF({ ...f, guardianName: e.target.value })} />
            </Field>
            <div className="ac-row2">
              <Field label={tr("Phone")}>
                <input
                  value={f.guardianPhone}
                  onChange={(e) => setF({ ...f, guardianPhone: e.target.value })}
                  inputMode="tel"
                />
              </Field>
              <Field label={tr("Email")}>
                <input
                  value={f.guardianEmail}
                  onChange={(e) => setF({ ...f, guardianEmail: e.target.value })}
                  type="email"
                />
              </Field>
            </div>
          </div>
        )}
        <div className="ac-actions" style={{ justifyContent: "space-between", marginTop: 16 }}>
          <button className="ac-link" onClick={onLogout}>
            {tr("Log out")}
          </button>
          <button className="primary" disabled={busy || !f.phone.trim() || !f.name.trim()} onClick={save}>
            {busy ? tr("Saving…") : tr("Save and continue")}
          </button>
        </div>
      </section>
    </div>
  );
}
