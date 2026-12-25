"use client";
import type { ReactNode } from "react";
import "./ui.css";

/*
 * Small, dependency-free building blocks for the signed-in student app: loading skeletons, empty and error states,
 * buttons, progress bars and status labels. Colours come from the --sd-* bridge tokens, which are defined only on
 * .stu-shell, so none of these can leak into the homepage, staff screens, login or the exam player.
 */

/** A shimmering placeholder block. Decorative: it is hidden from assistive technology. */
export function Skeleton({
  w,
  h = "1rem",
  r,
  className = "",
}: {
  w?: string;
  h?: string;
  r?: string;
  className?: string;
}) {
  return <span aria-hidden className={`ui-skel ${className}`} style={{ width: w, height: h, borderRadius: r }} />;
}

/** Wraps a loading area: announces it once and keeps screen-reader users informed. */
export function LoadingRegion({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  action,
  compact = false,
}: {
  title: string;
  text?: string;
  action?: { label: string; run: () => void };
  /** One quiet line instead of a full panel, for secondary widgets that have nothing to show yet. */
  compact?: boolean;
}) {
  return (
    <div className={`ui-empty${compact ? " compact" : ""}`}>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action && (
        <button type="button" className="ui-btn ui-secondary ui-sm" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  text,
  onRetry,
  retryLabel,
  compact = false,
}: {
  text: string;
  onRetry?: () => void;
  retryLabel: string;
  compact?: boolean;
}) {
  return (
    <div className={`ui-error${compact ? " compact" : ""}`} role="alert">
      <p>{text}</p>
      {onRetry && (
        <button type="button" className="ui-btn ui-secondary ui-sm" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

type Tone = "neutral" | "correct" | "incorrect" | "warning" | "info" | "gold";
const MARK: Record<Tone, string> = { neutral: "", correct: "✓", incorrect: "✕", warning: "!", info: "i", gold: "" };

/** A short status. Always carries text (and a mark for result colours), so it never relies on colour alone. */
export function StatusLabel({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`ui-status ui-t-${tone}`}>
      {MARK[tone] && (
        <i aria-hidden className="mark">
          {MARK[tone]}
        </i>
      )}
      {children}
    </span>
  );
}

export function ProgressBar({
  value,
  label,
  tone = "gold",
  className = "",
}: {
  /** 0 to 100 */
  value: number;
  label: string;
  tone?: "gold" | "correct" | "charcoal";
  className?: string;
}) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className={`ui-progress ui-p-${tone} ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
    >
      <i style={{ width: `${v}%` }} />
    </div>
  );
}

export function Button({
  kind = "primary",
  size = "md",
  children,
  ...rest
}: {
  kind?: "primary" | "secondary" | "ghost" | "onDark";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className">) {
  return (
    <button type="button" className={`ui-btn ui-${kind} ui-${size}`} {...rest}>
      {children}
    </button>
  );
}
