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
  /* The document language follows the page language (the root layout is shared, so it is set here for the home page) */
  useEffect(() => {
    const html = document.documentElement;
    const before = html.lang;
    html.lang = l.toLowerCase();
    return () => {
      html.lang = before || "en";
    };
  }, [l]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    /* Reveal-on-scroll is a small extra, never a gate. Content is visible without JavaScript; the "js" class (which hides it until
     * it scrolls into view) is only set once the check below is wired up; everything at or above the bottom of the screen is
     * always shown, so a fast scroll, the End key or a jump to a section can never leave a blank gap behind; and a jump by link
     * or address shows the whole page at once with no fade. */
    const pending = new Set<HTMLElement>(el.querySelectorAll<HTMLElement>(".rv"));
    const reveal = (n: HTMLElement) => {
      n.classList.add("in");
      pending.delete(n);
    };
    const check = () => {
      const edge = window.innerHeight * 1.08;
      pending.forEach((n) => n.getBoundingClientRect().top < edge && reveal(n));
    };
    const showAll = () => {
      el.classList.add("jump");
      pending.forEach(reveal);
      window.setTimeout(() => el.classList.remove("jump"), 700);
    };
    let raf = 0;
    const onScroll = () => {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          check();
        });
    };
    const click = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('a[href*="#"]')) showAll();
    };
    check();
    el.classList.add("js");
    if (window.location.hash) showAll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("hashchange", showAll);
    el.addEventListener("click", click);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("hashchange", showAll);
      el.removeEventListener("click", click);
    };
  }, [lang]);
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
