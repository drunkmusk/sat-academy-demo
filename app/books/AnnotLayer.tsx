"use client";
import { useRef, useState } from "react";

/** A private mark on one page. Coordinates are fractions of the page width, so they stay put at any zoom. */
export type Pt = [number, number];
export type Mark =
  | { k: "pen" | "hl"; c: string; w: number; p: Pt[] }
  | { k: "note"; c: string; x: number; y: number; w: number; h: number; t: string };
export type Tool = "hand" | "pen" | "hl" | "note" | "erase";

export const COLORS = ["#1b1b1b", "#d12f2f", "#1a5fd1", "#1f8f4e", "#f2b800"];
const PEN_W = 0.0026;
const HL_W = 0.018;

const path = (p: Pt[]) =>
  p.length === 1
    ? `M${p[0][0]} ${p[0][1]}l0.0001 0`
    : "M" + p.map((q) => `${q[0].toFixed(4)} ${q[1].toFixed(4)}`).join("L");

/**
 * The drawing layer over one page: pen, highlighter, area notes and an eraser. It never touches the book itself;
 * the parent stores the marks per person.
 */
export default function AnnotLayer({
  marks,
  ratio,
  tool,
  color,
  onChange,
}: {
  marks: Mark[];
  ratio: number;
  tool: Tool;
  color: string;
  onChange: (next: Mark[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<Mark | null>(null);
  const liveRef = useRef<Mark | null>(null);
  const erased = useRef<Mark[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const drawing = tool !== "hand";

  const at = (e: React.PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width];
  };
  const hits = (m: Mark, [x, y]: Pt) => {
    const rad = 0.02;
    if (m.k === "note")
      return x >= m.x - rad / 2 && x <= m.x + m.w + rad / 2 && y >= m.y - rad / 2 && y <= m.y + m.h + rad / 2;
    return m.p.some((q) => Math.hypot(q[0] - x, q[1] - y) < rad);
  };

  // A second finger means pinch-to-zoom: drop the stroke that the first finger had just started.
  const fingers = useRef(new Set<number>());
  const down = (e: React.PointerEvent) => {
    if (!drawing || e.button > 0) return;
    if (e.pointerType === "touch") {
      fingers.current.add(e.pointerId);
      if (fingers.current.size > 1) {
        liveRef.current = null;
        erased.current = null;
        setLive(null);
        return;
      }
    }
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = at(e);
    if (tool === "erase") {
      erased.current = marks.filter((m) => !hits(m, p));
      if (erased.current.length !== marks.length) onChange(erased.current);
      return;
    }
    const m: Mark =
      tool === "note"
        ? { k: "note", c: color, x: p[0], y: p[1], w: 0, h: 0, t: "" }
        : { k: tool as "pen" | "hl", c: color, w: tool === "hl" ? HL_W : PEN_W, p: [p] };
    liveRef.current = m;
    setLive(m);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing || fingers.current.size > 1) return;
    const p = at(e);
    if (tool === "erase") {
      if (e.buttons === 0 || !erased.current) return;
      const keep = erased.current.filter((m) => !hits(m, p));
      if (keep.length !== erased.current.length) {
        erased.current = keep;
        onChange(keep);
      }
      return;
    }
    const m = liveRef.current;
    if (!m) return;
    const next: Mark = m.k === "note" ? { ...m, w: p[0] - m.x, h: p[1] - m.y } : { ...m, p: [...m.p, p] };
    liveRef.current = next;
    setLive(next);
  };
  const up = (e?: React.PointerEvent) => {
    if (e) {
      const multi = fingers.current.size > 1;
      fingers.current.delete(e.pointerId);
      if (multi) return;
    }
    erased.current = null;
    const m = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (!m) return;
    if (m.k === "note") {
      const x = Math.min(m.x, m.x + m.w),
        y = Math.min(m.y, m.y + m.h);
      const note: Mark = { ...m, x, y, w: Math.abs(m.w), h: Math.abs(m.h) };
      if (note.w < 0.015 || note.h < 0.01) return; // a tap or a tiny drag is not a note
      onChange([...marks, note]);
      setDraft("");
      setEditing(marks.length);
      return;
    }
    onChange([...marks, m]);
  };

  const noteAt = editing != null ? marks[editing] : null;
  const edited = noteAt && noteAt.k === "note" ? noteAt : null;
  const saveNote = (text: string) => {
    if (editing == null) return;
    const m = marks[editing];
    if (m?.k === "note") onChange(marks.map((x, i) => (i === editing ? { ...m, t: text } : x)));
    setEditing(null);
  };
  const dropNote = () => {
    if (editing == null) return;
    onChange(marks.filter((_, i) => i !== editing));
    setEditing(null);
  };

  const all = live ? [...marks, live] : marks;
  return (
    <div className="bk-annot" style={{ pointerEvents: drawing ? "auto" : "none" }}>
      <svg
        ref={svg}
        viewBox={`0 0 1 ${ratio}`}
        preserveAspectRatio="none"
        className={`bk-annot-svg tool-${tool}`}
        style={{ touchAction: drawing ? "none" : "auto", aspectRatio: `1 / ${ratio}` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {all.map((m, i) =>
          m.k === "note" ? (
            <rect
              key={i}
              x={m.x}
              y={m.y}
              width={m.w}
              height={m.h}
              fill={m.c}
              fillOpacity={0.18}
              stroke={m.c}
              strokeWidth={0.002}
              strokeDasharray="0.008 0.006"
            />
          ) : (
            <path
              key={i}
              d={path(m.p)}
              fill="none"
              stroke={m.c}
              strokeWidth={m.w}
              strokeOpacity={m.k === "hl" ? 0.38 : 1}
              strokeLinecap="round"
              strokeLinejoin="round"
              style={m.k === "hl" ? { mixBlendMode: "multiply" } : undefined}
            />
          ),
        )}
      </svg>
      {marks.map((m, i) =>
        m.k === "note" ? (
          <button
            key={i}
            className="bk-note-chip"
            style={{ left: `${m.x * 100}%`, top: `${(m.y / ratio) * 100}%`, borderColor: m.c, pointerEvents: "auto" }}
            onClick={() => {
              setDraft(m.t);
              setEditing(i);
            }}
            aria-label={m.t ? `Note: ${m.t}` : "Empty note"}
          >
            {m.t ? m.t.slice(0, 40) + (m.t.length > 40 ? "…" : "") : "✎ Add text"}
          </button>
        ) : null,
      )}
      {edited && (
        <div
          className="bk-note-edit"
          style={{
            left: `${Math.min(edited.x, 0.55) * 100}%`,
            top: `${(Math.min(edited.y + edited.h, ratio - 0.2) / ratio) * 100}%`,
            pointerEvents: "auto",
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <textarea
            autoFocus
            value={draft}
            maxLength={1000}
            placeholder="Write your note"
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Note text"
          />
          <div>
            <button className="bk-note-del" onClick={dropNote}>
              Delete
            </button>
            <button onClick={() => setEditing(null)}>Cancel</button>
            <button className="bk-note-save" onClick={() => saveNote(draft.trim())}>
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tool picker shown above the page while annotating. */
export function AnnotBar({
  tool,
  setTool,
  color,
  setColor,
  onUndo,
  onClear,
  canUndo,
  canClear,
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
  color: string;
  setColor: (c: string) => void;
  onUndo: () => void;
  onClear: () => void;
  canUndo: boolean;
  canClear: boolean;
}) {
  const tools: [Tool, string, string][] = [
    ["hand", "☝ Move", "Scroll and zoom without drawing"],
    ["pen", "✎ Pen", "Draw with a pen, finger or Apple Pencil"],
    ["hl", "▬ Highlight", "Highlight text"],
    ["note", "▭ Note", "Drag over an area, then type your note"],
    ["erase", "⌫ Erase", "Rub out marks"],
  ];
  return (
    <div className="bk-annot-bar" role="toolbar" aria-label="Annotation tools">
      {tools.map(([t, label, hint]) => (
        <button
          key={t}
          className={tool === t ? "on" : ""}
          title={hint}
          aria-pressed={tool === t}
          onClick={() => setTool(t)}
        >
          {label}
        </button>
      ))}
      <span className="bk-annot-colors">
        {COLORS.map((c) => (
          <button
            key={c}
            className={color === c ? "on" : ""}
            style={{ background: c }}
            aria-label={`Colour ${c}`}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
          />
        ))}
      </span>
      <button onClick={onUndo} disabled={!canUndo}>
        ↶ Undo
      </button>
      <button onClick={onClear} disabled={!canClear}>
        Clear page
      </button>
      <small>Private: only you can see your marks.</small>
    </div>
  );
}
