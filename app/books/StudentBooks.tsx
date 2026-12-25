"use client";
import { useMemo, useState } from "react";
import { copyFor, fmt, type Lang } from "../shell/student-copy";
import { LrBar, LrChips, LrHead, LrSearch, LrSkeleton, LrState, shortDate, type Chip } from "../shared/learning";
import { Cover, type Book, type Folder } from "./BooksApp";

type Filter = "all" | "reading" | "new" | "done";
const never = async () => new ArrayBuffer(0);

const stateOf = (b: Book): Filter => {
  if (!b.lastPage) return "new";
  if (b.pageCount && b.lastPage >= b.pageCount) return "done";
  return "reading";
};
const pctOf = (b: Book) =>
  b.pageCount && b.lastPage ? Math.min(100, Math.round((b.lastPage / b.pageCount) * 100)) : 0;

/**
 * The student's book library. Books are listed only when the teacher shared them (or their folder), so there is no
 * locked state here: this screen never decides who may read what. It only organises what the server returned.
 */
export default function StudentBooks({
  lang,
  token,
  books,
  folders,
  loaded,
  error,
  openFolder,
  setOpenFolder,
  onOpen,
  onRetry,
}: {
  lang: Lang;
  token: string;
  books: Book[];
  folders: Folder[];
  loaded: boolean;
  error: string;
  openFolder: number | null;
  setOpenFolder: (id: number | null) => void;
  onOpen: (b: Book) => void;
  onRetry: () => void;
}) {
  const c = copyFor(lang).lr;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const q = query.trim().toLowerCase();
  const searching = !!q || filter !== "all";
  const current = folders.find((f) => f.id === openFolder) ?? null;
  const folderName = (b: Book) => folders.find((f) => f.id === b.folderId)?.name;
  const inRoot = (b: Book) => !b.folderId || !folders.some((f) => f.id === b.folderId);

  // A search or a filter looks through every book; browsing follows the folders.
  const scope = useMemo(
    () => (searching ? books : books.filter((b) => (openFolder == null ? inRoot(b) : b.folderId === openFolder))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [books, folders, openFolder, searching],
  );
  const matching = scope.filter((b) => !q || b.title.toLowerCase().includes(q));
  const shown = matching.filter((b) => filter === "all" || stateOf(b) === filter);
  const chips: Chip<Filter>[] = [
    { key: "all", label: c.fAll, count: matching.length },
    { key: "reading", label: c.fReading, count: matching.filter((b) => stateOf(b) === "reading").length },
    { key: "new", label: c.fNew, count: matching.filter((b) => stateOf(b) === "new").length },
    { key: "done", label: c.fDone, count: matching.filter((b) => stateOf(b) === "done").length },
  ];

  // The book read most recently and not finished: the one most students want to open first.
  const resume = useMemo(
    () =>
      [...books]
        .filter((b) => stateOf(b) === "reading" && b.lastReadAt)
        .sort((a, b) => +new Date(b.lastReadAt!) - +new Date(a.lastReadAt!))[0],
    [books],
  );

  const plural = (n: number) => (n === 1 ? c.bkCountOne : fmt(c.bkCountN, { n }));

  return (
    <div className="page books-page lr-page lr-books" lang={lang.toLowerCase()}>
      <LrHead title={c.bkTitle} intro={c.bkIntro} note={books.length ? c.bkNote : undefined} />

      {!loaded && <LrSkeleton variant="card" label={c.bkLoading} />}
      {loaded && error && (
        <LrState
          tone="error"
          title={c.bkLoadFail}
          action={
            <button type="button" className="lr-btn" onClick={onRetry}>
              {c.retry}
            </button>
          }
        />
      )}

      {loaded && !error && books.length === 0 && <LrState title={c.bkEmpty} body={c.bkEmptyHelp} />}

      {loaded && !error && books.length > 0 && (
        <>
          {resume && !searching && openFolder == null && (
            <section className="lr-resume" aria-label={c.bkContinue}>
              <div className="lr-resume-cover">
                <Cover
                  book={resume}
                  token={token}
                  canManage={false}
                  load={never}
                  onOpen={() => onOpen(resume)}
                  openText={c.bkOpen}
                  ariaLabel={fmt(c.bkOpenAria, { title: resume.title })}
                />
              </div>
              <div className="lr-resume-body">
                <span className="lr-eyebrow">{c.bkContinue}</span>
                <h2>{resume.title}</h2>
                <p className="lr-sub">
                  {resume.pageCount
                    ? fmt(c.bkPageOf, { p: resume.lastPage ?? 1, t: resume.pageCount })
                    : fmt(c.bkPage, { p: resume.lastPage ?? 1 })}
                  {pctOf(resume) ? ` · ${pctOf(resume)}%` : ""}
                </p>
                {pctOf(resume) > 0 && (
                  <LrBar
                    value={pctOf(resume)}
                    label={c.rProgress.replace("{p}", String(resume.lastPage)).replace("{t}", String(resume.pageCount))}
                  />
                )}
                <button type="button" className="lr-btn is-primary" onClick={() => onOpen(resume)}>
                  {c.bkContinueBtn}
                </button>
              </div>
            </section>
          )}

          <div className="lr-toolbar">
            <LrSearch value={query} onChange={setQuery} placeholder={c.bkSearchPh} label={c.bkSearch} />
            <LrChips chips={chips} value={filter} onChange={setFilter} label={c.bkSearch} />
          </div>

          {openFolder == null && !searching && folders.length > 0 && (
            <section className="lr-folders" aria-label={c.bkFolders}>
              <h2 className="lr-sec">{c.bkFolders}</h2>
              <div className="lr-folder-grid">
                {folders.map((f) => (
                  <button type="button" className="lr-folder" key={f.id} onClick={() => setOpenFolder(f.id)}>
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                      <path
                        d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2 2.2h7.4A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <b>{f.name}</b>
                    <small>{f.books === 1 ? c.bkFolderOne : fmt(c.bkFolderN, { n: f.books })}</small>
                  </button>
                ))}
              </div>
            </section>
          )}

          {current && !searching && (
            <nav className="lr-crumbs" aria-label={c.bkFolders}>
              <button type="button" onClick={() => setOpenFolder(null)}>
                {c.bkBackAll}
              </button>
              <b>{current.name}</b>
              <span>{plural(scope.length)}</span>
            </nav>
          )}

          <h2 className="lr-sec" aria-live="polite">
            {searching ? fmt(c.bkCountOf, { n: shown.length, t: books.length }) : current ? "" : plural(scope.length)}
          </h2>

          {shown.length === 0 ? (
            <LrState
              title={searching ? c.bkNoMatch : c.bkEmptyFolder}
              action={
                searching ? (
                  <button
                    type="button"
                    className="lr-btn"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                  >
                    {c.bkClear}
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="lr-grid">
              {shown.map((b) => {
                const st = stateOf(b);
                const pct = pctOf(b);
                return (
                  <li className={`lr-card is-${st}`} key={b.id}>
                    <Cover
                      book={b}
                      token={token}
                      canManage={false}
                      load={never}
                      onOpen={() => onOpen(b)}
                      openText={c.bkOpen}
                      ariaLabel={fmt(c.bkOpenAria, { title: b.title })}
                    />
                    <div className="lr-card-body">
                      {searching && folderName(b) && <span className="lr-tag">{folderName(b)}</span>}
                      <h3>{b.title}</h3>
                      <p className="lr-meta">
                        {b.pageCount ? <span>{fmt(c.bkPages, { n: b.pageCount })}</span> : null}
                        <span>{fmt(c.bkAdded, { d: shortDate(b.uploadedAt, lang) })}</span>
                      </p>
                      {st === "new" ? (
                        <p className="lr-state-line">{c.bkNotStarted}</p>
                      ) : (
                        <div className="lr-prog">
                          <LrBar
                            value={st === "done" ? 100 : Math.max(pct, 3)}
                            tone={st === "done" ? "done" : undefined}
                            label={c.rProgress
                              .replace("{p}", String(b.lastPage))
                              .replace("{t}", String(b.pageCount ?? "?"))}
                          />
                          <small>
                            {st === "done"
                              ? c.bkFinished
                              : b.pageCount
                                ? `${fmt(c.bkPageOf, { p: b.lastPage ?? 1, t: b.pageCount })} · ${pct}%`
                                : fmt(c.bkPage, { p: b.lastPage ?? 1 })}
                          </small>
                        </div>
                      )}
                      <button
                        type="button"
                        className={`lr-btn${st === "reading" ? " is-primary" : ""}`}
                        onClick={() => onOpen(b)}
                      >
                        {st === "new" ? c.bkStart : st === "done" ? c.bkReread : c.bkContinueBtn}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
