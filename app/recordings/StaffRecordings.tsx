"use client";
import { useState } from "react";
import { API } from "../config";
import { size } from "../books/BooksApp";
import { Chips, Empty, Fail, SearchBox, Skeleton } from "../staff/assess";
import { Icon } from "../staff/icons";
import {
  AccessButton,
  ResourceHead,
  ToolButton,
  ViewSwitch,
  type LibraryView,
  type ShareFilter,
} from "../staff/resources";
import UsageStats from "../qbank/UsageStats";
import type { Rec } from "./RecordingsApp";
import { clock } from "./StudentRecordings";

type Props = {
  token: string;
  isAdmin: boolean;
  items: Rec[];
  counts: Record<string, number>;
  loaded: boolean;
  error: string;
  onRetry: () => void;
  onWatch: (r: Rec) => void;
  onUpload: () => void;
  onShare: (r: Rec) => void;
  onRename: (r: Rec) => void;
  onDelete: (r: Rec) => void;
};

/** The staff list of class recordings, with who can watch each one. */
export default function StaffRecordings(p: Props) {
  const [view, setView] = useState<LibraryView>("library"),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState<ShareFilter>("all");
  const q = query.trim().toLowerCase();
  const found = p.items.filter((r) => !q || `${r.title} ${r.description} ${r.fileName}`.toLowerCase().includes(q));
  const isShared = (r: Rec) => !!p.counts[r.id];
  const shown = found.filter((r) => filter === "all" || isShared(r) === (filter === "shared"));

  return (
    <div className="page as rs">
      <ResourceHead title="Recordings" lead="Upload class videos and choose which students can watch each one.">
        <button type="button" className="as-btn gold" onClick={p.onUpload}>
          <Icon name="upload" size={18} />
          Upload recording
        </button>
      </ResourceHead>
      <ViewSwitch value={view} onChange={setView} />

      {view === "activity" ? (
        <UsageStats token={p.token} only="recording" />
      ) : !p.loaded ? (
        <Skeleton label="Loading recordings" />
      ) : p.error && !p.items.length ? (
        <Fail message={p.error} onRetry={p.onRetry} />
      ) : !p.items.length ? (
        <Empty
          title="No recordings yet"
          action={
            <button type="button" className="as-btn gold" onClick={p.onUpload}>
              Upload your first recording
            </button>
          }
        >
          Upload a class video, then share it with the students who should watch it.
        </Empty>
      ) : (
        <>
          {p.error && <Fail message={p.error} onRetry={p.onRetry} />}
          <div className="as-bar">
            <SearchBox label="Search recordings" value={query} onChange={setQuery} />
            <Chips
              label="Filter by sharing"
              value={filter}
              onChange={setFilter}
              options={[
                { key: "all", label: "All" },
                { key: "shared", label: "Shared", count: found.filter(isShared).length },
                { key: "unshared", label: "Not shared", count: found.filter((r) => !isShared(r)).length },
              ]}
            />
          </div>
          {shown.length ? (
            <ul className="rs-grid" aria-label="Recordings">
              {shown.map((r) => {
                const locked = !!r.access && r.access !== "APPROVED";
                const action = locked
                  ? r.access === "PENDING"
                    ? "Request sent"
                    : "Ask for access"
                  : r.position
                    ? "Continue watching"
                    : "Watch";
                return (
                  <li key={r.id}>
                    <article className="as-card rs-card">
                      <div className="rs-top video">
                        <button
                          type="button"
                          className="rs-thumb"
                          aria-label={locked ? `Ask for access to ${r.title}` : `Watch ${r.title}`}
                          onClick={() => p.onWatch(r)}
                        >
                          {r.hasPoster && (
                            // eslint-disable-next-line @next/next/no-img-element -- authenticated, same-origin cover frame
                            <img src={`${API}/recordings/${r.id}/poster`} alt="" />
                          )}
                          <span aria-hidden="true">
                            <Icon name={locked ? "key" : "play"} size={20} />
                          </span>
                        </button>
                        <div className="rs-body">
                          <h2>{r.title}</h2>
                          {r.description && <p className="rs-desc">{r.description}</p>}
                          <p className="rs-meta">
                            <span>{size(r.sizeBytes)}</span>
                            <span>Added {new Date(r.uploadedAt).toLocaleDateString()}</span>
                          </p>
                          <div className="rs-view">
                            <button type="button" className="as-btn" onClick={() => p.onWatch(r)}>
                              <Icon name="recordings" size={18} />
                              {action}
                            </button>
                            {r.position ? <small>You stopped at {clock(r.position)}</small> : null}
                          </div>
                        </div>
                      </div>
                      <div className="rs-manage" role="group" aria-label={`Manage ${r.title}`}>
                        <AccessButton count={p.counts[r.id] ?? 0} onClick={() => p.onShare(r)} />
                        <div>
                          {p.isAdmin && (
                            <ToolButton icon="edit" label="Rename" item={r.title} onClick={() => p.onRename(r)} />
                          )}
                          {p.isAdmin && (
                            <ToolButton
                              icon="trash"
                              label="Delete"
                              item={r.title}
                              danger
                              onClick={() => p.onDelete(r)}
                            />
                          )}
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty
              title="No recordings match"
              action={
                <button
                  type="button"
                  className="as-btn"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  Clear search and filter
                </button>
              }
            />
          )}
        </>
      )}
    </div>
  );
}
