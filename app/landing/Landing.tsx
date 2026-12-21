"use client";
import { useEffect, useRef } from "react";
import "./landing.css";
import { COPY, type Lang } from "./copy";
import { LANG_SHORT } from "./home-copy";
import { HomeBody, HomeFooter, HomeHeader } from "./Home";

/** Language switch of the free practice test page. */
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

/** Language switch of the glass header. */
export function HomeLangSwitch({ lang, setLang }: { lang: string; setLang: (l: string) => void }) {
  return (
    <div className="gl-lang" role="group" aria-label="Language">
      {(["EN", "HY", "RU"] as Lang[]).map((x) => (
        <button key={x} lang={x.toLowerCase()} aria-pressed={lang === x} onClick={() => setLang(x)}>
          {LANG_SHORT[x]}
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
  const l: Lang = (lang as Lang) in COPY ? (lang as Lang) : "EN";
  const cta = user ? COPY[l].nav.open : COPY[l].nav.login;
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.classList.add("js");
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), io.unobserve(e.target))),
      { threshold: 0.12 },
    );
    el.querySelectorAll(".rv").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);
  return (
    <main className="gl" ref={root} lang={l.toLowerCase()}>
      <HomeHeader
        lang={l}
        onTry={open}
        langSlot={<HomeLangSwitch lang={l} setLang={setLang} />}
        loginSlot={
          <button className="gl-login" onClick={open} style={checking ? { visibility: "hidden" } : undefined}>
            {cta}
          </button>
        }
      />
      <HomeBody lang={l} onTry={open} />
      <HomeFooter lang={l} />
    </main>
  );
}
