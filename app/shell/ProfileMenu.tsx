"use client";
import { useEffect, useRef, useState } from "react";
import { SHOW_INSTALL, canInstall } from "./InstallHint";

const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();

export default function ProfileMenu({
  name,
  role,
  onWebsite,
  onLogout,
  onAccount,
  placement = "down",
  labels = {},
}: {
  name: string;
  role: string;
  onAccount: () => void;
  onWebsite: () => void;
  onLogout: () => void;
  placement?: "down" | "up";
  /** Menu text in the student's language; English when omitted (staff screens). */
  labels?: { account?: string; install?: string; website?: string; logout?: string };
}) {
  const [open, setOpen] = useState(false),
    [installable, setInstallable] = useState(false);
  useEffect(() => {
    setInstallable(canInstall());
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [open]);
  return (
    <div className="pm" ref={ref}>
      <button className="pm-trigger" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <span className="avatar blue">{initials(name)}</span>
        <span className="pm-id">
          <strong>{name}</strong>
          <small>{role}</small>
        </span>
        <i aria-hidden>⌄</i>
      </button>
      {open && (
        <div className={`pm-menu ${placement}`} role="menu">
          <div className="pm-head">
            <strong>{name}</strong>
            <small>{role}</small>
          </div>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onAccount();
            }}
          >
            {labels.account ?? "My account"}
          </button>
          {installable && (
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(SHOW_INSTALL));
              }}
            >
              {labels.install ?? "Add to Home Screen"}
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onWebsite();
            }}
          >
            {labels.website ?? "Public website"}
          </button>
          <button role="menuitem" className="danger" onClick={onLogout}>
            {labels.logout ?? "Log out"}
          </button>
        </div>
      )}
    </div>
  );
}
