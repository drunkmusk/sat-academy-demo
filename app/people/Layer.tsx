"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

const FOCUSABLE =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Open layers, oldest first. Only the last one answers the keyboard. */
const stack: HTMLElement[] = [];
const dialogOf = (host: HTMLElement) => host.querySelector<HTMLElement>("[role=dialog]") ?? host;

/**
 * Keyboard behaviour for the profile panel and the dialogs drawn over it: focus moves in, Tab stays inside the topmost
 * one, and focus goes back to the control that opened it. Escape is passed on only for layers that do not already
 * handle it themselves (the shared Modal does).
 */
export default function Layer({ children, onEscape }: { children: ReactNode; onEscape?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // read while rendering: by the time effects run, a field inside the new dialog may already have focus
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    stack.push(host);
    const box = dialogOf(host);
    if (!box.contains(document.activeElement)) {
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== host) return;
      if (e.key === "Escape") return escape.current?.();
      if (e.key !== "Tab") return;
      const dialog = dialogOf(host);
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length);
      const first = items[0],
        last = items[items.length - 1],
        at = document.activeElement;
      const outside = !dialog.contains(at) || at === dialog;
      if (e.shiftKey && (at === first || outside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (at === last || !dialog.contains(at))) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      stack.splice(stack.indexOf(host), 1);
      queueMicrotask(() => {
        if (host.isConnected) return;
        if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
        else {
          const below = stack[stack.length - 1];
          if (below) dialogOf(below).focus({ preventScroll: true });
        }
      });
    };
  }, [opener]);
  return (
    <div ref={ref} className="pp-layer">
      {children}
    </div>
  );
}
