"use client";
import { tr } from "../shared/ui-text";
import { HoldButton, PickStack, UploadButton, uploadWithProgress } from "../shared/motion";
import { useCallback, useEffect, useRef, useState } from "react";
import "./books.css";
import { API } from "../config";
import PdfViewer, { type PagePictures, type ReaderLabels } from "./PdfViewer";
import StudentBooks from "./StudentBooks";
import StaffBooks from "./StaffBooks";
import Layer from "../people/Layer";
import { focusTitle } from "../staff/resources";
import { copyFor, type Lang } from "../shell/student-copy";
import { api, Avatar, Err, Modal } from "../account/lib";

import BackLayer from "../shared/BackLayer";
export type Book = {
  id: number;
  title: string;
  description: string;
  fileName: string;
  sizeBytes: number;
  pageCount?: number | null;
  uploadedBy: string;
  uploadedAt: string;
  lastPage?: number | null;
  lastReadAt?: string | null;
  folderId?: number | null;
};
export type Folder = { id: number; name: string; books: number };
type UserInfo = { id: number; name: string; roles: string[] };
export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
export const size = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Draw page 1 of a PDF as a JPEG (the book cover). */
async function renderCover(data: ArrayBuffer): Promise<Blob | null> {
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 520 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return await new Promise((res) => canvas.toBlob((b) => res(b), "image/jpeg", 0.82));
  } finally {
    task.destroy();
  }
}

/** Cover image for a book card. Staff's browser makes it the first time if it is missing. */
export function Cover({
  openText,
  ariaLabel,
  book,
  token,
  canManage,
  load,
  onOpen,
}: {
  openText?: string;
  ariaLabel?: string;
  book: Book;
  token: string;
  canManage: boolean;
  load: () => Promise<ArrayBuffer>;
  onOpen: () => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let dead = false,
      url = "";
    (async () => {
      try {
        let r = await fetch(`${API}/books/${book.id}/cover`, { headers: auth(token) });
        // Drawing a cover needs the whole book in memory, which phones and very large books cannot afford.
        const canDraw = !window.matchMedia("(pointer: coarse)").matches && book.sizeBytes < 80 * 1024 * 1024;
        if (r.status === 404 && canManage && canDraw) {
          const jpg = await renderCover(await load());
          if (jpg) {
            await fetch(`${API}/books/${book.id}/cover`, {
              method: "PUT",
              headers: { ...auth(token), "Content-Type": "image/jpeg" },
              body: jpg,
            });
            r = await fetch(`${API}/books/${book.id}/cover`, { headers: auth(token) });
          }
        }
        if (r.ok && !dead) {
          url = URL.createObjectURL(await r.blob());
          setSrc(url);
        }
      } catch (e) {
        console.warn("cover failed", e);
      }
      if (!dead) setReady(true);
    })();
    return () => {
      dead = true;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, token]);
  return (
    <button
      className={`bk-cover ${src ? "img" : ""} ${ready ? "ready" : ""}`}
      onClick={onOpen}
      aria-label={ariaLabel ?? `Open ${book.title}`}
    >
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="bk-fallback">
          <b>{book.title}</b>
        </span>
      )}
      <span className="bk-open">{openText ?? "Open"}</span>
    </button>
  );
}

export default function Books({
  token,
  user,
  autoOpen,
  onOpened,
  lang,
}: {
  token: string;
  user: UserInfo;
  autoOpen?: number;
  onOpened?: () => void;
  /** Students only: the language of the library and the reader's buttons. Staff always see English. */
  lang?: Lang;
}) {
  const canManage = !user.roles.includes("STUDENT");
  const isAdmin = user.roles.includes("ADMIN");
  const [books, setBooks] = useState<Book[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState<Book | null>(null);
  /** Undefined while asking the server; null when this book has no page pictures yet. */
  const [pictures, setPictures] = useState<PagePictures | null | undefined>(undefined);
  const readingId = reading?.id;
  useEffect(() => {
    setPictures(undefined);
    if (!readingId) return;
    let dead = false;
    api<{ ready: boolean; ratios?: number[] }>(token, `/books/${readingId}/pages`)
      .then((r) => {
        if (dead) return;
        setPictures(
          r.ready && r.ratios?.length
            ? { ratios: r.ratios, url: (n, size) => `${API}/books/${readingId}/pages/${n}?size=${size}` }
            : null,
        );
      })
      .catch(() => !dead && setPictures(null));
    return () => {
      dead = true;
    };
  }, [readingId, token]);
  const [upload, setUpload] = useState<{ title: string; description: string; file: File | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Book | null>(null);
  const [toast, setToast] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({}),
    [sharing, setSharing] = useState<Book | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]),
    [folderCounts, setFolderCounts] = useState<Record<string, number>>({}),
    [openFolder, setOpenFolder] = useState<number | null>(null),
    [sharingFolder, setSharingFolder] = useState<Folder | null>(null),
    [naming, setNaming] = useState<
      { kind: "new-folder" } | { kind: "folder"; folder: Folder } | { kind: "book"; book: Book } | null
    >(null),
    [moving, setMoving] = useState<Book | null>(null),
    [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sent, setSent] = useState<number | null>(null),
    [uploaded, setUploaded] = useState(false);
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2600);
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/books`, { headers: auth(token) });
      if (!r.ok) throw new Error();
      setBooks(await r.json());
      setError("");
    } catch {
      setError(tr("Could not load books. Is the server running?"));
    }
    api<Folder[]>(token, "/book-folders")
      .then(setFolders)
      .catch(() => {});
    if (canManage) {
      api<Record<string, number>>(token, "/acc/books/share-counts")
        .then(setCounts)
        .catch(() => {});
      api<Record<string, number>>(token, "/acc/book-folders/share-counts")
        .then(setFolderCounts)
        .catch(() => {});
    }
    setLoaded(true);
  }, [token, canManage]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (autoOpen && books.length) {
      const bk = books.find((x) => x.id === autoOpen);
      if (bk) {
        onOpened?.();
        setReading(bk);
      }
    }
  }, [autoOpen, books]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The page not yet written to the server. Sent at once when the book or the tab is closed. */
  const unsaved = useRef<null | (() => Promise<unknown>)>(null);
  const flushPage = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const send = unsaved.current;
    unsaved.current = null;
    return send ? send() : Promise.resolve();
  }, []);
  const savePage = useCallback(
    (book: Book, page: number, total: number) => {
      setBooks((bs) =>
        bs.map((b) =>
          b.id === book.id ? { ...b, lastPage: page, pageCount: total, lastReadAt: new Date().toISOString() } : b,
        ),
      );
      if (timer.current) clearTimeout(timer.current);
      unsaved.current = () =>
        fetch(`${API}/books/${book.id}/progress`, {
          method: "PUT",
          headers: { ...auth(token), "Content-Type": "application/json" },
          body: JSON.stringify({ page, pageCount: total }),
          keepalive: true,
        }).catch(() => {});
      timer.current = setTimeout(flushPage, 500);
    },
    [token, flushPage],
  );
  useEffect(() => {
    const leave = () => void flushPage();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [flushPage]);

  async function fetchPdf(book: Book) {
    const r = await fetch(`${API}/books/${book.id}/file`, { headers: auth(token) });
    if (!r.ok) throw new Error("fetch");
    return r.arrayBuffer();
  }
  async function submitUpload() {
    if (!upload?.file || !upload.title.trim()) return;
    setSaving(true);
    const form = new FormData();
    form.append("file", upload.file);
    form.append("title", upload.title.trim());
    form.append("description", upload.description.trim());
    if (openFolder != null) form.append("folderId", String(openFolder));
    try {
      setSent(0);
      const r = await uploadWithProgress(`${API}/books`, form, setSent);
      // The server says why (not a PDF, storage full); show that instead of a bare "failed".
      if (!r.ok) throw new Error(r.body?.message || `Upload failed (error ${r.status}).`);
      try {
        const { id } = r.body;
        const jpg = await renderCover(await upload.file.arrayBuffer());
        if (jpg)
          await fetch(`${API}/books/${id}/cover`, {
            method: "PUT",
            headers: { ...auth(token), "Content-Type": "image/jpeg" },
            body: jpg,
          });
      } catch {
        /* cover is made later */
      }
      setUploaded(true);
      await load();
      await new Promise((done) => setTimeout(done, 900)); // long enough to read "Done"
      setUpload(null);
      flash("Book uploaded");
    } catch (e: any) {
      flash(e.message || "Upload failed.");
    }
    setSent(null);
    setUploaded(false);
    setSaving(false);
  }
  async function remove() {
    if (!deleting) return;
    const gone = deleting.id;
    const r = await fetch(`${API}/books/${gone}`, { method: "DELETE", headers: auth(token) });
    if (!r.ok) {
      setDeleting(null);
      flash("Could not delete the book.");
      return;
    }
    // taken out of the list before the dialog closes, so focus is not sent back to a card that is about to vanish
    setBooks((bs) => bs.filter((b) => b.id !== gone));
    setDeleting(null);
    focusTitle();
    await load();
    flash("Book deleted");
  }

  async function saveName(name: string) {
    if (!naming) return;
    try {
      if (naming.kind === "new-folder") await api(token, "/book-folders", "POST", { name });
      else if (naming.kind === "folder") await api(token, `/book-folders/${naming.folder.id}`, "PUT", { name });
      else await api(token, `/books/${naming.book.id}`, "PUT", { title: name });
      setNaming(null);
      await load();
      flash("Saved");
    } catch (e: any) {
      flash(e.message || "Could not save.");
    }
  }
  async function moveBook(book: Book, folderId: number | null) {
    try {
      await api(token, `/books/${book.id}`, "PUT", { folderId });
      setMoving(null);
      await load();
      flash(folderId == null ? "Moved to the main library" : "Moved to folder");
    } catch (e: any) {
      flash(e.message || "Could not move the book.");
    }
  }
  async function removeFolder() {
    if (!deletingFolder) return;
    try {
      await api(token, `/book-folders/${deletingFolder.id}`, "DELETE");
      if (openFolder === deletingFolder.id) setOpenFolder(null);
      setFolders((fs) => fs.filter((f) => f.id !== deletingFolder.id));
      setDeletingFolder(null);
      focusTitle();
      await load();
      flash("Folder deleted. Its books are back in the main library.");
    } catch (e: any) {
      flash(e.message || "Could not delete the folder.");
    }
  }
  const studentLang = !canManage ? (lang ?? "EN") : null;
  const readerLabels: ReaderLabels | undefined = studentLang
    ? (() => {
        const c = copyFor(studentLang).lr;
        return {
          back: c.rBack,
          zoomOut: c.rZoomOut,
          zoomIn: c.rZoomIn,
          fit: c.rFit,
          annotate: c.rAnnotate,
          style: c.rStyle,
          pages: c.rPages,
          scroll: c.rScroll,
          prev: c.rPrev,
          next: c.rNext,
          page: c.rPage,
          opening: c.rOpening,
          progress: c.rProgress,
        };
      })()
    : undefined;
  if (reading) {
    const closeReader = () => {
      setReading(null);
      // Save first, then reload, so the list never brings back the previous page.
      void flushPage().then(load);
    };
    return (
      <>
        <BackLayer onBack={closeReader} />
        {pictures !== undefined && (
          <PdfViewer
            key={reading.id}
            labels={readerLabels}
            pictures={pictures ?? undefined}
            title={reading.title}
            initialPage={reading.lastPage || 1}
            load={() => fetchPdf(reading)}
            src={`${API}/books/${reading.id}/file`}
            headers={auth(token)}
            track={{ id: reading.id, token }}
            annotations={{
              load: () => api<Record<string, any[]>>(token, `/books/${reading.id}/annotations`),
              save: (page, items) => {
                fetch(`${API}/books/${reading.id}/annotations/${page}`, {
                  method: "PUT",
                  headers: { ...auth(token), "Content-Type": "application/json" },
                  body: JSON.stringify({ items }),
                  credentials: "include",
                  keepalive: true,
                }).catch(() => {});
              },
            }}
            onPage={(p, t) => savePage(reading, p, t)}
            onClose={closeReader}
          />
        )}
      </>
    );
  }

  if (studentLang)
    return (
      <>
        <StudentBooks
          lang={studentLang}
          token={token}
          books={books}
          folders={folders}
          loaded={loaded}
          error={error}
          openFolder={openFolder}
          setOpenFolder={setOpenFolder}
          onOpen={setReading}
          onRetry={() => void load()}
        />
      </>
    );

  return (
    <>
      <StaffBooks
        token={token}
        isAdmin={isAdmin}
        books={books}
        folders={folders}
        counts={counts}
        folderCounts={folderCounts}
        loaded={loaded}
        error={error}
        openFolder={openFolder}
        setOpenFolder={setOpenFolder}
        fetchPdf={fetchPdf}
        onRetry={() => void load()}
        onRead={setReading}
        onUpload={() => setUpload({ title: "", description: "", file: null })}
        onNewFolder={() => setNaming({ kind: "new-folder" })}
        onShare={setSharing}
        onShareFolder={setSharingFolder}
        onRename={(book) => setNaming({ kind: "book", book })}
        onRenameFolder={(folder) => setNaming({ kind: "folder", folder })}
        onMove={setMoving}
        onDelete={setDeleting}
        onDeleteFolder={setDeletingFolder}
      />

      {upload && (
        <Layer onEscape={() => !saving && setUpload(null)}>
          <div className="modal-back" onClick={() => !saving && setUpload(null)}>
            <section
              className="editor rs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="Upload book"
              onClick={(e) => e.stopPropagation()}
            >
              <button className="modal-x" onClick={() => !saving && setUpload(null)} aria-label="Close">
                ×
              </button>
              <h2>Upload book</h2>
              <label className="required-field">
                Title <small>Required</small>
                <input
                  autoFocus
                  value={upload.title}
                  onChange={(e) => setUpload({ ...upload, title: e.target.value })}
                  placeholder="e.g. SAT Math Practice Book 1"
                />
              </label>
              <label>
                Description (optional)
                <textarea
                  value={upload.description}
                  onChange={(e) => setUpload({ ...upload, description: e.target.value })}
                  placeholder="What is inside this book?"
                />
              </label>
              <label
                className={`bk-drop ${upload.file ? "has" : ""}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) pick(f);
                }}
              >
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) pick(f);
                  }}
                />
                {upload.file ? (
                  <>
                    <b>{upload.file.name}</b>
                    <small>{size(upload.file.size)} · click to change</small>
                  </>
                ) : (
                  <>
                    <b>Choose a PDF</b>
                    <small>or drag it here</small>
                  </>
                )}
              </label>
              <UploadButton
                progress={sent}
                done={uploaded}
                disabled={saving || !upload.file || !upload.title.trim()}
                onClick={submitUpload}
              >
                Upload
              </UploadButton>
            </section>
          </div>
        </Layer>
      )}
      {deleting && (
        <Layer onEscape={() => setDeleting(null)}>
          <div className="modal-back" onClick={() => setDeleting(null)}>
            <section
              className="delete-chat-dialog rs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={`Delete ${deleting.title}?`}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="danger-icon" aria-hidden="true">
                !
              </span>
              <h2>Delete “{deleting.title}”?</h2>
              <p>The PDF and every student’s reading progress for it will be removed.</p>
              <div className="dialog-actions">
                <button className="secondary" onClick={() => setDeleting(null)}>
                  Cancel
                </button>
                <HoldButton onConfirm={remove}>Hold to delete book</HoldButton>
              </div>
            </section>
          </div>
        </Layer>
      )}
      {sharing && (
        <Layer>
          <ShareDialog
            token={token}
            kind="books"
            item={{ id: sharing.id, title: sharing.title }}
            onClose={() => setSharing(null)}
            onSaved={(n) => {
              setSharing(null);
              load();
              flash(n ? `Shared with ${n} student${n === 1 ? "" : "s"}` : "Sharing removed");
            }}
          />
        </Layer>
      )}
      {sharingFolder && (
        <Layer>
          <ShareDialog
            token={token}
            kind="book-folders"
            item={{ id: sharingFolder.id, title: sharingFolder.name }}
            onClose={() => setSharingFolder(null)}
            onSaved={(n) => {
              setSharingFolder(null);
              load();
              flash(n ? `Folder shared with ${n} student${n === 1 ? "" : "s"}` : "Folder sharing removed");
            }}
          />
        </Layer>
      )}
      {naming && (
        <Layer>
          <NameDialog
            title={
              naming.kind === "new-folder" ? "New folder" : naming.kind === "folder" ? "Rename folder" : "Rename book"
            }
            initial={naming.kind === "folder" ? naming.folder.name : naming.kind === "book" ? naming.book.title : ""}
            onClose={() => setNaming(null)}
            onSave={saveName}
          />
        </Layer>
      )}
      {moving && (
        <Layer>
          <Modal title={`Move “${moving.title}”`} onClose={() => setMoving(null)}>
            <div className="ac-picker" style={{ maxHeight: 320 }}>
              <button className="ac-pick" disabled={!moving.folderId} onClick={() => moveBook(moving, null)}>
                Main library (no folder)
              </button>
              {folders.map((f) => (
                <button
                  className="ac-pick"
                  key={f.id}
                  disabled={moving.folderId === f.id}
                  onClick={() => moveBook(moving, f.id)}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </Modal>
        </Layer>
      )}
      {deletingFolder && (
        <Layer onEscape={() => setDeletingFolder(null)}>
          <div className="modal-back" onClick={() => setDeletingFolder(null)}>
            <section
              className="delete-chat-dialog rs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={`Delete folder ${deletingFolder.name}?`}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="danger-icon" aria-hidden="true">
                !
              </span>
              <h2>Delete folder “{deletingFolder.name}”?</h2>
              <p>
                The books inside are not deleted. They go back to the main library, and the folder’s sharing is removed.
              </p>
              <div className="dialog-actions">
                <button className="secondary" onClick={() => setDeletingFolder(null)}>
                  Cancel
                </button>
                <HoldButton onConfirm={removeFolder}>Hold to delete folder</HoldButton>
              </div>
            </section>
          </div>
        </Layer>
      )}
      {toast && (
        <div className="toast" role="status">
          ✓ {toast}
        </div>
      )}
    </>
  );

  function pick(f: File) {
    if (!upload) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      flash("Please choose a PDF file.");
      return;
    }
    setUpload((u) => u && { ...u, file: f, title: u.title || f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ") });
  }
}

type Stu = { id: number; name: string; email: string };
/** Pick which active students can open a book. Teachers see their own students; admins see everyone. */
export function ShareDialog({
  token,
  kind,
  item,
  onClose,
  onSaved,
}: {
  token: string;
  kind: "books" | "book-folders" | "recordings";
  item: { id: number; title: string };
  onClose: () => void;
  onSaved: (n: number) => void;
}) {
  const [students, setStudents] = useState<Stu[] | null>(null),
    [sel, setSel] = useState<number[]>([]),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([api<Stu[]>(token, "/acc/students/active"), api<number[]>(token, `/acc/${kind}/${item.id}/shares`)])
      .then(([st, sh]) => {
        setStudents(st);
        setSel(sh.filter((id) => st.some((x) => x.id === id)));
      })
      .catch((e) => setErr(e.message));
  }, [token, kind, item.id]);
  const shown = (students ?? []).filter((x) => `${x.name} ${x.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const allOn = shown.length > 0 && shown.every((x) => sel.includes(x.id));
  async function save() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ shared: number }>(token, `/acc/${kind}/${item.id}/shares`, "PUT", { userIds: sel });
      onSaved(r.shared);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Share with students" onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        Only the students you tick can open{kind === "book-folders" ? " every book in " : " "}
        <b>{item.title}</b>. You can change this at any time.
      </p>
      <Err msg={err} />
      {students === null && !err ? (
        <p className="ac-muted">Loading students…</p>
      ) : (
        <>
          <div className="ac-tools" style={{ margin: "0 0 10px" }}>
            <input
              className="search"
              type="search"
              placeholder="Search students"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search students"
              style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "10px 14px", flex: 1 }}
            />
            <button
              className="ac-link"
              onClick={() =>
                setSel(
                  allOn
                    ? sel.filter((id) => !shown.some((x) => x.id === id))
                    : [...new Set([...sel, ...shown.map((x) => x.id)])],
                )
              }
            >
              {allOn ? "Clear shown" : "Select all shown"}
            </button>
          </div>
          <div className="ac-picker" style={{ maxHeight: 300 }}>
            {shown.map((x) => (
              <label className="ac-pick" key={x.id}>
                <input
                  type="checkbox"
                  checked={sel.includes(x.id)}
                  onChange={(e) => setSel(e.target.checked ? [...sel, x.id] : sel.filter((i) => i !== x.id))}
                />
                <Avatar name={x.name} size={28} />
                {x.name}
                <small>{x.email}</small>
              </label>
            ))}
            {!shown.length && (
              <p className="ac-muted" style={{ padding: 10 }}>
                {students?.length
                  ? "No student matches your search."
                  : "You have no active students yet. An admin attaches students to you."}
              </p>
            )}
          </div>
        </>
      )}
      <div className="ac-actions" style={{ marginTop: 16 }}>
        <PickStack names={(students ?? []).filter((x) => sel.includes(x.id)).map((x) => x.name)} />
        <button className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="primary" onClick={save} disabled={busy || students === null}>
          {busy ? "Saving…" : "Save sharing"}
        </button>
      </div>
    </Modal>
  );
}

/** Asks for one name: a new folder, a renamed folder or a renamed book. */
export function NameDialog({
  title,
  initial,
  onClose,
  onSave,
}: {
  title: string;
  initial: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initial),
    [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          await onSave(name.trim());
          setBusy(false);
        }}
      >
        <input
          autoFocus
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name"
          style={{ width: "100%", border: "1px solid var(--line)", borderRadius: 12, padding: "10px 14px" }}
        />
        <div className="ac-actions" style={{ marginTop: 16 }}>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
