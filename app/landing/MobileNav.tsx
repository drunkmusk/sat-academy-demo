"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Disclosure menu for tablet and phone widths. Opens a panel under the floating header, closes with Escape, an outside tap or a
 *  link choice, and returns focus to the button. Section links keep working without JavaScript on the desktop navigation. */
export default function MobileNav({
  openLabel,
  closeLabel,
  navLabel,
  links,
  cta,
  call,
  children,
}: {
  openLabel: string;
  closeLabel: string;
  navLabel: string;
  links: { href: string; label: string }[];
  cta: { href: string; label: string };
  /** Phone link: label plus the anchor attributes (href and tracking hooks) */
  call?: { label: string; href: string } & Record<string, string>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    const away = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  return (
    <div className="gl-mnav" ref={root}>
      <button
        ref={btn}
        type="button"
        className="gl-burger"
        aria-expanded={open}
        aria-controls="gl-mpanel"
        aria-label={open ? closeLabel : openLabel}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden />
        <span aria-hidden />
        <span aria-hidden />
      </button>
      <div id="gl-mpanel" className="gl-mpanel" hidden={!open}>
        <nav aria-label={navLabel}>
          {links.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
        </nav>
        <a className="gl-btn gold" href={cta.href} onClick={() => setOpen(false)}>
          {cta.label}
        </a>
        {call && (
          <a
            className="gl-mcall"
            {...Object.fromEntries(Object.entries(call).filter(([k]) => k !== "label"))}
            onClick={() => setOpen(false)}
          >
            {call.label}
          </a>
        )}
        {children && <div className="gl-mpanel-lang">{children}</div>}
      </div>
    </div>
  );
}
