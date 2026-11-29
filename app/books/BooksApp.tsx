"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import "./books.css";
import { API } from "../config";
import PdfViewer from "./PdfViewer";
import { api, Avatar, Err, Modal } from "../account/lib";

import BackLayer from "../shared/BackLayer";
type Book = {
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
};
type UserInfo = { id: number; name: string; roles: string[] };
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const size = (n: number) =>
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
function Cover({
  book,
  token,
  canManage,
  load,
  onOpen,
}: {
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
        if (r.status === 404 && canManage) {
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
      aria-label={`Open ${book.title}`}
    >
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <span className="bk-fallback">
          <b>{book.title}</b>
        </span>
      )}
      <span className="bk-open">Open</span>
    </button>
  );
}

export default function Books({
  token,
  user,
  autoOpen,
  onOpened,
}: {
  token: string;
  user: UserInfo;
  autoOpen?: number;
  onOpened?: () => void;
}) {
  const canManage = !user.roles.includes("STUDENT");
  const [books, setBooks] = useState<Book[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState<Book | null>(null);
  const [upload, setUpload] = useState<{ title: string; description: string; file: File | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Book | null>(null);
  const [toast, setToast] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({}),
    [sharing, setSharing] = useState<Book | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
      setError("Could not load books. Is the server running?");
    }
    if (canManage)
      api<Record<string, number>>(token, "/acc/books/share-counts")
        .then(setCounts)
        .catch(() => {});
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

  const savePage = useCallback(
    (book: Book, page: number, total: number) => {
      setBooks((bs) =>
        bs.map((b) =>
          b.id === book.id ? { ...b, lastPage: page, pageCount: total, lastReadAt: new Date().toISOString() } : b,
        ),
      );
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        fetch(`${API}/books/${book.id}/progress`, {
          method: "PUT",
          headers: { ...auth(token), "Content-Type": "application/json" },
          body: JSON.stringify({ page, pageCount: total }),
          keepalive: true,
        }).catch(() => {});
      }, 500);
    },
    [token],
  );
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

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
    try {
      const r = await fetch(`${API}/books`, { method: "POST", headers: auth(token), body: form });
      if (!r.ok) throw new Error(r.status === 400 ? "Only valid PDF files can be uploaded." : "Upload failed.");
      try {
        const { id } = await r.json();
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
      setUpload(null);
      await load();
      flash("Book uploaded");
    } catch (e: any) {
      flash(e.message || "Upload failed.");
    }
    setSaving(false);
  }
  async function remove() {
    if (!deleting) return;
    const r = await fetch(`${API}/books/${deleting.id}`, { method: "DELETE", headers: auth(token) });
    setDeleting(null);
    if (!r.ok) {
      flash("Could not delete the book.");
      return;
    }
    await load();
    flash("Book deleted");
  }

  if (reading) {
    const closeReader = () => {
      setReading(null);
      load();
    };
    return (
      <>
        <BackLayer onBack={closeReader} />
        <PdfViewer
          key={reading.id}
          title={reading.title}
          initialPage={reading.lastPage || 1}
          load={() => fetchPdf(reading)}
          onPage={(p, t) => savePage(reading, p, t)}
          onClose={closeReader}
        />
      </>
    );
  }

  return (
    <div className="page books-page">
      <div className="page-title">
        <div>
          <h1>Books</h1>
          <p>
            {canManage
              ? "Upload PDF books for your students. They can read them here and pick up where they left off."
              : "Read your books here. The app remembers the last page you visited."}
          </p>
        </div>
        {canManage && (
          <button className="primary" onClick={() => setUpload({ title: "", description: "", file: null })}>
            ＋ Upload book
          </button>
        )}
      </div>
      {error && <div className="bb-banner-error">{error}</div>}
      <div className="bk-grid">
        {books.map((b) => {
          const pct = b.pageCount && b.lastPage ? Math.round((b.lastPage / b.pageCount) * 100) : 0;
          return (
            <article className="bk-card" key={b.id}>
              <Cover
                book={b}
                token={token}
                canManage={canManage}
                load={() => fetchPdf(b)}
                onOpen={() => setReading(b)}
              />
              <div className="bk-info">
                <h2>{b.title}</h2>
                {b.description && <p>{b.description}</p>}
                <div className="bk-meta">
                  <span>{size(b.sizeBytes)}</span>
                  {b.pageCount ? <span>{b.pageCount} pages</span> : null}
                  <span>Added {new Date(b.uploadedAt).toLocaleDateString()}</span>
                </div>
                {canManage && (
                  <button className={`bk-chip ${counts[b.id] ? "on" : ""}`} onClick={() => setSharing(b)}>
                    {counts[b.id]
                      ? `Shared with ${counts[b.id]} student${counts[b.id] === 1 ? "" : "s"}`
                      : "Not shared yet"}
                  </button>
                )}
                {b.lastPage ? (
                  <div className="bk-progress">
                    <div className="bk-track">
                      <i style={{ width: `${Math.max(pct, 3)}%` }} />
                    </div>
                    <small>
                      Page {b.lastPage}
                      {b.pageCount ? ` of ${b.pageCount}` : ""}
                      {pct ? ` · ${pct}%` : ""}
                    </small>
                  </div>
                ) : (
                  <small className="bk-new">Not started</small>
                )}
              </div>
              <div className="bk-actions">
                <button className="bk-go" onClick={() => setReading(b)}>
                  {b.lastPage ? "Continue reading" : "Start reading"}
                </button>
                <div className="bk-tools">
                  {canManage && <button onClick={() => setSharing(b)}>Share</button>}
                  {canManage && (
                    <button className="danger" onClick={() => setDeleting(b)}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {loaded && !books.length && !error && (
        <div className="empty bk-empty">
          <span className="bk-empty-icon" aria-hidden="true">
            ▤
          </span>
          <b>{canManage ? "Your library is empty" : "No books yet"}</b>
          <p>
            {canManage
              ? "Upload a PDF and share it with your students. They can read it here and pick up where they left off."
              : "When your teacher shares a book with you it appears here, and the app remembers your last page."}
          </p>
          {canManage && (
            <button className="primary" onClick={() => setUpload({ title: "", description: "", file: null })}>
              ＋ Upload your first book
            </button>
          )}
        </div>
      )}

      {upload && (
        <div className="modal-back" onClick={() => !saving && setUpload(null)}>
          <section className="editor" role="dialog" aria-label="Upload book" onClick={(e) => e.stopPropagation()}>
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
                hidden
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
            <button
              className="primary full"
              disabled={saving || !upload.file || !upload.title.trim()}
              onClick={submitUpload}
            >
              {saving ? "Uploading…" : "Upload"}
            </button>
          </section>
        </div>
      )}
      {deleting && (
        <div className="modal-back" onClick={() => setDeleting(null)}>
          <section className="delete-chat-dialog" onClick={(e) => e.stopPropagation()}>
            <span className="danger-icon">!</span>
            <h2>Delete “{deleting.title}”?</h2>
            <p>The PDF and every student’s reading progress for it will be removed.</p>
            <div className="dialog-actions">
              <button className="secondary" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button className="confirm-delete-chat" onClick={remove}>
                Yes, delete book
              </button>
            </div>
          </section>
        </div>
      )}
      {sharing && (
        <ShareDialog
          token={token}
          book={sharing}
          onClose={() => setSharing(null)}
          onSaved={(n) => {
            setSharing(null);
            load();
            flash(n ? `Shared with ${n} student${n === 1 ? "" : "s"}` : "Sharing removed");
          }}
        />
      )}
      {toast && <div className="toast">✓ {toast}</div>}
    </div>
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
function ShareDialog({
  token,
  book,
  onClose,
  onSaved,
}: {
  token: string;
  book: Book;
  onClose: () => void;
  onSaved: (n: number) => void;
}) {
  const [students, setStudents] = useState<Stu[] | null>(null),
    [sel, setSel] = useState<number[]>([]),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([api<Stu[]>(token, "/acc/students/active"), api<number[]>(token, `/acc/books/${book.id}/shares`)])
      .then(([st, sh]) => {
        setStudents(st);
        setSel(sh.filter((id) => st.some((x) => x.id === id)));
      })
      .catch((e) => setErr(e.message));
  }, [token, book.id]);
  const shown = (students ?? []).filter((x) => `${x.name} ${x.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  const allOn = shown.length > 0 && shown.every((x) => sel.includes(x.id));
  async function save() {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ shared: number }>(token, `/acc/books/${book.id}/shares`, "PUT", { userIds: sel });
      onSaved(r.shared);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Share with students" onClose={onClose} busy={busy}>
      <p className="ac-muted" style={{ marginTop: 0 }}>
        Only the students you tick can open <b>{book.title}</b>. You can change this at any time.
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
        <span className="ac-muted" style={{ marginRight: "auto", alignSelf: "center" }}>
          {sel.length} selected
        </span>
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
