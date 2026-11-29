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
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  initial: { x: number; y: number; w: number; h: number };
  className?: string;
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
    setSize({
      w: Math.min(Math.max(280, g.w + e.clientX - g.x), window.innerWidth - pos.x - 4),
      h: Math.min(Math.max(240, g.h + e.clientY - g.y), window.innerHeight - pos.y - 4),
    });
  };
  const growEnd = () => {
    grow.current = null;
  };
  const start = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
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
      className={`bb-float ${className}`}
      style={{ left: pos.x, top: pos.y, width: size.w, height: size.h, display: open ? "flex" : "none" }}
      role="dialog"
      aria-label={title}
    >
      <header onPointerDown={start} onPointerMove={move} onPointerUp={end}>
        <span className="bb-float-grip" aria-hidden>
          ⠿
        </span>
        <strong>{title}</strong>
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
