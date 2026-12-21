"use client";
import { useRef, useState, type ReactNode } from "react";

/** Draggable, resizable tool window (Bluebook-style Calculator / Reference). Stays mounted while hidden. */
export default function FloatingPanel({
  title,
  open,
  onClose,
  children,
  initial,
  className = "",
  actions,
  dock,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  initial: { x: number; y: number; w: number; h: number };
  className?: string;
  actions?: ReactNode;
  /** When set, the window is pinned to the left edge between these insets instead of floating. */
  dock?: { top: number; bottom: number; width: number; onResize: (width: number) => void };
}) {
  const [pos, setPos] = useState({ x: initial.x, y: initial.y });
  const [size, setSize] = useState({ w: initial.w, h: initial.h });
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const grow = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const growStart = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    grow.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const growMove = (e: React.PointerEvent) => {
    const g = grow.current;
    if (!g) return;
    if (dock) return dock.onResize(e.clientX);
    setSize({
      w: Math.min(Math.max(280, g.w + e.clientX - g.x), window.innerWidth - pos.x - 4),
      h: Math.min(Math.max(240, g.h + e.clientY - g.y), window.innerHeight - pos.y - 4),
    });
  };
  const growEnd = () => {
    grow.current = null;
  };
  const start = (e: React.PointerEvent) => {
    if (dock || (e.target as HTMLElement).closest("button")) return;
    // From where the window really is: the screen may have pushed it in from the stored position.
    const box = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    drag.current = { dx: e.clientX - box.left, dy: e.clientY - box.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setPos({
      x: Math.min(Math.max(0, e.clientX - drag.current.dx), window.innerWidth - 120),
      y: Math.min(Math.max(0, e.clientY - drag.current.dy), window.innerHeight - 60),
    });
  };
  const end = () => {
    drag.current = null;
  };
  return (
    <section
      className={`bb-float ${dock ? "docked" : ""} ${className}`}
      style={{
        ...(dock
          ? { left: 0, top: dock.top, bottom: dock.bottom, width: dock.width }
          : {
              // Kept inside the screen, also after a phone is turned sideways.
              left: `min(${pos.x}px, max(0px, 100vw - ${size.w}px))`,
              top: `min(${pos.y}px, max(0px, 100dvh - ${size.h}px - 8px))`,
              width: size.w,
              height: `min(${size.h}px, 100dvh - 16px)`,
            }),
        display: open ? "flex" : "none",
      }}
      role="dialog"
      aria-label={title}
    >
      <header onPointerDown={start} onPointerMove={move} onPointerUp={end}>
        <span className="bb-float-grip" aria-hidden>
          ⠿
        </span>
        <strong>{title}</strong>
        {actions}
        <button onClick={onClose} aria-label={`Close ${title}`}>
          ×
        </button>
      </header>
      <div className="bb-float-body">{children}</div>
      <span
        className="bb-float-resize"
        role="separator"
        aria-label={`Resize ${title}`}
        onPointerDown={growStart}
        onPointerMove={growMove}
        onPointerUp={growEnd}
        onPointerCancel={growEnd}
      />
    </section>
  );
}
