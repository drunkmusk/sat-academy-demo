"use client";
import { tr } from "./ui-text";
/* Small interaction touches shared by the homepage and the signed-in app. Styles live in app/motion.css.
   None of these are used inside the practice-test screen. */
import { useEffect, useRef, useState, type ReactNode } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A highlight that glides between the items of its parent, leading edge first. Put it as the parent's first child.
 *  By default it follows the chosen item; with `hover` it follows the item under the pointer (or last tapped). */
export function Glide({
  active = '[aria-pressed="true"], [aria-selected="true"], [aria-current="true"], .on',
  hover,
}: {
  active?: string;
  /** Selector of the items to follow with the pointer */
  hover?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    box.classList.add("has-glide");
    let target: HTMLElement | null = null;
    let lastLeft = 0;
    const place = (next: HTMLElement | null) => {
      if (!next) {
        el.style.opacity = "0";
        target = null;
        return;
      }
      const shown = el.style.opacity === "1";
      const left = next.offsetLeft;
      // the edge facing the new item moves first; a highlight that was hidden just appears in place
      el.dataset.dir = shown ? (left >= lastLeft ? "fwd" : "back") : "set";
      el.style.left = `${left}px`;
      el.style.right = `${box.clientWidth - left - next.offsetWidth}px`;
      el.style.top = `${next.offsetTop}px`;
      el.style.height = `${next.offsetHeight}px`;
      el.style.opacity = "1";
      lastLeft = left;
      target = next;
    };
    const chosen = () => box.querySelector<HTMLElement>(active);
    const follow = () => place(hover ? target : chosen());
    const over = (e: Event) => {
      const item = (e.target as Element).closest<HTMLElement>(hover!);
      if (!item || item === target) return;
      target?.removeAttribute("data-glide");
      item.setAttribute("data-glide", "");
      place(item);
    };
    const out = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return; // a tapped pill stays lit on touch screens
      target?.removeAttribute("data-glide");
      place(null);
    };
    if (hover) {
      box.addEventListener("pointerover", over);
      box.addEventListener("pointerdown", over);
      box.addEventListener("pointerleave", out);
    } else follow();
    const seen = new MutationObserver(follow);
    seen.observe(box, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-pressed", "aria-selected", "aria-current"],
      characterData: true,
      childList: true,
    });
    const sized = new ResizeObserver(follow);
    sized.observe(box);
    return () => {
      seen.disconnect();
      sized.disconnect();
      box.removeEventListener("pointerover", over);
      box.removeEventListener("pointerdown", over);
      box.removeEventListener("pointerleave", out);
      box.classList.remove("has-glide");
    };
  }, [active, hover]);
  return <span ref={ref} className="mo-glide" aria-hidden="true" />;
}

/** On computers, the matching buttons lean a few pixels toward a nearby cursor. */
export function Lean({ selector }: { selector: string }) {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches || reduced()) return;
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        document.querySelectorAll<HTMLElement>(selector).forEach((b) => {
          const r = b.getBoundingClientRect();
          const dx = e.clientX - (r.left + r.width / 2),
            dy = e.clientY - (r.top + r.height / 2);
          const near = Math.abs(dx) < r.width / 2 + 60 && Math.abs(dy) < r.height / 2 + 60;
          const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
          b.style.translate = near ? `${clamp(dx * 0.08, 6)}px ${clamp(dy * 0.12, 4)}px` : "";
        });
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
    };
  }, [selector]);
  return null;
}

/** An upload button that fills as a progress bar and ends on "Done". */
export function UploadButton({
  progress,
  done,
  disabled,
  onClick,
  children,
}: {
  /** null while idle, 0..100 while sending */
  progress: number | null;
  done: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const busy = progress !== null && !done;
  return (
    <button
      type="button"
      className={`primary full mo-up${busy ? " busy" : ""}${done ? " done" : ""}`}
      disabled={disabled || busy || done}
      onClick={onClick}
      role={busy ? "progressbar" : undefined}
      aria-valuenow={busy ? progress : undefined}
      aria-valuemin={busy ? 0 : undefined}
      aria-valuemax={busy ? 100 : undefined}
    >
      <i aria-hidden="true" style={{ transform: `scaleX(${done ? 1 : (progress ?? 0) / 100})` }} />
      <span aria-live="polite">
        {done ? "✓ Done" : busy ? (progress! < 100 ? `Uploading… ${progress}%` : "Saving…") : children}
      </span>
    </button>
  );
}

/** POSTs a form and reports how much has been sent. fetch() cannot do that, so this is XMLHttpRequest. */
export function uploadWithProgress(url: string, form: FormData, onProgress: (percent: number) => void) {
  return new Promise<{ status: number; ok: boolean; body: any }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true; // the session is a cookie
    // fetch() gets this header from the app's global wrapper; the API rejects writes without it.
    xhr.setRequestHeader("X-Requested-With", "SATAcademy");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, body });
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check the connection and try again."));
    xhr.send(form);
  });
}

const HOLD_MS = 1100;

/** A destructive button that has to be held: it fills while held and drains if let go. */
export function HoldButton({ onConfirm, children }: { onConfirm: () => void; children: ReactNode }) {
  const [held, setHeld] = useState(false),
    [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const used = useRef(false);
  const start = () => {
    if (timer.current) return;
    used.current = true;
    setHeld(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHeld(false);
      onConfirm();
    }, HOLD_MS);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHeld(false);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <button
      type="button"
      className={`confirm-delete-chat mo-hold${held ? " held" : ""}`}
      onPointerDown={(e) => e.button === 0 && start()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        if (!e.repeat) start();
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && stop()}
      onBlur={stop}
      onClick={() => {
        // a screen reader "activate" sends a click with no press to hold: ask for a second one instead
        if (used.current) return void (used.current = false);
        if (armed) onConfirm();
        else setArmed(true);
      }}
    >
      <i aria-hidden="true" />
      <span aria-live="polite">{armed ? "Activate again to delete" : children}</span>
    </button>
  );
}

/** The picked people, stacked, with a running count. */
export function PickStack({ names, noun = "student" }: { names: string[]; noun?: string }) {
  const n = names.length;
  return (
    <span className="mo-stack" aria-live="polite">
      <span className="mo-stack-faces" aria-hidden="true">
        {names.slice(-4).map((name) => (
          <i key={name}>
            {name
              .split(/\s+/)
              .map((w) => w[0])
              .slice(0, 2)
              .join("")}
          </i>
        ))}
      </span>
      <b key={n}>{n}</b> {noun}
      {n === 1 ? "" : "s"} selected
    </span>
  );
}

/** One short burst of confetti from the middle of its parent. */
export function Burst() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 1100);
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <span className="mo-burst" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => {
        const angle = (i / 28) * Math.PI * 2,
          far = 70 + ((i * 37) % 80);
        return (
          <i
            key={i}
            style={
              {
                "--x": `${Math.round(Math.cos(angle) * far * 1.6)}px`,
                "--y": `${Math.round(Math.sin(angle) * far)}px`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </span>
  );
}

/** Spread on a row: a swipe to the left marks it `data-swiped` (its actions slide in), a swipe back clears it.
 *  Everything in the actions is also reachable by opening the row. */
export function useSwipeReveal() {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      if (!start.current) return;
      const dx = e.changedTouches[0].clientX - start.current.x,
        dy = e.changedTouches[0].clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const row = e.currentTarget;
      row.parentElement?.querySelectorAll("[data-swiped]").forEach((other) => other.removeAttribute("data-swiped"));
      if (dx < 0) row.setAttribute("data-swiped", "");
    },
  };
}

/** The problem with one field, shown right under it once the person has left it. */
export function FieldNote({ msg, id }: { msg: string; id?: string }) {
  return msg ? (
    <span className="mo-note" id={id} role="alert">
      {msg}
    </span>
  ) : null;
}
export const emailProblem = (v: string) =>
  !v.trim()
    ? tr("Enter your email address.")
    : /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v.trim())
      ? ""
      : tr("Use a full address, like name@example.com.");

/** Remembers which fields have been left, so nothing is flagged while it is still being typed the first time. */
export function useTouched() {
  const [left, setLeft] = useState<Record<string, boolean>>({});
  return {
    touched: (k: string) => !!left[k],
    leave: (k: string) => () => setLeft((s) => ({ ...s, [k]: true })),
  };
}
