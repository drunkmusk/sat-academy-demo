"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../account/lib";
import Logo, { LogoMark } from "../brand/Logo";
import AccessRequests from "../qbank/AccessRequests";
import { useDialog } from "../shared/useDialog";
import ProfileMenu from "../shell/ProfileMenu";
import { Icon, type IconName } from "./icons";
import "../shell/glass.css";
import "./staff.css";

/*
 * The frame around every admin and teacher screen. It draws the navigation; which screens a person may open is
 * decided by the caller, which passes only those.
 */

export type StaffNotification = {
  id: number;
  body: string;
  type: "INVITED" | "SUBMISSION" | "PAYMENT_THRESHOLD" | "ACCESS";
  targetId?: number;
  targetRef?: string;
  read: boolean;
  createdAt: string;
};
type Item = { id: string; label: string };

const GROUPS: { title: string | null; ids: string[] }[] = [
  { title: null, ids: ["home"] },
  { title: "Teaching", ids: ["people", "attendance", "assignments"] },
  { title: "Content", ids: ["qbank", "practice", "books", "recordings"] },
  { title: "Business", ids: ["finance"] },
  { title: "Communication", ids: ["inbox"] },
];
/** The dock takes the first four of these that the person may open; everything is also listed under More. */
const DOCK_ORDER = ["home", "people", "attendance", "inbox", "qbank", "practice"];
const WIDE = "(min-width: 1280px)";

/** Screen ids and icon names are the same words. */
const iconFor = (id: string) => id as IconName;

/** What a notification will actually open: matches openNotification in page.tsx. */
export function notificationAction(n: StaffNotification, pages: { id: string }[]): string | null {
  const has = (id: string) => pages.some((p) => p.id === id);
  if (n.type === "ACCESS") return has("qbank") ? "Open access requests" : null;
  if (n.type === "SUBMISSION") return has("assignments") ? "Open assignments" : null;
  return n.targetId && has("people") ? "Open student profile" : null;
}

/** Where the highlight behind the current item should sit. */
function useMarker(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const measure = () => {
      const el = host.querySelector<HTMLElement>('[aria-current="page"]');
      setBox(
        el && el.offsetWidth ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    host.querySelectorAll("button").forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return [ref, box] as const;
}

export default function StaffShell({
  items,
  view,
  go,
  token,
  userId,
  name,
  role,
  isAdmin,
  unread,
  notifications,
  reload,
  openNotification,
  onAccount,
  onWebsite,
  onLogout,
  children,
}: {
  items: Item[];
  view: string;
  go: (v: string) => void;
  token: string;
  userId: number;
  name: string;
  role: string;
  isAdmin: boolean;
  unread: number;
  notifications: StaffNotification[];
  reload: () => Promise<unknown>;
  openNotification: (n: StaffNotification) => void;
  onAccount: () => void;
  onWebsite: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const sideKey = `stf-side-v1:${userId}`;
  const [expanded, setExpanded] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      const saved = localStorage.getItem(sideKey);
      if (saved) return saved === "open";
    } catch {
      /* private mode */
    }
    return window.matchMedia(WIDE).matches;
  });
  // Until the person chooses, the sidebar follows the screen (turning an iPad, resizing a window).
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const follow = () => {
      try {
        if (localStorage.getItem(sideKey)) return;
      } catch {
        /* private mode */
      }
      setExpanded(mq.matches);
    };
    mq.addEventListener("change", follow);
    return () => mq.removeEventListener("change", follow);
  }, [sideKey]);
  const toggleSide = () => {
    setExpanded(!expanded);
    setTip(null);
    try {
      localStorage.setItem(sideKey, expanded ? "closed" : "open");
    } catch {
      /* private mode */
    }
  };

  // An open menu or drawer belongs to the screen it was opened on: moving elsewhere (even with Back) closes it.
  const [opened, setOpened] = useState<{ kind: "notes" | "requests" | "more"; view: string } | null>(null);
  const panel = opened?.view === view ? opened.kind : null;
  const setPanel = (kind: "notes" | "requests" | "more" | null) => setOpened(kind && { kind, view });
  const close = useCallback(() => setOpened(null), []);
  const requestsRef = useDialog<HTMLDivElement>(panel === "requests", close);
  const moreRef = useDialog<HTMLDivElement>(panel === "more", close);
  const notesRef = useDialog<HTMLDivElement>(panel === "notes", close);

  // The badge on "Access requests": the same list the Access requests screen shows.
  const [pending, setPending] = useState(0);
  const refreshPending = useCallback(() => {
    api<unknown[]>(token, "/access/requests")
      .then((r) => setPending(r.length))
      .catch(() => setPending(0));
  }, [token]);
  useEffect(refreshPending, [refreshPending, view, panel]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) refreshPending();
    }, 30000);
    window.addEventListener("access-changed", refreshPending);
    return () => {
      clearInterval(timer);
      window.removeEventListener("access-changed", refreshPending);
    };
  }, [refreshPending]);

  const known = new Set(GROUPS.flatMap((g) => g.ids));
  const groups = [...GROUPS, { title: "More", ids: items.filter((i) => !known.has(i.id)).map((i) => i.id) }]
    .map((g) => ({ title: g.title, items: g.ids.flatMap((id) => items.filter((i) => i.id === id)) }))
    .filter((g) => g.items.length);
  const dock = DOCK_ORDER.flatMap((id) => items.filter((i) => i.id === id)).slice(0, 4);

  const [sideRef, sideBox] = useMarker([view, expanded, items.length]);
  const [barRef, barBox] = useMarker([view, items.length]);
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const showTip = (label: string, el: HTMLElement) => {
    if (!expanded) setTip({ label, top: el.getBoundingClientRect().top + el.offsetHeight / 2 });
  };

  // Escape closes the account menu (ProfileMenu does that); focus then goes back to its button.
  const accountRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = accountRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") box?.querySelector<HTMLElement>(".pm-trigger")?.focus();
    };
    box?.addEventListener("keydown", onKey);
    return () => box?.removeEventListener("keydown", onKey);
  }, []);

  const current = items.find((i) => i.id === view);
  const section = groups.find((g) => g.items.some((i) => i.id === view))?.title;
  const title = current?.label ?? (view === "account" ? "My account" : "");
  const count = (n: number) => (n > 9 ? "9+" : n);
  const badge = (id: string) =>
    id === "inbox" && unread > 0 ? (
      <b className="stf-badge" aria-label={`${unread} unread`}>
        {count(unread)}
      </b>
    ) : null;
  const unreadNotes = notifications.filter((n) => !n.read).length;

  async function readAll() {
    await api(token, "/notifications/read", "POST", {});
    await reload();
    close();
  }
  async function choose(n: StaffNotification) {
    if (!n.read) {
      await api(token, `/notifications/${n.id}/read`, "POST", {});
      await reload();
    }
    close();
    openNotification(n);
  }

  const list = (inSheet: boolean) =>
    groups.map((g, gi) => (
      <div
        className="stf-group"
        role="group"
        aria-label={g.title ?? "Overview"}
        key={g.title ?? gi}
        data-group={g.title ?? ""}
      >
        {g.title && (
          <p className="stf-group-name" aria-hidden="true">
            {g.title}
          </p>
        )}
        <ul>
          {g.items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="stf-item"
                aria-current={view === i.id ? "page" : undefined}
                onClick={() => {
                  close();
                  setTip(null);
                  go(i.id);
                }}
                onMouseEnter={inSheet ? undefined : (e) => showTip(i.label, e.currentTarget)}
                onMouseLeave={inSheet ? undefined : () => setTip(null)}
                onFocus={inSheet ? undefined : (e) => showTip(i.label, e.currentTarget)}
                onBlur={inSheet ? undefined : () => setTip(null)}
              >
                <Icon name={iconFor(i.id)} />
                <span className="stf-label">{i.label}</span>
                {badge(i.id)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    ));

  return (
    <div className={`app-shell stf ${expanded ? "" : "stf-rail"}`}>
      {/* a button, not a #main link: the address after # belongs to the screen router */}
      <button className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
        Skip to content
      </button>

      <aside className="stf-side">
        <div className="cg-glass stf-side-panel">
          <button type="button" className="stf-brand" onClick={() => go("home")} aria-label="Sample Prep, home">
            {expanded ? <Logo /> : <LogoMark size={30} />}
          </button>
          <nav className="stf-nav" aria-label="Main navigation" onScroll={() => setTip(null)}>
            <div className="stf-list" ref={sideRef}>
              {sideBox && (
                <span
                  className="stf-marker"
                  aria-hidden="true"
                  style={{ transform: `translateY(${sideBox.y}px)`, height: sideBox.h }}
                />
              )}
              {list(false)}
            </div>
          </nav>
          <button
            type="button"
            className="stf-collapse"
            onClick={toggleSide}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
          >
            <Icon name="panel" />
            <span className="stf-label">Collapse</span>
          </button>
        </div>
        {tip && !expanded && (
          <span className="stf-tip" aria-hidden="true" style={{ top: tip.top }}>
            {tip.label}
          </span>
        )}
      </aside>

      <div className="stf-col">
        <header className="stf-top">
          <button type="button" className="stf-mark" onClick={() => go("home")} aria-label="Home">
            <LogoMark size={28} />
          </button>
          <p className="stf-where">
            {section && <span>{section}</span>}
            <b>{title}</b>
          </p>
          <div className="stf-actions">
            <button
              type="button"
              className="stf-action"
              aria-haspopup="dialog"
              aria-expanded={panel === "requests"}
              aria-label={pending ? `Access requests, ${pending} pending` : "Access requests, none pending"}
              onClick={() => setPanel(panel === "requests" ? null : "requests")}
            >
              <Icon name="key" />
              <span className="stf-action-label">Access requests</span>
              {pending > 0 && <b className="stf-badge">{count(pending)}</b>}
            </button>
            <button
              type="button"
              className="stf-action stf-bell"
              aria-haspopup="dialog"
              aria-expanded={panel === "notes"}
              aria-label={unreadNotes ? `Notifications, ${unreadNotes} unread` : "Notifications"}
              onClick={() => setPanel(panel === "notes" ? null : "notes")}
            >
              <Icon name="bell" />
              {unreadNotes > 0 && <b className="stf-badge">{count(unreadNotes)}</b>}
            </button>
            <span className="stf-account" ref={accountRef}>
              <ProfileMenu name={name} role={role} onAccount={onAccount} onWebsite={onWebsite} onLogout={onLogout} />
            </span>
          </div>
        </header>
        <main className="workspace stf-work" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav className="stf-dock cg-glass" aria-label="Main navigation">
        <div className="stf-dock-list" ref={barRef}>
          {barBox && (
            <span
              className="stf-bubble"
              aria-hidden="true"
              style={{ transform: `translateX(${barBox.x}px)`, width: barBox.w }}
            />
          )}
          {dock.map((i) => (
            <button
              type="button"
              key={i.id}
              className="stf-tab"
              aria-current={view === i.id ? "page" : undefined}
              onClick={() => {
                close();
                go(i.id);
              }}
            >
              <Icon name={iconFor(i.id)} size={22} />
              <span>{i.label}</span>
              {badge(i.id)}
            </button>
          ))}
          <button
            type="button"
            className="stf-tab"
            aria-haspopup="dialog"
            aria-expanded={panel === "more"}
            aria-current={current && !dock.some((i) => i.id === view) ? "page" : undefined}
            onClick={() => setPanel(panel === "more" ? null : "more")}
          >
            <Icon name="more" size={22} />
            <span>More</span>
          </button>
        </div>
      </nav>

      {panel && (
        <div
          className={`stf-scrim ${panel === "notes" ? "clear" : ""}`}
          aria-hidden="true"
          onClick={close}
          role="presentation"
        />
      )}
      {panel === "notes" && (
        <div
          className="stf-pop stf-notes"
          role="dialog"
          aria-modal="true"
          aria-label="Notifications"
          ref={notesRef}
          tabIndex={-1}
        >
          <header>
            <div>
              <h2>Notifications</h2>
              <small>{unreadNotes ? `${unreadNotes} unread` : "You're all caught up"}</small>
            </div>
            <button type="button" className="stf-x" onClick={close} aria-label="Close notifications">
              <Icon name="close" />
            </button>
          </header>
          <ul>
            {notifications.map((n) => (
              <li key={n.id}>
                <button type="button" className={n.read ? "" : "unread"} onClick={() => choose(n)}>
                  <i aria-hidden="true" />
                  <span>
                    <b>{n.body}</b>
                    {notificationAction(n, items) && (
                      <small>
                        {notificationAction(n, items)} <Icon name="right" size={12} />
                      </small>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!notifications.length && <p className="stf-none">No notifications</p>}
          {notifications.length > 0 && (
            <footer>
              <button type="button" className="secondary" disabled={!unreadNotes} onClick={readAll}>
                {unreadNotes ? "Mark all as read" : "All notifications read"}
              </button>
            </footer>
          )}
        </div>
      )}
      {panel === "requests" && (
        <div
          className="stf-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Access requests"
          ref={requestsRef}
          tabIndex={-1}
        >
          <header>
            <h2>Access</h2>
            <button type="button" className="stf-x" onClick={close} aria-label="Close access requests">
              <Icon name="close" />
            </button>
          </header>
          <div className="stf-drawer-body">
            <AccessRequests token={token} isAdmin={isAdmin} />
          </div>
        </div>
      )}
      {panel === "more" && (
        <div
          className="stf-pop stf-more"
          role="dialog"
          aria-modal="true"
          aria-label="All pages"
          ref={moreRef}
          tabIndex={-1}
        >
          <header>
            <h2>All pages</h2>
            <button type="button" className="stf-x" onClick={close} aria-label="Close">
              <Icon name="close" />
            </button>
          </header>
          <nav className="stf-more-list" aria-label="All pages">
            {list(true)}
          </nav>
        </div>
      )}
    </div>
  );
}
