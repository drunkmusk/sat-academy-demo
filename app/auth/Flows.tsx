"use client";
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
    throw new Error("We can’t reach the server. Check your connection and try again.");
  }
  const t = await r.text();
  let j: any = null;
  try {
    j = t ? JSON.parse(t) : null;
  } catch {
    /* not json */
  }
  if (!r.ok) throw new Error(j?.message || "Something went wrong. Please try again.");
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
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>
          {show ? "Hide" : "Show"}
        </button>
      </span>
    </label>
  );
};
const Steps = ({ n, of }: { n: number; of: number }) => (
  <div className="lg-steps" aria-label={`Step ${n} of ${of}`}>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} className={i < n ? "on" : ""} />
    ))}
    <span>
      Step {n} of {of}
    </span>
  </div>
);
const DevCode = ({ code }: { code?: string }) =>
  code ? (
    <div className="lg-dev">
      <b>Test mode.</b> Email sending is not connected yet, so here is the code that would be emailed:{" "}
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
      setErr("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await post("/acc/password/reset", { email: email.trim(), code: code.trim(), password: pw });
      onDone("Your password was changed. Please log in.");
    } catch (x: any) {
      setErr(x.message);
    }
    setBusy(false);
  }
  return (
    <>
      <h1>Reset your password</h1>
      <p className="lg-sub">
        {step === 1
          ? "Enter your email and we’ll send you a 6-digit code."
          : `We sent a code to ${email.trim()}. Use the newest email; an older code stops working when you ask for a new one. If you were invited and have not signed in yet, the email contains an activation code: go back and use “Enter code”.`}
      </p>
      {step === 1 ? (
        <form onSubmit={send} noValidate>
          <label>
            Email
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
            {busy ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form onSubmit={reset} noValidate>
          <DevCode code={dev} />
          <label>
            6-digit code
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
            label="New password"
            hint="8+ characters, letters and a number"
            value={pw}
            onChange={setPw}
            auto="new-password"
          />
          <Pass label="Repeat new password" value={pw2} onChange={setPw2} auto="new-password" />
          {err && (
            <div className="lg-error" role="alert">
              {err}
            </div>
          )}
          <button className="primary lg-submit" disabled={busy || code.length !== 6 || !pw}>
            {busy ? "Saving…" : "Change password"}
          </button>
          <button
            type="button"
            className="lg-link"
            onClick={() => {
              setStep(1);
              setErr("");
            }}
          >
            Send a new code
          </button>
        </form>
      )}
      <p className="lg-help">
        <button type="button" className="lg-link" onClick={back}>
          ← Back to log in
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
      setErr("The two passwords do not match.");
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
          <h1>Activate your account</h1>
          <p className="lg-sub">
            Enter the email address your invitation was sent to and the 6-digit code from that email.
          </p>
          <form onSubmit={check} noValidate>
            <label>
              Email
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
            <label>
              Invitation code
              <input
                className="lg-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
              />
            </label>
            {err && (
              <div className="lg-error" role="alert">
                {err}
              </div>
            )}
            <button className="primary lg-submit" disabled={busy || !email.trim() || code.length !== 6}>
              {busy ? "Checking…" : "Continue"}
            </button>
          </form>
        </>
      ) : (
        <>
          <h1>Welcome, {who?.name.split(" ")[0]}</h1>
          <p className="lg-sub">Choose your password and confirm how we can reach you.</p>
          <form onSubmit={go} noValidate>
            <label>
              Full name
              <input autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </label>
            <Pass
              label="Password"
              hint="8+ characters, letters and a number"
              value={f.pw}
              onChange={(v) => setF({ ...f, pw: v })}
              auto="new-password"
            />
            <Pass label="Repeat password" value={f.pw2} onChange={(v) => setF({ ...f, pw2: v })} auto="new-password" />
            <label>
              Phone / WhatsApp<small className="lg-hint">Required. For lesson reminders</small>
              <input
                inputMode="tel"
                autoComplete="tel"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
                placeholder="+1 555 010 1234"
              />
            </label>
            <div className="lg-grp">
              <span>How should we contact you?</span>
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
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <label>
              Language
              <select value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}>
                <option value="EN">English</option>
                <option value="HY">Հայերեն</option>
                <option value="RU">Русский</option>
              </select>
            </label>
            {student && (
              <fieldset className="lg-fs">
                <legend>
                  Parent or guardian <small>(optional)</small>
                </legend>
                <label>
                  Name
                  <input value={f.gName} onChange={(e) => setF({ ...f, gName: e.target.value })} autoComplete="off" />
                </label>
                <div className="lg-two">
                  <label>
                    Phone
                    <input
                      inputMode="tel"
                      value={f.gPhone}
                      onChange={(e) => setF({ ...f, gPhone: e.target.value })}
                      autoComplete="off"
                    />
                  </label>
                  <label>
                    Email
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
                I agree that the academy may contact me about lessons and progress, and that my practice results are
                visible to my teachers.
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
              {busy ? "Creating your account…" : "Activate and log in"}
            </button>
          </form>
        </>
      )}
      <p className="lg-help">
        <button type="button" className="lg-link" onClick={back}>
          ← Back to log in
        </button>
      </p>
    </>
  );
}
