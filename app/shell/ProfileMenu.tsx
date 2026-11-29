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
}: {
  name: string;
  role: string;
  onAccount: () => void;
  onWebsite: () => void;
  onLogout: () => void;
  placement?: "down" | "up";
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
            My account
          </button>
          {installable && (
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(SHOW_INSTALL));
              }}
            >
              Add to Home Screen
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onWebsite();
            }}
          >
            Public website
          </button>
          <button role="menuitem" className="danger" onClick={onLogout}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
