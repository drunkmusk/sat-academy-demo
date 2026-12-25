import type { ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import "../fonts.css";
import "../tokens.css";
import "./home.css";
import "../motion.css";
import { Glide } from "../shared/motion";
import Logo from "../brand/Logo";
import ChromeColor from "./ChromeColor";
import MobileNav from "./MobileNav";
import { REPO_URL } from "./copy";
import { HOMES } from "./home-copy";
import HeroQuiz from "./HeroQuiz";
import ResultsEvidence from "./ResultsEvidence";
import type { Lang } from "./copy";

/** The home page. A variable (not a literal) because these are full page loads, not client-side routes. */
const HOME_PATH: string = "/";

const SYM: Record<string, string> = { "x+y": "x+y", "x²": "x^2", "%": "\\%", "△": "\\triangle" };
const tex = (src: string) => katex.renderToString(src, { throwOnError: false, strict: false, output: "html" });

/** y = x² − 5x + 6 drawn for the method demo: the curve is computed, not hand-placed, so it is exact. */
const GX = (x: number) => 30 + (x + 0.2) * 50;
const GY = (y: number) => 172 - y * 20;
const PARABOLA = (() => {
  const pts: string[] = [];
  for (let x = -0.2; x <= 5.2001; x += 0.1)
    pts.push(`${pts.length ? "L" : "M"}${GX(x).toFixed(1)} ${GY(x * x - 5 * x + 6).toFixed(1)}`);
  return pts.join(" ");
})();

/** Floating glass navigation. */
export function HomeHeader({
  lang = "EN",
  langSlot,
  loginSlot,
  onTry,
}: {
  lang?: Lang;
  langSlot: ReactNode;
  loginSlot: ReactNode;
  onTry: () => void;
}) {
  const h = HOMES[lang];
  const links = [
    { href: "#results", label: h.nav.results },
    { href: "#method", label: h.nav.method },
    { href: "#platform", label: h.nav.platform },
    { href: "#free", label: h.nav.free },
  ];
  return (
    <header className="gl-header">
      <ChromeColor />
      <a className="gl-logo" href={HOME_PATH} aria-label="Sample Prep Demo">
        <Logo light />
      </a>
      <nav aria-label={h.a11y.sections} className="gl-nav">
        {links.map((l) => (
          <a key={l.href} href={l.href}>
            {l.label}
          </a>
        ))}
      </nav>
      <div className="gl-actions">
        <button type="button" className="gl-enroll" onClick={onTry}>
          {h.nav.enroll}
        </button>
        <span className="gl-lang-slot">{langSlot}</span>
        {loginSlot}
        <MobileNav
          openLabel={h.menu.open}
          closeLabel={h.menu.close}
          navLabel={h.a11y.menu}
          links={links}
          cta={{ href: "#enroll", label: h.nav.enroll }}
        >
          {langSlot}
        </MobileNav>
      </div>
    </header>
  );
}

const FOOT: Record<Lang, [string, string]> = {
  EN: [
    "A portfolio demo of a tutoring platform. All people, scores and content are fictional or original samples.",
    "View the source on GitHub",
  ],
  HY: [
    "Դասավանդման հարթակի պորտֆոլիո դեմո։ Բոլոր մարդիկ, միավորները և բովանդակությունը հորինված են կամ բնօրինակ օրինակներ։",
    "Տեսնել կոդը GitHub-ում",
  ],
  RU: [
    "Портфолио-демо платформы для занятий. Все люди, баллы и контент вымышлены или являются оригинальными примерами.",
    "Исходный код на GitHub",
  ],
};

export function HomeFooter({ lang = "EN" }: { lang?: Lang }) {
  return (
    <footer className="gl-footer">
      <div className="gl-footer-in">
        <div className="gl-footer-brand">
          <Logo light />
          <p>{FOOT[lang][0]}</p>
        </div>
        <div className="gl-footer-meta">
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            {FOOT[lang][1]} ↗
          </a>
        </div>
      </div>
    </footer>
  );
}

/** Everything between the header and the footer of the home page. */
export function HomeBody({ lang, onTry }: { lang: Lang; onTry: () => void }) {
  const h = HOMES[lang];
  return (
    <>
      <section className="gl-hero">
        <div className="gl-hero-glow" aria-hidden />
        <div className="gl-hero-in">
          <div className="gl-hero-copy">
            <span className="gl-eyebrow">{h.hero.eyebrow}</span>
            <h1>{h.hero.h1}</h1>
            <p className="gl-slogan">{h.slogan}</p>
            <p className="gl-sub">
              <span className="gl-sub-long">{h.hero.sub}</span>
              <span className="gl-sub-short">{h.hero.subShort}</span>
            </p>
            <div className="gl-paths">
              <div className="gl-path">
                <button type="button" className="gl-btn gold" onClick={onTry}>
                  <span>{h.hero.enroll}</span>
                  <i aria-hidden>↗</i>
                </button>
                <small>{h.hero.enrollNote}</small>
              </div>
              <div className="gl-path">
                <a className="gl-btn glass" href="/free-practice-test">
                  <span>{h.hero.free}</span>
                  <i aria-hidden>→</i>
                </a>
                <small>{h.hero.freeNote}</small>
              </div>
            </div>
          </div>

          <div className="gl-stage">
            <HeroQuiz
              lang={lang}
              cardLabel={h.hero.cardLabel}
              noCalc={h.hero.noCalc}
              ctaLabel={h.hero.free}
              ctaHref="/free-practice-test"
            />
            <span className="gl-chip c1" aria-hidden>
              {h.hero.chips[0]}
            </span>
            <span className="gl-chip c2" aria-hidden>
              {h.hero.chips[1]}
            </span>
          </div>
        </div>
        <ul className="gl-facts" aria-label={h.a11y.highlights}>
          {h.facts.map(([a, b]) => (
            <li key={a}>
              <strong>{a}</strong>
              <span>{b}</span>
            </li>
          ))}
        </ul>
      </section>

      <section id="results" className="gl-results-wrap">
        <div className="gl-results">
          <div className="gl-res-intro rv">
            <span className="gl-kicker">{h.results.eyebrow}</span>
            <h2>{h.results.title}</h2>
            <p>{h.results.lead}</p>
            <p className="gl-disclaimer">{h.results.note}</p>
          </div>
          <ResultsEvidence
            copy={{
              title: h.results.title,
              carousel: h.results.carousel,
              pause: h.results.pause,
              play: h.results.play,
              skip: h.results.skip,
              scoreName: h.results.scoreName,
              outOf: h.results.outOf,
              open: h.results.evidenceOpen,
              viewer: h.results.viewer,
            }}
          />
        </div>
      </section>

      <section id="method" className="gl-method-band">
        <div className="gl-section gl-method">
          <div className="gl-method-cols">
            <div className="gl-method-head">
              <span className="gl-kicker rv">{h.method.eyebrow}</span>
              <h2 className="rv">{h.method.title}</h2>
              <p className="rv">{h.method.lead}</p>
              <blockquote className="gl-pull rv">{h.slogan}</blockquote>
            </div>
            <ol className="gl-steps">
              {h.method.items.map(([t, d], i) => (
                <li key={t} className="rv">
                  <span className="gl-num">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <h3>{t}</h3>
                    <p>{d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="gl-demo rv">
            <div className="gl-demo-copy">
              <h3>{h.method.demoTitle}</h3>
              <ol>
                {h.method.demoSteps.map((s) => {
                  const parts = s.split(/\s(or)\s/);
                  return (
                    <li key={s}>
                      <span dangerouslySetInnerHTML={{ __html: tex(parts[0]) }} />
                      {parts.length === 3 && (
                        <>
                          {" "}
                          <em>{parts[1]}</em> <span dangerouslySetInnerHTML={{ __html: tex(parts[2]) }} />
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
              <p>{h.method.demoCaption}</p>
            </div>
            <figure className="gl-graph" aria-hidden>
              <svg viewBox="0 0 330 202" role="img">
                <g stroke="rgba(244,239,228,0.14)" strokeWidth="1">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <line key={`h${n}`} x1="10" x2="320" y1={GY(n)} y2={GY(n)} />
                  ))}
                  {[-0, 1, 2, 3, 4, 5].map((n) => (
                    <line key={`v${n}`} y1="10" y2="192" x1={GX(n)} x2={GX(n)} />
                  ))}
                </g>
                <g stroke="rgba(244,239,228,0.55)" strokeWidth="1.5">
                  <line x1="10" x2="320" y1={GY(0)} y2={GY(0)} />
                  <line y1="10" y2="192" x1={GX(0)} x2={GX(0)} />
                </g>
                <path d={PARABOLA} fill="none" stroke="#dcb067" strokeWidth="2.5" strokeLinecap="round" />
                {[2, 3].map((r) => (
                  <g key={r}>
                    <circle cx={GX(r)} cy={GY(0)} r="5.5" fill="#1f2928" stroke="#dcb067" strokeWidth="2.5" />
                    <text
                      x={GX(r)}
                      y={GY(0) + 20}
                      textAnchor="middle"
                      fill="#f4efe4"
                      fontSize="13"
                      fontFamily="Inter, sans-serif"
                      fontWeight="600"
                    >
                      {r}
                    </text>
                  </g>
                ))}
              </svg>
              <figcaption>{h.method.axis}</figcaption>
            </figure>
          </div>
          <div className="gl-domains rv">
            <h3>{h.method.domains}</h3>
            <ul>
              <Glide hover="li" />
              {h.topics.map(([sym, t, d]) => (
                <li key={t} title={d}>
                  <span className="gl-sym" dangerouslySetInnerHTML={{ __html: tex(SYM[sym] ?? sym) }} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="platform" className="gl-section gl-platform">
        <div className="gl-head rv">
          <span className="gl-kicker">{h.platform.eyebrow}</span>
          <h2>{h.platform.title}</h2>
          <p>{h.platform.lead}</p>
        </div>
        <div className="gl-bento">
          <article className="gl-b-exam rv">
            <h3>{h.platform.items[1][0]}</h3>
            <p>{h.platform.items[1][1]}</p>
            <div className="gl-tags" aria-hidden>
              <span>Timer</span>
              <span>Mark for Review</span>
              <span>Desmos</span>
            </div>
          </article>
          <article className="gl-b-bank rv">
            <h3>{h.platform.items[0][0]}</h3>
            <p>{h.platform.items[0][1]}</p>
          </article>
          <article className="gl-b-why rv">
            <h3>{h.platform.items[2][0]}</h3>
            <p>{h.platform.items[2][1]}</p>
            <div
              className="gl-why-line"
              aria-hidden
              dangerouslySetInnerHTML={{ __html: tex("6x + 14 = 2(3x + 7) = 50") }}
            />
          </article>
          <article className="gl-b-track rv">
            <h3>{h.platform.items[3][0]}</h3>
            <p>{h.platform.items[3][1]}</p>
          </article>
          <article className="gl-b-res rv">
            <h3>{h.platform.items[4][0]}</h3>
            <p>{h.platform.items[4][1]}</p>
          </article>
        </div>
        <p className="gl-fine rv">{h.platform.note}</p>
      </section>

      <section className="gl-online-band">
        <div className="gl-hero-glow" aria-hidden />
        <div className="gl-section gl-online">
          <div className="gl-online-head">
            <span className="gl-kicker rv">{h.roles.eyebrow}</span>
            <h2 className="rv">{h.roles.title}</h2>
            <p className="rv">{h.roles.lead}</p>
          </div>
          <ul className="gl-points">
            {h.roles.points.map(([t, d]) => (
              <li key={t} className="rv">
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ul>
          <p className="gl-fine rv">{h.roles.note}</p>
        </div>
      </section>

      <section id="free" className="gl-free-band rv">
        <div className="gl-free-in">
          <div>
            <span className="gl-kicker">{h.free.eyebrow}</span>
            <h2>{h.free.title}</h2>
            <p>{h.free.text}</p>
          </div>
          <a className="gl-btn dark" href="/free-practice-test">
            <span>{h.free.btn}</span>
            <i aria-hidden>→</i>
          </a>
        </div>
      </section>

      <section className="gl-section gl-faq">
        <div className="gl-head rv">
          <h2>{h.faqTitle}</h2>
        </div>
        {h.faq.map(([q, a], i) => (
          <details key={q} className="rv" style={{ transitionDelay: `${i * 50}ms` }}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      <section id="enroll" className="gl-enroll-band">
        <div className="gl-hero-glow" aria-hidden />
        <div className="gl-enrollment rv">
          <div className="gl-enroll-main">
            <span className="gl-kicker">{h.enroll.eyebrow}</span>
            <h2>{h.enroll.title}</h2>
            <p>{h.enroll.text}</p>
            <button type="button" className="gl-btn gold" onClick={onTry}>
              <span>{h.enroll.cta}</span>
              <i aria-hidden>↗</i>
            </button>
            <a className="gl-hero-call" href={REPO_URL} target="_blank" rel="noreferrer">
              <span>{h.enroll.source} ↗</span>
            </a>
          </div>
          <div className="gl-enroll-how">
            <h3>{h.enroll.how}</h3>
            <ol>
              {h.enroll.steps.map(([t, d]) => (
                <li key={t}>
                  <b>{t}</b>
                  <span>{d}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
