"use client";
import { setUiLang } from "../shared/ui-text";
import { FieldNote, emailProblem, useTouched } from "../shared/motion";
import "../shared/http";
import { useCallback, useEffect, useState } from "react";
import "../landing/landing.css";
import "./trial.css";
import ChromeColor from "../landing/ChromeColor";
import { API } from "../config";
import { COPY, type Lang } from "../landing/copy";
import { HomeLangSwitch } from "../landing/Landing";
import { HomeFooter, HomeHeader } from "../landing/Home";
import Exam from "../practice/Exam";
import { ResultsView } from "../practice/PracticeApp";
import type { Mod } from "../practice/types";
import { TRIAL } from "./copy";

/** The home page. A variable (not a literal) because these are full page loads, not client-side routes. */
const HOME_PATH: string = "/";

const J = { "Content-Type": "application/json", Authorization: "Bearer session" };
type Me = { id: number; name: string; email: string; testId: number };
type TestRow = { id: number; modules: Mod[]; attempts: { id: number; status: string }[] };
type View =
  | { kind: "loading" }
  | { kind: "gate" }
  | { kind: "intro" }
  | { kind: "exam"; id: number }
  | { kind: "results"; id: number };

export default function Trial() {
  const [lang, setLang] = useState("EN");
  const t = TRIAL[(lang as Lang) in TRIAL ? (lang as Lang) : "EN"];
  const [view, setView] = useState<View>({ kind: "loading" });
  const [me, setMe] = useState<Me | null>(null);
  const [test, setTest] = useState<TestRow | null>(null);
  const [email, setEmail] = useState("");
  const [scope, setScope] = useState<"full" | "math">("full");
  const [mode, setMode] = useState<"TIMED" | "UNTIMED">("TIMED");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState(false);
  useEffect(() => {
    const html = document.documentElement;
    html.lang = ((lang as Lang) in COPY ? lang : "EN").toLowerCase();
  }, [lang]);

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("lang");
    if (q && ["EN", "HY", "RU"].includes(q.toUpperCase())) setTimeout(() => setLang(q.toUpperCase()), 0);
  }, []);

  const load = useCallback(async (): Promise<boolean> => {
    const r = await fetch(`${API}/trial/me`, { headers: J });
    if (!r.ok) return false;
    const d = await r.json();
    if (!d.trial) {
      setAccount(true);
      return false;
    }
    setMe(d);
    const l = await fetch(`${API}/pt/tests`, { headers: J });
    if (l.ok) setTest(((await l.json()) as TestRow[]).find((x) => x.id === d.testId) ?? null);
    return true;
  }, []);
  useEffect(() => {
    const id = setTimeout(() => load().then((ok) => setView({ kind: ok ? "intro" : "gate" })), 0);
    return () => clearTimeout(id);
  }, [load]);

  const field = useTouched();
  const emailBad = field.touched("email") && emailProblem(email) ? t.invalid : "";
  async function join(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (emailProblem(email)) return field.leave("email")();
    setBusy(true);
    try {
      const r = await fetch(`${API}/trial/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (r.status === 409) setErr(t.haveAccount);
      else if (!r.ok) setErr(t.failed);
      else {
        await load();
        setView({ kind: "intro" });
      }
    } catch {
      setErr(t.failed);
    }
    setBusy(false);
  }

  async function begin() {
    if (!test) return;
    setBusy(true);
    setErr("");
    try {
      const mods = test.modules.filter((m) => scope === "full" || m.section === "MATH").map((m) => m.id);
      const r = await fetch(`${API}/pt/attempts`, {
        method: "POST",
        headers: J,
        body: JSON.stringify({ testId: test.id, mode, moduleIds: mods }),
      });
      if (!r.ok) throw new Error();
      setView({ kind: "exam", id: (await r.json()).id });
    } catch {
      setErr(t.failed);
    }
    setBusy(false);
  }

  const backToIntro = useCallback(() => {
    load().then(() => setView({ kind: "intro" }));
  }, [load]);

  if (view.kind === "exam" && me)
    return (
      <Exam
        token="session"
        user={me}
        attemptId={view.id}
        onExit={backToIntro}
        onDone={(id) => setView({ kind: "results", id })}
      />
    );

  if (view.kind === "results")
    return (
      <main className="ld tr-results">
        <ResultsView
          token="session"
          id={view.id}
          fresh
          trial
          backLabel={t.back.replace("website", "test").replace("кайք", "թեստ")}
          onBack={backToIntro}
          after={
            <section className="tr-mk">
              <div>
                <h2>{t.mkTitle}</h2>
                <p>{t.mkLead}</p>
                <ul>
                  {t.mkItems.map(([h, d]) => (
                    <li key={h}>
                      <b>{h}</b>
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="tr-mk-cta">
                <a className="ld-cta" href={HOME_PATH}>
                  {t.mkCta} ↗
                </a>
                <small>{t.mkSub}</small>
                <button
                  type="button"
                  className="tr-link"
                  onClick={() =>
                    document.querySelector(".px-res .panel:last-of-type")?.scrollIntoView({ behavior: "smooth" })
                  }
                >
                  {t.mkReview}
                </button>
              </div>
            </section>
          }
        />
      </main>
    );

  const done = test?.attempts.find((a) => a.status === "COMPLETED");
  const open = test?.attempts.find((a) => a.status === "IN_PROGRESS");
  const L = ((lang as Lang) in COPY ? lang : "EN") as Lang;
  setUiLang(L); // the shared result screens below follow this page's language
  return (
    <main className="gl gl-trial" lang={L.toLowerCase()}>
      <ChromeColor />
      <HomeHeader
        lang={L}
        onTry={() => (location.href = `/?login=1&lang=${L}`)}
        langSlot={<HomeLangSwitch lang={L} setLang={setLang} />}
        loginSlot={
          <a className="gl-login" href={`/?login=1&lang=${L}`}>
            {COPY[L].nav.login}
          </a>
        }
      />
      <section className="gl-tr-hero">
        <div className="gl-hero-glow" aria-hidden />
        <div className="gl-tr-in">
          <div className="gl-tr-copy">
            <a className="gl-tr-back" href={HOME_PATH}>
              {t.back}
            </a>
            <span className="gl-eyebrow">{t.eyebrow}</span>
            <h1>{t.title}</h1>
            <p className="gl-sub">{t.sub}</p>
            <ul className="gl-tr-points">
              {t.points.map((p) => (
                <li key={p}>
                  <i aria-hidden>✓</i>
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="gl-tr-card tr-card">
            {view.kind === "loading" && <p className="tr-quiet">{t.busy}</p>}
            {view.kind === "gate" && !account && (
              <form onSubmit={join} noValidate>
                <h2>{t.formTitle}</h2>
                <label htmlFor="tr-email">{t.email}</label>
                <input
                  id="tr-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => email && field.leave("email")()}
                  placeholder="visitor@example.test"
                  aria-describedby="tr-hint"
                  aria-invalid={!!emailBad}
                />
                <FieldNote msg={emailBad} />
                <small id="tr-hint">{t.emailHint}</small>
                {err && (
                  <p className="tr-err" role="alert">
                    {err}
                  </p>
                )}
                <button className="gl-btn gold" disabled={busy}>
                  {busy ? t.busy : t.go}
                </button>
                <small className="tr-priv">{t.privacy}</small>
              </form>
            )}
            {account && (
              <div>
                <h2>{t.formTitle}</h2>
                <p className="tr-err">{t.haveAccount}</p>
                <a className="gl-btn gold" href={`/?login=1&lang=${L}`}>
                  {t.login}
                </a>
              </div>
            )}
            {view.kind === "gate" && account && null}
            {view.kind === "intro" && (
              <div>
                <h2>{t.welcome}</h2>
                <p className="tr-quiet">{t.introSub}</p>
                {open ? (
                  <button className="gl-btn gold" onClick={() => setView({ kind: "exam", id: open.id })}>
                    {t.resume}
                  </button>
                ) : (
                  <>
                    <fieldset>
                      <legend>{t.scope}</legend>
                      {(["full", "math"] as const).map((s) => (
                        <label key={s} className="tr-radio">
                          <input type="radio" name="scope" checked={scope === s} onChange={() => setScope(s)} />
                          <span>{s === "full" ? t.scopeFull : t.scopeMath}</span>
                        </label>
                      ))}
                    </fieldset>
                    <fieldset>
                      <legend>{t.mode}</legend>
                      {(["TIMED", "UNTIMED"] as const).map((m) => (
                        <label key={m} className="tr-radio">
                          <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
                          <span>{m === "TIMED" ? t.timed : t.untimed}</span>
                        </label>
                      ))}
                    </fieldset>
                    {err && (
                      <p className="tr-err" role="alert">
                        {err}
                      </p>
                    )}
                    <button className="gl-btn gold" onClick={begin} disabled={busy || !test}>
                      {busy ? t.busy : t.start}
                    </button>
                  </>
                )}
                {done && (
                  <button className="tr-link" onClick={() => setView({ kind: "results", id: done.id })}>
                    {t.seeResults}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
      <HomeFooter lang={L} />
    </main>
  );
}
