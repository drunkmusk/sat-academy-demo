"use client";
import "./landing.css";
import Logo from "../brand/Logo";
import { COPY, REPO_URL, type Lang } from "./copy";

export function LangSwitch({ lang, setLang }: { lang: string; setLang: (l: string) => void }) {
  return (
    <div className="language-switch" role="group" aria-label="Language">
      {["EN", "HY", "RU"].map((x) => (
        <button className={lang === x ? "selected" : ""} onClick={() => setLang(x)} key={x} aria-pressed={lang === x}>
          {x === "HY" ? "ՀՅ" : x}
        </button>
      ))}
    </div>
  );
}

export default function Landing({
  lang,
  setLang,
  user,
  open,
  checking = false,
}: {
  lang: string;
  setLang: (l: string) => void;
  user?: { name: string };
  open: () => void;
  /** True while we ask the server whether the visitor is already signed in (the button stays quiet instead of flashing "Log in"). */
  checking?: boolean;
}) {
  const c = COPY[(lang as Lang) in COPY ? (lang as Lang) : "EN"];
  const cta = user ? c.nav.open : c.nav.login;
  return (
    <main className="ld">
      <header className="ld-header">
        <button
          className="ld-logo"
          onClick={() => scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Sample Prep Demo"
        >
          <Logo />
        </button>
        <nav aria-label="Sections">
          <a href="#features">{c.nav.features}</a>
          <a href="#how">{c.nav.how}</a>
          <a href="#contact">{c.nav.contact}</a>
        </nav>
        <div className="ld-header-actions">
          <LangSwitch lang={lang} setLang={setLang} />
          <button className="primary" onClick={open} style={checking ? { visibility: "hidden" } : undefined}>
            {cta}
          </button>
        </div>
      </header>

      <section className="ld-hero">
        <div className="ld-hero-copy">
          <span className="ld-eyebrow">{c.eyebrow}</span>
          <h1>{c.headline}</h1>
          <p>{c.sub}</p>
          <div className="ld-cta-row">
            <button className="primary big" onClick={open} style={checking ? { visibility: "hidden" } : undefined}>
              {cta}
            </button>
            <a className="ld-ghost" href={REPO_URL} target="_blank" rel="noreferrer">
              {c.ctaSecondary} ↗
            </a>
          </div>
        </div>
        <div className="ld-preview" aria-hidden>
          <div className="ld-preview-bar">
            <b>1</b>
            <span>Mark for Review</span>
            <i>ABC</i>
          </div>
          <p className="ld-q">If 3x + 7 = 25, what is the value of 6x + 14?</p>
          {[
            ["A", "18"],
            ["B", "36"],
            ["C", "43"],
            ["D", "50"],
          ].map(([k, v], i) => (
            <div key={k} className={`ld-opt ${i === 1 ? "sel" : ""}`}>
              <span>{k}</span>
              {v}
            </div>
          ))}
          <div className="ld-preview-foot">
            <span className="ld-progress">
              <i />
            </span>
            <em>Question 1 of 50</em>
          </div>
        </div>
      </section>

      <section className="ld-stats" aria-label="Highlights">
        {c.stats.map(([a, b]) => (
          <div key={a}>
            <strong>{a}</strong>
            <span>{b}</span>
          </div>
        ))}
      </section>

      <section id="features" className="ld-section">
        <h2>{c.featuresTitle}</h2>
        <div className="ld-features">
          {c.features.map(([t, d], i) => (
            <article key={t}>
              <span className="ld-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="how" className="ld-section ld-how">
        <h2>{c.howTitle}</h2>
        <ol>
          {c.steps.map(([t, d], i) => (
            <li key={t}>
              <b>{i + 1}</b>
              <div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="contact" className="ld-banner">
        <div>
          <h2>{c.ctaTitle}</h2>
          <p>{c.ctaText}</p>
        </div>
        <a className="ld-banner-btn" href={REPO_URL} target="_blank" rel="noreferrer">
          {c.ctaButton} ↗
        </a>
      </section>

      <footer className="ld-footer">
        <Logo compact />
        <span>{c.footer}</span>
        <a href={REPO_URL} target="_blank" rel="noreferrer">
          GitHub
        </a>
      </footer>
    </main>
  );
}
