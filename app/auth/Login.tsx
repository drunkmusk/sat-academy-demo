"use client";
import { tr, uiLang } from "../shared/ui-text";
import { serverText } from "../shared/server-text";
import { FieldNote, emailProblem, useTouched } from "../shared/motion";
import { useEffect, useRef, useState } from "react";
import "./login.css";
import { API } from "../config";
import { REPO_URL } from "../landing/copy";
import { ActivateFlow, ForgotFlow } from "./Flows";

// Public demo accounts. They exist only in this portfolio demo, so the login page offers them as one-click buttons.
const DEMO = [
  ["Admin", "Everything: people, access, finance", "admin@demo.test", "Admin123!"],
  ["Teacher", "Students, attendance, assignments", "teacher@demo.test", "Teacher123!"],
  ["Student", "Question banks, tests, books", "lilit@student.test", "Student123!"],
] as const;

export default function Login({
  done,
  close,
  notice: startNotice = "",
}: {
  done: (token: string, boot: any) => void;
  close?: () => void;
  notice?: string;
}) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false),
    [mode, setMode] = useState<"login" | "forgot" | "activate">("login"),
    [notice, setNotice] = useState(startNotice);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") close?.();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [close]);

  // Sign in with Google: the button appears only when the server has a Google client id configured.
  const googleBox = useRef<HTMLDivElement>(null);
  const [google, setGoogle] = useState<{ clientId: string; nonce: string } | null>(null);
  const loadGoogle = () =>
    fetch(`${API}/auth/config`)
      .then((r) => r.json())
      .then((c) => setGoogle(c.googleClientId ? { clientId: c.googleClientId, nonce: c.nonce } : null))
      .catch(() => setGoogle(null));
  useEffect(() => {
    loadGoogle();
  }, []);
  useEffect(() => {
    if (!google || mode !== "login") return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      const gsi = (window as any).google?.accounts?.id;
      if (!gsi || !googleBox.current) return;
      gsi.initialize({
        client_id: google.clientId,
        nonce: google.nonce,
        callback: async ({ credential }: { credential: string }) => {
          setError("");
          setBusy(true);
          try {
            const r = await fetch(`${API}/auth/google`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ credential }),
            });
            if (!r.ok) {
              let m = "";
              try {
                m = (await r.json()).message;
              } catch {
                /* ignore */
              }
              throw new Error(m || tr("Google sign-in failed. Please try again."));
            }
            await finish((await r.json()).token);
          } catch (err: any) {
            setError(err.message);
            loadGoogle();
          }
          setBusy(false);
        },
      });
      gsi.renderButton(googleBox.current, { theme: "outline", size: "large", text: "signin_with", width: 320 });
    };
    document.head.appendChild(script);
    return () => {
      script.remove();
    };
  }, [google, mode]);

  async function finish(token: string) {
    const b = await fetch(`${API}/bootstrap`);
    if (!b.ok) throw new Error(tr("We couldn’t load your workspace. Please try again."));
    done(token, await b.json());
  }
  const field = useTouched();
  const emailBad = field.touched("email") ? emailProblem(email) : "";
  const passBad = field.touched("password") && !password ? tr("Enter your password.") : "";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (r.status === 401) throw new Error(tr("That email and password don’t match. Please try again."));
      if (r.status === 403 || r.status === 429) {
        let m = "";
        try {
          m = (await r.json()).message;
        } catch {
          /* ignore */
        }
        throw new Error(m || tr("This account cannot sign in right now."));
      }
      if (!r.ok) throw new Error(tr("We couldn’t sign you in right now. Please try again in a moment."));
      await finish((await r.json()).token);
    } catch (err: any) {
      setError(
        err instanceof TypeError ? tr("We can’t reach the server. Check your connection and try again.") : err.message,
      );
    }
    setBusy(false);
  }

  return (
    <div className="lg-back" onClick={close ? () => close() : undefined}>
      <section className="lg" role="dialog" aria-label={tr("Log in")} onClick={(e) => e.stopPropagation()}>
        <aside className="lg-side">
          <div className="lg-logo">
            <img src="/brand/logo-stacked.png" alt="Sample Prep Demo" />
          </div>
          <div>
            <h2>{tr("Practice. Review. Improve.")}</h2>
            <p>
              {tr("Original SAT-style Math practice, step-by-step explanations and your progress in one calm place.")}
            </p>
          </div>
          <small>{tr("SAT Math · Practice platform demo")}</small>
        </aside>
        <div className="lg-form">
          {close && (
            <button className="lg-x" onClick={close} aria-label={tr("Close")}>
              ×
            </button>
          )}
          {mode === "forgot" && (
            <ForgotFlow
              startEmail={email}
              back={() => setMode("login")}
              onDone={(m) => {
                setNotice(m);
                setPassword("");
                setMode("login");
              }}
            />
          )}
          {mode === "activate" && <ActivateFlow startEmail={email} back={() => setMode("login")} finish={finish} />}
          {mode === "login" && (
            <>
              <h1>{tr("Welcome back")}</h1>
              <p className="lg-sub">{tr("Log in with your email and password.")}</p>
              {notice && (
                <div className={startNotice && notice === startNotice ? "lg-warn" : "lg-ok"} role="status">
                  {startNotice && notice === startNotice ? "ⓘ" : "✓"} {tr(notice)}
                </div>
              )}
              <form onSubmit={submit} noValidate>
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
                    placeholder="you@example.com"
                    aria-invalid={!!emailBad}
                    aria-describedby={emailBad ? "lg-email-note" : undefined}
                    required
                  />
                  <FieldNote id="lg-email-note" msg={emailBad} />
                </label>
                <label>
                  {tr("Password")}
                  <span className="lg-pass">
                    <input
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onBlur={(e) => e.relatedTarget?.closest(".lg-pass") || (email && field.leave("password")())}
                      placeholder={tr("Your password")}
                      aria-invalid={!!passBad}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      aria-label={show ? tr("Hide password") : tr("Show password")}
                    >
                      {show ? tr("Hide") : tr("Show")}
                    </button>
                  </span>
                  <FieldNote msg={passBad} />
                </label>
                {error && (
                  <div className="lg-error" role="alert">
                    {serverText(error, uiLang().toLowerCase())}
                  </div>
                )}
                <button className="primary lg-submit" disabled={busy || !email.trim() || !password}>
                  {busy ? tr("Signing in…") : tr("Log in")}
                </button>
                <button
                  type="button"
                  className="lg-link"
                  onClick={() => {
                    setError("");
                    setNotice("");
                    setMode("forgot");
                  }}
                >
                  {tr("Forgot password?")}
                </button>
              </form>
              {google && (
                <div className="lg-google">
                  <div className="lg-or">
                    <span>{tr("or")}</span>
                  </div>
                  <div ref={googleBox} />
                </div>
              )}
              <div className="lg-try">
                <b>Try the demo</b>
                <small>Pick a role and the login details are filled in for you.</small>
                <div>
                  {DEMO.map(([name, about, e, p]) => (
                    <button
                      type="button"
                      key={name}
                      className={email === e ? "on" : ""}
                      onClick={() => {
                        setEmail(e);
                        setPassword(p);
                        setError("");
                      }}
                    >
                      <strong>{name}</strong>
                      <span>{about}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="lg-invite">
                <div>
                  <b>{tr("Have an invitation?")}</b>
                  <small>{tr("Use the 6-digit code from your email to activate your account.")}</small>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setError("");
                    setNotice("");
                    setMode("activate");
                  }}
                >
                  {tr("Enter code")}
                </button>
              </div>
              <p className="lg-help">
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  {tr("View the source")}
                </a>
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
