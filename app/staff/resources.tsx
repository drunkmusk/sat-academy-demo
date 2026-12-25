"use client";
import type { ReactNode } from "react";
import "./resources.css";
import { Chips } from "./assess";
import { Icon } from "./icons";

/** Shared pieces of the staff Books and Recordings screens. */

export type LibraryView = "library" | "activity";
export type ShareFilter = "all" | "shared" | "unshared";

export function ResourceHead({ title, lead, children }: { title: string; lead: string; children?: ReactNode }) {
  return (
    <header className="rs-head">
      <div>
        {/* focusable so focus has somewhere to land after the item that was focused is deleted */}
        <h1 className="rs-title" tabIndex={-1}>
          {title}
        </h1>
        <p>{lead}</p>
      </div>
      {children && <div className="rs-head-actions">{children}</div>}
    </header>
  );
}

export const focusTitle = () =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(".rs-title")?.focus({ preventScroll: true }));

export function ViewSwitch({ value, onChange }: { value: LibraryView; onChange: (v: LibraryView) => void }) {
  return (
    <Chips
      label="View"
      value={value}
      onChange={onChange}
      options={[
        { key: "library", label: "Library" },
        { key: "activity", label: "Student activity" },
      ]}
    />
  );
}

export const students = (n: number) => `${n} student${n === 1 ? "" : "s"}`;

/** Who can open this, as words; pressing it opens the sharing dialog. */
export function AccessButton({
  count,
  viaFolder = 0,
  onClick,
}: {
  count: number;
  /** Students who can open it because its folder is shared with them. */
  viaFolder?: number;
  onClick: () => void;
}) {
  const open = count > 0 || viaFolder > 0;
  return (
    <button type="button" className={`rs-access ${open ? "on" : ""}`} onClick={onClick}>
      <Icon name={open ? "people" : "key"} size={18} />
      <span>
        <b>{count ? `Shared with ${students(count)}` : viaFolder ? "Shared through its folder" : "Not shared yet"}</b>
        <small>
          {count && viaFolder
            ? `Folder also shared with ${students(viaFolder)}`
            : viaFolder && !count
              ? `${students(viaFolder)} can open it`
              : open
                ? "Change who can open it"
                : "Choose who can open it"}
        </small>
      </span>
    </button>
  );
}

export function ToolButton({
  icon,
  label,
  item,
  danger,
  onClick,
}: {
  icon: "edit" | "move" | "trash";
  label: string;
  /** The title of the thing acted on, so the button makes sense on its own to a screen reader. */
  item: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`rs-tool ${danger ? "danger" : ""}`}
      aria-label={`${label} ${item}`}
      onClick={onClick}
    >
      <Icon name={icon} size={17} />
      {label}
    </button>
  );
}
