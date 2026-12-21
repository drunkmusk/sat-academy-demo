import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

const FOCUSABLE =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour for a modal: focus moves in when it opens, Tab stays inside, Escape closes it and focus goes
 * back to where it was. Put the returned ref on the dialog element and give that element tabIndex={-1}.
 */
export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    const before = document.activeElement as HTMLElement | null;
    box.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // an enlarged image lies on top of the dialog: Escape must not close what is underneath it
      if (e.key === "Escape") return document.querySelector(".img-lightbox") ? undefined : close.current();
      if (e.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0],
        last = items[items.length - 1],
        at = document.activeElement;
      const outside = !box.contains(at) || at === box;
      if (e.shiftKey && (at === first || outside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (at === last || !box.contains(at))) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

/** Arrow keys inside a radio group or tab list: moves focus to the next item and returns it. */
export function arrowNav(e: ReactKeyboardEvent<HTMLElement>, selector: string) {
  const step =
    e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step) return null;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(selector)];
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return null;
  e.preventDefault();
  const next = items[(at + step + items.length) % items.length];
  next.focus();
  return next;
}
