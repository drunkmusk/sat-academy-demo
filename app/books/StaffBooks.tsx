"use client";
import { useState } from "react";
import { Empty, Fail, SearchBox, Chips, Skeleton } from "../staff/assess";
import { Icon } from "../staff/icons";
import {
  AccessButton,
  ResourceHead,
  students,
  ToolButton,
  ViewSwitch,
  type LibraryView,
  type ShareFilter,
} from "../staff/resources";
import UsageStats from "../qbank/UsageStats";
import { Cover, size, type Book, type Folder } from "./BooksApp";

type Props = {
  token: string;
  isAdmin: boolean;
  books: Book[];
  folders: Folder[];
  counts: Record<string, number>;
  folderCounts: Record<string, number>;
  loaded: boolean;
  error: string;
  openFolder: number | null;
  setOpenFolder: (id: number | null) => void;
  fetchPdf: (b: Book) => Promise<ArrayBuffer>;
  onRetry: () => void;
  onRead: (b: Book) => void;
  onUpload: () => void;
  onNewFolder: () => void;
  onShare: (b: Book) => void;
  onShareFolder: (f: Folder) => void;
  onRename: (b: Book) => void;
  onRenameFolder: (f: Folder) => void;
  onMove: (b: Book) => void;
  onDelete: (b: Book) => void;
  onDeleteFolder: (f: Folder) => void;
};

const booksIn = (n: number) => `${n} book${n === 1 ? "" : "s"}`;

/** The staff library: folders and books with who can open each one. Reading is a separate, quieter action. */
export default function StaffBooks(p: Props) {
  const [view, setView] = useState<LibraryView>("library"),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState<ShareFilter>("all");
  const folderOf = (b: Book) => p.folders.find((f) => f.id === b.folderId) ?? null;
  const viaFolder = (b: Book) => (folderOf(b) ? (p.folderCounts[b.folderId!] ?? 0) : 0);
  const isShared = (b: Book) => !!p.counts[b.id] || viaFolder(b) > 0;
  const current = p.folders.find((f) => f.id === p.openFolder) ?? null;
  const q = query.trim().toLowerCase();
  const match = (text: string) => text.toLowerCase().includes(q);
  // Searching or filtering from the top level looks in every folder; otherwise the top level shows loose books only.
  const searching = !!q || filter !== "all";
  const inScope = p.books.filter((b) => (current ? b.folderId === current.id : searching || !folderOf(b)));
  const found = inScope.filter((b) => !q || match(`${b.title} ${b.description} ${b.fileName}`));
  const shown = found.filter((b) => filter === "all" || isShared(b) === (filter === "shared"));
  const folders = current || filter !== "all" ? [] : p.folders.filter((f) => !q || match(f.name));
  const nothingYet = !p.books.length && !p.folders.length;

  return (
    <div className="page as rs">
      <ResourceHead title="Books" lead="Upload PDF books, organise them in folders and choose who can open each one.">
        {!current && (
          <button type="button" className="as-btn" onClick={p.onNewFolder}>
            <Icon name="folder" size={18} />
            New folder
          </button>
        )}
        <button type="button" className="as-btn gold" onClick={p.onUpload}>
          <Icon name="upload" size={18} />
          Upload book
        </button>
      </ResourceHead>
      <ViewSwitch value={view} onChange={setView} />

      {view === "activity" ? (
        <UsageStats token={p.token} only="book" />
      ) : !p.loaded ? (
        <Skeleton label="Loading books" />
      ) : p.error && !p.books.length ? (
        <Fail message={p.error} onRetry={p.onRetry} />
      ) : (
        <>
          {p.error && <Fail message={p.error} onRetry={p.onRetry} />}
          {current && (
            <section className="as-card rs-folderbar" aria-label={`Folder ${current.name}`}>
              <button type="button" className="as-btn" onClick={() => p.setOpenFolder(null)}>
                <Icon name="left" size={18} />
                All books
              </button>
              <div>
                <h2>{current.name}</h2>
                <p>
                  {booksIn(current.books)} ·{" "}
                  {p.folderCounts[current.id]
                    ? `folder shared with ${students(p.folderCounts[current.id])}`
                    : "folder not shared"}
                </p>
              </div>
              <div className="rs-folder-tools" role="group" aria-label="Manage this folder">
                <button type="button" className="as-btn" onClick={() => p.onShareFolder(current)}>
                  <Icon name="people" size={18} />
                  Share folder
                </button>
                {p.isAdmin && (
                  <ToolButton icon="edit" label="Rename" item="folder" onClick={() => p.onRenameFolder(current)} />
                )}
                {p.isAdmin && (
                  <ToolButton
                    icon="trash"
                    label="Delete"
                    item="folder"
                    danger
                    onClick={() => p.onDeleteFolder(current)}
                  />
                )}
              </div>
            </section>
          )}
          {!nothingYet && (
            <div className="as-bar">
              <SearchBox label={current ? "Search this folder" : "Search books"} value={query} onChange={setQuery} />
              <Chips
                label="Filter by sharing"
                value={filter}
                onChange={setFilter}
                options={[
                  { key: "all", label: "All" },
                  { key: "shared", label: "Shared", count: found.filter(isShared).length },
                  { key: "unshared", label: "Not shared", count: found.filter((b) => !isShared(b)).length },
                ]}
              />
            </div>
          )}

          {folders.length > 0 && (
            <ul className="rs-folders" aria-label="Folders">
              {folders.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => {
                      p.setOpenFolder(f.id);
                      setQuery("");
                    }}
                  >
                    <Icon name="folder" size={22} />
                    <span>
                      <b>{f.name}</b>
                      <small>
                        {booksIn(f.books)} ·{" "}
                        {p.folderCounts[f.id] ? `shared with ${p.folderCounts[f.id]}` : "not shared"}
                      </small>
                    </span>
                    <Icon name="right" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {shown.length > 0 && (
            <ul className="rs-grid" aria-label="Books">
              {shown.map((b) => {
                const pct = b.pageCount && b.lastPage ? Math.round((b.lastPage / b.pageCount) * 100) : 0;
                return (
                  <li key={b.id}>
                    <article className="as-card rs-card">
                      <div className="rs-top">
                        <Cover
                          book={b}
                          token={p.token}
                          canManage
                          load={() => p.fetchPdf(b)}
                          onOpen={() => p.onRead(b)}
                          openText="Read"
                          ariaLabel={`Read ${b.title}`}
                        />
                        <div className="rs-body">
                          <h2>{b.title}</h2>
                          {b.description && <p className="rs-desc">{b.description}</p>}
                          <p className="rs-meta">
                            <span>{size(b.sizeBytes)}</span>
                            {b.pageCount ? <span>{b.pageCount} pages</span> : null}
                            <span>Added {new Date(b.uploadedAt).toLocaleDateString()}</span>
                            {!current && folderOf(b) && <span>In {folderOf(b)!.name}</span>}
                          </p>
                          <div className="rs-view">
                            <button type="button" className="as-btn" onClick={() => p.onRead(b)}>
                              <Icon name="books" size={18} />
                              {b.lastPage ? "Continue reading" : "Read"}
                            </button>
                            {b.lastPage ? (
                              <small>
                                You are on page {b.lastPage}
                                {b.pageCount ? ` of ${b.pageCount} (${pct}%)` : ""}
                              </small>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="rs-manage" role="group" aria-label={`Manage ${b.title}`}>
                        <AccessButton
                          count={p.counts[b.id] ?? 0}
                          viaFolder={viaFolder(b)}
                          onClick={() => p.onShare(b)}
                        />
                        <div>
                          {p.isAdmin && (
                            <ToolButton icon="edit" label="Rename" item={b.title} onClick={() => p.onRename(b)} />
                          )}
                          {p.isAdmin && p.folders.length > 0 && (
                            <ToolButton icon="move" label="Move" item={b.title} onClick={() => p.onMove(b)} />
                          )}
                          {p.isAdmin && (
                            <ToolButton
                              icon="trash"
                              label="Delete"
                              item={b.title}
                              danger
                              onClick={() => p.onDelete(b)}
                            />
                          )}
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}

          {nothingYet ? (
            <Empty
              title="Your library is empty"
              action={
                <button type="button" className="as-btn gold" onClick={p.onUpload}>
                  Upload your first book
                </button>
              }
            >
              Upload a PDF and share it with your students. They read it in the app and pick up where they left off.
            </Empty>
          ) : !shown.length && searching && !folders.length ? (
            <Empty
              title="No books match"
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
          ) : !shown.length && current && !searching ? (
            <Empty title="This folder is empty">
              {p.isAdmin ? "Upload a book here, or move one in from the library." : "Upload a book here."}
            </Empty>
          ) : null}
        </>
      )}
    </div>
  );
}
