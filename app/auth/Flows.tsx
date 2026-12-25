"use client";
import { tr } from "../shared/ui-text";
import { FieldNote, emailProblem, useTouched } from "../shared/motion";
import { useState } from "react";
import { API } from "../config";

async function post(path: string, body: unknown) {
  let r: Response;
  try {
    r = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(tr("We can’t reach the server. Check your connection and try again."));
  }
  const t = await r.text();
  let j: any = null;
  try {
    j = t ? JSON.parse(t) : null;
  } catch {
    /* not json */
  }
  if (!r.ok) throw new Error(j?.message || tr("Something went wrong. Please try again."));
  return j;
}
const Pass = ({
  label,
  value,
  onChange,
  auto,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  auto: string;
  hint?: string;
}) => {
  const [show, setShow] = useState(false);
  return (
    <label>
      {label}
      {hint && <small className="lg-hint">{hint}</small>}
      <span className="lg-pass">
        <input
          type={show ? "text" : "password"}
          autoComplete={auto}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-label={show ? tr("Hide password") : tr("Show password")}
        >
          {show ? tr("Hide") : tr("Show")}
        </button>
      </span>
    </label>
  );
};
const Steps = ({ n, of }: { n: number; of: number }) => (
  <div className="lg-steps" aria-label={tr("Step {n} of {of}", { n, of })}>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} className={i < n ? "on" : ""} />
    ))}
    <span>{tr("Step {n} of {of}", { n, of })}</span>
  </div>
);
const DevCode = ({ code }: { code?: string }) =>
  code ? (
    <div className="lg-dev">
      <b>{tr("Test mode.")}</b> {tr("Email sending is not connected yet, so here is the code that would be emailed:")}{" "}
      <strong>{code}</strong>
    </div>
  ) : null;

/** Forgot password: email -> code + new password. */
export function ForgotFlow({
  back,
  onDone,
  startEmail,
}: {
  back: () => void;
  onDone: (msg: string) => void;
  startEmail: string;
}) {
  const [step, setStep] = useState(1),
    [email, setEmail] = useState(startEmail),
    [code, setCode] = useState(""),
    [pw, setPw] = useState(""),
    [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [dev, setDev] = useState<string | undefined>();
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await post("/acc/password/forgot", { email: email.trim() });
      setDev(r.devCode);
      setStep(2);
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  }
  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (pw !== pw2) {
      setErr(tr("The two passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      await post("/acc/password/reset", { email: email.trim(), code: code.trim(), password: pw });
      onDone(tr("Your password was changed. Please log in."));
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  }
  return (
    <>
      <h1>{tr("Reset your password")}</h1>
      <p className="lg-sub">
        {step === 1
          ? tr("Enter your email and we’ll send you a 6-digit code.")
          : tr(
              "We sent a code to {email}. Use the newest email; an older code stops working when you ask for a new one. If you were invited and have not signed in yet, the email contains an activation code: go back and use “Enter code”.",
              { email: email.trim() },
            )}
      </p>
      {step === 1 ? (
        <form onSubmit={send} noValidate>
          <label>
            {tr("Email")}
            <input
              type="email"
              autoComplete="username"
              inputMode="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          {err && (
            <div className="lg-error" role="alert">
              {err}
            </div>
          )}
          <button className="primary lg-submit" disabled={busy || !email.trim()}>
            {busy ? tr("Sending…") : tr("Send code")}
          </button>
        </form>
      ) : (
        <form onSubmit={reset} noValidate>
          <DevCode code={dev} />
          <label>
            {tr("6-digit code")}
            <input
              className="lg-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              placeholder="000000"
            />
          </label>
          <Pass
            label={tr("New password")}
            hint={tr("8+ characters, letters and a number")}
            value={pw}
            onChange={setPw}
            auto="new-password"
          />
          <Pass label={tr("Repeat new password")} value={pw2} onChange={setPw2} auto="new-password" />
          {err && (
            <div className="lg-error" role="alert">
              {err}
            </div>
          )}
          <button className="primary lg-submit" disabled={busy || code.length !== 6 || !pw}>
            {busy ? tr("Saving…") : tr("Change password")}
          </button>
          <button
            type="button"
            className="lg-link"
            onClick={() => {
              setStep(1);
              setErr("");
            }}
          >
            {tr("Send a new code")}
          </button>
        </form>
      )}
      <p className="lg-help">
        <button type="button" className="lg-link" onClick={back}>
          {tr("← Back to log in")}
        </button>
      </p>
    </>
  );
}

/** Invitation: email + code -> choose password and confirm contact details. */
export function ActivateFlow({
  back,
  finish,
  startEmail,
}: {
  back: () => void;
  finish: (token: string) => Promise<void>;
  startEmail: string;
}) {
  const [step, setStep] = useState(1),
    [email, setEmail] = useState(startEmail),
    [code, setCode] = useState("");
  const [who, setWho] = useState<{ name: string; role: string } | null>(null);
  const [f, setF] = useState({
    name: "",
    phone: "",
    pref: "EMAIL",
    lang: "EN",
    gName: "",
    gPhone: "",
    gEmail: "",
    pw: "",
    pw2: "",
    accept: false,
  });
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const field = useTouched();
  const problems: Record<string, string> = {
    email: emailProblem(email),
    code: code.length === 6 ? "" : tr("The code has 6 digits."),
    name: f.name.trim() ? "" : tr("Enter your full name."),
    pw:
      f.pw.length >= 8 && /\p{L}/u.test(f.pw) && /\d/.test(f.pw)
        ? ""
        : tr("Use 8+ characters with a letter and a number."),
    pw2: f.pw2 === f.pw ? "" : tr("The two passwords do not match."),
    phone: f.phone.replace(/\D/g, "").length >= 6 ? "" : tr("Enter a phone number we can reach you on."),
  };
  const bad = (k: string) => (field.touched(k) ? problems[k] : "");
  // leaving a field for its own Show button is not leaving it
  const leftBox = (k: string) => (e: React.FocusEvent) =>
    e.currentTarget.contains(e.relatedTarget as Node) || field.leave(k)();
  async function check(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await post("/acc/activate/check", { email: email.trim(), code: code.trim() });
      setWho(r);
      setF((x) => ({ ...x, name: r.name, phone: r.phone || "" }));
      setStep(2);
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  }
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (f.pw !== f.pw2) {
      setErr(tr("The two passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      const r = await post("/acc/activate", {
        email: email.trim(),
        code: code.trim(),
        password: f.pw,
        name: f.name,
        phone: f.phone,
        contactPref: f.pref,
        language: f.lang,
        guardianName: f.gName,
        guardianPhone: f.gPhone,
        guardianEmail: f.gEmail,
        accept: f.accept,
      });
      await finish(r.token);
      return;
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  }
  const student = who?.role === "STUDENT";
  return (
    <>
      <Steps n={step} of={2} />
      {step === 1 ? (
        <>
          <h1>{tr("Activate your account")}</h1>
          <p className="lg-sub">
            {tr("Enter the email address your invitation was sent to and the 6-digit code from that email.")}
          </p>
          <form onSubmit={check} noValidate>
            <label>
              {tr("Email")}
              <input
                type="email"
                autoComplete="username"
                inputMode="email"
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => email && field.leave("email")()}
                aria-invalid={!!bad("email")}
                placeholder="you@example.com"
              />
              <FieldNote msg={bad("email")} />
            </label>
            <label>
              {tr("Invitation code")}
              <input
                className="lg-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                onBlur={() => code && field.leave("code")()}
                aria-invalid={!!bad("code")}
                placeholder="000000"
              />
              <FieldNote msg={bad("code")} />
            </label>
            {err && (
              <div className="lg-error" role="alert">
                {err}
              </div>
            )}
            <button className="primary lg-submit" disabled={busy || !email.trim() || code.length !== 6}>
              {busy ? tr("Checking…") : tr("Continue")}
            </button>
          </form>
        </>
      ) : (
        <>
          <h1>{tr("Welcome, {name}", { name: who?.name.split(" ")[0] ?? "" })}</h1>
          <p className="lg-sub">{tr("Choose your password and confirm how we can reach you.")}</p>
          <form onSubmit={go} noValidate>
            <label>
              {tr("Full name")}
              <input
                autoComplete="name"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
                onBlur={field.leave("name")}
                aria-invalid={!!bad("name")}
              />
              <FieldNote msg={bad("name")} />
            </label>
            <div className="mo-field" onBlur={leftBox("pw")}>
              <Pass
                label={tr("Password")}
                hint={tr("8+ characters, letters and a number")}
                value={f.pw}
                onChange={(v) => setF({ ...f, pw: v })}
                auto="new-password"
              />
              <FieldNote msg={bad("pw")} />
            </div>
            <div className="mo-field" onBlur={leftBox("pw2")}>
              <Pass
                label={tr("Repeat password")}
                value={f.pw2}
                onChange={(v) => setF({ ...f, pw2: v })}
                auto="new-password"
              />
              <FieldNote msg={bad("pw2")} />
            </div>
            <label>
              {tr("Phone / WhatsApp")}
              <small className="lg-hint">{tr("Required. For lesson reminders")}</small>
              <input
                inputMode="tel"
                autoComplete="tel"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
                onBlur={field.leave("phone")}
                aria-invalid={!!bad("phone")}
                placeholder="+1 555 010 1234"
              />
              <FieldNote msg={bad("phone")} />
            </label>
            <div className="lg-grp">
              <span>{tr("How should we contact you?")}</span>
              <div className="lg-seg">
                {(
                  [
                    ["EMAIL", "Email"],
                    ["WHATSAPP", "WhatsApp"],
                    ["PHONE", "Phone call"],
                  ] as const
                ).map(([v, l]) => (
                  <button
                    type="button"
                    key={v}
                    className={f.pref === v ? "on" : ""}
                    onClick={() => setF({ ...f, pref: v })}
                  >
                    {tr(l)}
                  </button>
                ))}
              </div>
            </div>
            <label>
              {tr("Language")}
              <select value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}>
                <option value="EN">English</option>
                <option value="HY">Հայերեն</option>
                <option value="RU">Русский</option>
              </select>
            </label>
            {student && (
              <fieldset className="lg-fs">
                <legend>
                  {tr("Parent or guardian")} <small>{tr("(optional)")}</small>
                </legend>
                <label>
                  {tr("Name")}
                  <input value={f.gName} onChange={(e) => setF({ ...f, gName: e.target.value })} autoComplete="off" />
                </label>
                <div className="lg-two">
                  <label>
                    {tr("Phone")}
                    <input
                      inputMode="tel"
                      value={f.gPhone}
                      onChange={(e) => setF({ ...f, gPhone: e.target.value })}
                      autoComplete="off"
                    />
                  </label>
                  <label>
                    {tr("Email")}
                    <input
                      type="email"
                      value={f.gEmail}
                      onChange={(e) => setF({ ...f, gEmail: e.target.value })}
                      autoComplete="off"
                    />
                  </label>
                </div>
              </fieldset>
            )}
            <label className="lg-check">
              <input type="checkbox" checked={f.accept} onChange={(e) => setF({ ...f, accept: e.target.checked })} />
              <span>
                {tr(
                  "I agree that the academy may contact me about lessons and progress, and that my practice results are visible to my teachers.",
                )}
              </span>
            </label>
            {err && (
              <div className="lg-error" role="alert">
                {err}
              </div>
            )}
            <button
              className="primary lg-submit"
              disabled={busy || !f.name.trim() || !f.phone.trim() || !f.pw || !f.accept}
            >
              {busy ? tr("Creating your account…") : tr("Activate and log in")}
            </button>
          </form>
        </>
      )}
      <p className="lg-help">
        <button type="button" className="lg-link" onClick={back}>
          {tr("← Back to log in")}
        </button>
      </p>
    </>
  );
}
