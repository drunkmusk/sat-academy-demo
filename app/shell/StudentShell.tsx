"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Logo from "../brand/Logo";
import ProfileMenu from "./ProfileMenu";
import { copyFor, fmt, type Copy, type Lang } from "./student-copy";
import { useDialog } from "../shared/useDialog";
import "./glass.css";
import "./student.css";
import "../shared/student-extras.css";

/*
 * The signed-in student frame: floating top navigation on wide screens, a five-tab bar on tablets and phones, and a
 * "More" sheet for the rest. It renders the page it is given; routing, permissions and data stay in page.tsx.
 */

type Key = "home" | "qbank" | "practice" | "books" | "recordings" | "assignments" | "inbox" | "account";

const ICON: Record<string, string> = {
  home: "M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z",
  qbank: "M5 5h14M5 12h14M5 19h9M3 5h.01M3 12h.01M3 19h.01",
  practice: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  inbox: "M4 5h16v11H9l-5 4z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  assignments: "M9 4h6v3H9zM7 5.5H5V20h14V5.5h-2M9 12h6M9 16h4",
  books: "M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10",
  recordings: "M6 4l13 8-13 8z",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0",
};
export const NavIcon = ({ k }: { k: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden focusable="false" className="st-ico">
    <path
      d={ICON[k] ?? ICON.more}
      fill="none"
      stroke="currentColor"
      strokeWidth={k === "more" ? 3.4 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const label = (c: Copy, v: string, short = false) =>
  ({
    home: c.home,
    qbank: short ? c.qbankShort : c.qbank,
    practice: short ? c.practiceShort : c.practice,
    books: c.books,
    recordings: c.recordings,
    assignments: c.assignments,
    inbox: short ? c.inboxShort : c.inbox,
    account: c.account,
  })[v as Key] ?? v;

/** The full-screen learning screens: practice test (.bb), its start countdown (.px-center), question practice (.qp), the book reader (.bk-viewer) and the recording player (.rec-player). */
const IMMERSIVE = ".bb, .qp, .px-center, .bk-viewer, .rec-player";

/** True while a full-screen learning screen (practice test, question practice) covers the app. */
function useImmersive(host: React.RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const check = () => setOn(!!el.querySelector(IMMERSIVE));
    check();
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [host]);
  return on;
}

export default function StudentShell({
  lang,
  view,
  nav,
  unread,
  name,
  go,
  onWebsite,
  onLogout,
  children,
}: {
  lang: Lang;
  view: string;
  /** Pages this student may open, in order (already filtered for tests-only accounts). */
  nav: string[];
  unread: number;
  name: string;
  go: (v: string) => void;
  onWebsite: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const c = copyFor(lang);
  const main = useRef<HTMLElement>(null);
  const immersive = useImmersive(main);
  // the sheet belongs to the screen it was opened on: any navigation closes it
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const more = moreAt === view;
  const lastFocus = useRef<HTMLElement | null>(null);

  // The signed-in app is rendered under the shared root layout (lang="en"): tell screen readers and browser translation
  // which language the student chose, and put the layout's value back when leaving.
  useEffect(() => {
    const root = document.documentElement;
    const before = root.lang;
    root.lang = lang.toLowerCase();
    return () => {
      root.lang = before;
    };
  }, [lang]);
  // Behind a full-screen screen the navigation must not be reachable by keyboard or screen reader.
  // When the screen closes, focus returns to the control that opened it.
  const wasImmersive = useRef(false);
  useEffect(() => {
    if (immersive) {
      lastFocus.current = document.activeElement as HTMLElement | null;
      wasImmersive.current = true;
      return;
    }
    if (!wasImmersive.current) return;
    wasImmersive.current = false;
    const prev = lastFocus.current;
    lastFocus.current = null;
    const idle = !document.activeElement || document.activeElement === document.body;
    if (!idle) return;
    // back to the control that opened the screen, or to the page itself when that control no longer exists
    (prev && prev !== document.body && prev.isConnected ? prev : main.current)?.focus({ preventScroll: true });
  }, [immersive]);

  const tabs = ["home", "qbank", "practice", "inbox"].filter((v) => nav.includes(v));
  const moreItems = [...nav.filter((v) => !tabs.includes(v)), "account"];
  const moreActive = moreItems.includes(view);
  const badge = (v: string) =>
    v === "inbox" && unread > 0 ? (
      <b className="st-badge" aria-hidden>
        {unread > 9 ? "9+" : unread}
      </b>
    ) : null;
  const aria = (v: string) =>
    v === "inbox" && unread > 0 ? `${label(c, v)}, ${fmt(c.unread, { n: unread })}` : undefined;

  return (
    <div className="stu-shell st-root">
      <button className="skip-link" inert={immersive} onClick={() => main.current?.focus()}>
        {c.skip}
      </button>
      <header className="st-top cg-glass" inert={immersive} lang={lang.toLowerCase()}>
        <button className="st-logo" onClick={() => go("home")} aria-label={c.home}>
          <Logo compact />
        </button>
        <nav className="st-nav" aria-label={c.navMain}>
          {nav.map((v) => (
            <button
              key={v}
              className={view === v ? "active" : ""}
              aria-current={view === v ? "page" : undefined}
              aria-label={aria(v)}
              onClick={() => go(v)}
            >
              <span className="long">{label(c, v)}</span>
              <span className="short">{label(c, v, true)}</span>
              {badge(v)}
            </button>
          ))}
        </nav>
        <div className="st-right">
          <ProfileMenu
            name={name}
            role={c.student}
            onAccount={() => go("account")}
            onWebsite={onWebsite}
            onLogout={onLogout}
            labels={{ account: c.account, install: c.install, website: c.website, logout: c.logout }}
          />
        </div>
      </header>
      <main className="stu-main" id="main" tabIndex={-1} ref={main}>
        {children}
      </main>
      <nav className="st-tabs cg-glass" aria-label={c.navMain} inert={immersive} lang={lang.toLowerCase()}>
        {tabs.map((v) => (
          <button
            key={v}
            className={view === v ? "active" : ""}
            aria-current={view === v ? "page" : undefined}
            aria-label={aria(v)}
            onClick={() => go(v)}
          >
            <NavIcon k={v} />
            <span>{label(c, v, true)}</span>
            {badge(v)}
          </button>
        ))}
        <button
          className={moreActive ? "active" : ""}
          aria-haspopup="dialog"
          aria-expanded={more}
          onClick={() => setMoreAt(view)}
        >
          <NavIcon k="more" />
          <span>{c.more}</span>
        </button>
      </nav>
      {more && !immersive && (
        <MoreSheet c={c} lang={lang} items={moreItems} view={view} go={go} close={() => setMoreAt(null)} />
      )}
    </div>
  );
}

function MoreSheet({
  c,
  lang,
  items,
  view,
  go,
  close,
}: {
  c: Copy;
  lang: Lang;
  items: string[];
  view: string;
  go: (v: string) => void;
  close: () => void;
}) {
  const box = useDialog<HTMLDivElement>(true, close);
  return (
    <div
      className="st-sheet-back"
      role="presentation"
      lang={lang.toLowerCase()}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="st-sheet" role="dialog" aria-modal="true" aria-label={c.moreTitle} tabIndex={-1} ref={box}>
        <header>
          <h2>{c.moreTitle}</h2>
          <button className="st-x" onClick={close} aria-label={c.close}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <ul>
          {items.map((v) => (
            <li key={v}>
              <button
                className={view === v ? "active" : ""}
                aria-current={view === v ? "page" : undefined}
                onClick={() => go(v)}
              >
                <NavIcon k={v} />
                <span>{label(c, v)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
