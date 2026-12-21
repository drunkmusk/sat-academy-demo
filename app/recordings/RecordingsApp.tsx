"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import "../books/books.css";
import "./recordings.css";
import { API } from "../config";
import { api, Modal } from "../account/lib";
import BackLayer from "../shared/BackLayer";
import { useUsage } from "../shared/useUsage";
import { AccessDialog, type Access } from "../shared/AccessRequest";
import { auth, NameDialog, ShareDialog, size } from "../books/BooksApp";

type Rec = {
  id: number;
  title: string;
  description: string;
  fileName: string;
  hasPoster?: boolean;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
  position?: number | null;
  access?: Access;
};
type UserInfo = { id: number; name: string; roles: string[] };

const clock = (s: number) => {
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = Math.floor(s % 60);
  return `${h ? h + ":" : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(sec).padStart(2, "0")}`;
};

/** Class recordings: staff upload and share them, students watch what was shared with them and resume where they stopped. */
export default function Recordings({ token, user }: { token: string; user: UserInfo }) {
  const canManage = !user.roles.includes("STUDENT");
  const isAdmin = user.roles.includes("ADMIN");
  const [items, setItems] = useState<Rec[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [watching, setWatching] = useState<Rec | null>(null);
  const [upload, setUpload] = useState<{ title: string; description: string; file: File | null } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [sharing, setSharing] = useState<Rec | null>(null);
  const [renaming, setRenaming] = useState<Rec | null>(null);
  const [deleting, setDeleting] = useState<Rec | null>(null);
  const [ask, setAsk] = useState<Rec | null>(null);
  const [toast, setToast] = useState("");
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 3000);
  };

  const load = useCallback(async () => {
    try {
      setItems(await api<Rec[]>(token, "/recordings"));
      setError("");
    } catch {
      setError("Could not load recordings.");
    }
    if (canManage)
      api<Record<string, number>>(token, "/acc/recordings/share-counts")
        .then(setCounts)
        .catch(() => {});
    setLoaded(true);
  }, [token, canManage]);
  useEffect(() => {
    load();
  }, [load]);

  function submitUpload() {
    if (!upload?.file || !upload.title.trim()) return;
    const form = new FormData();
    form.append("file", upload.file);
    form.append("title", upload.title.trim());
    form.append("description", upload.description.trim());
    // XMLHttpRequest, not fetch, so a long upload can show how far it has got.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API}/recordings`);
    xhr.withCredentials = true;
    // fetch() gets this header from the app's global wrapper; XMLHttpRequest does not, and the API rejects writes without it.
    xhr.setRequestHeader("X-Requested-With", "SATAcademy");
    // The session travels in a cookie (withCredentials); the global fetch wrapper strips Authorization for the same reason.
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = async () => {
      setProgress(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        setUpload(null);
        await load();
        flash("Recording uploaded. Share it with students to let them watch.");
      } else {
        let why = "";
        try {
          why = JSON.parse(xhr.responseText)?.message || "";
        } catch {
          /* not JSON */
        }
        flash(why || `Upload failed (error ${xhr.status}).`);
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      flash("Upload failed. Check the connection and try again.");
    };
    setProgress(0);
    xhr.send(form);
  }

  async function remove() {
    if (!deleting) return;
    try {
      await api(token, `/recordings/${deleting.id}`, "DELETE");
      setDeleting(null);
      await load();
      flash("Recording deleted");
    } catch (e: any) {
      flash(e.message || "Could not delete the recording.");
    }
  }

  if (watching) {
    return (
      <>
        <BackLayer
          onBack={() => {
            setWatching(null);
            load();
            setTimeout(load, 1200);
          }}
        />
        <Player
          token={token}
          rec={watching}
          onClose={() => {
            setWatching(null);
            load();
            setTimeout(load, 1200);
          }}
        />
      </>
    );
  }

  return (
    <div className="page books-page">
      <div className="page-title">
        <div>
          <h1>Recordings</h1>
          <p>
            {canManage
              ? "Upload class recordings and choose which students can watch them."
              : "See every class recording. Ask your teacher for the ones you want to watch; the app remembers where you stopped."}
          </p>
        </div>
        {canManage && (
          <div className="bk-head-actions">
            <button className="primary" onClick={() => setUpload({ title: "", description: "", file: null })}>
              ＋ Upload recording
            </button>
          </div>
        )}
      </div>
      {error && <div className="bb-banner-error">{error}</div>}
      <div className="rec-list">
        {items.map((r) => (
          <article className="rec-card" key={r.id}>
            <button
              className={`rec-play ${r.hasPoster ? "has-cover" : ""}`}
              onClick={() => (r.access && r.access !== "APPROVED" ? setAsk(r) : setWatching(r))}
              aria-label={r.access && r.access !== "APPROVED" ? `Ask for access to ${r.title}` : `Watch ${r.title}`}
            >
              {r.hasPoster && (
                // eslint-disable-next-line @next/next/no-img-element -- authenticated, same-origin cover frame
                <img src={`${API}/recordings/${r.id}/poster`} alt="" />
              )}
              <b>{r.access && r.access !== "APPROVED" ? "🔒" : "▶"}</b>
            </button>
            <div className="rec-info">
              <h2>{r.title}</h2>
              {r.description && <p>{r.description}</p>}
              <div className="bk-meta">
                <span>{size(r.sizeBytes)}</span>
                <span>Added {new Date(r.uploadedAt).toLocaleDateString()}</span>
                {r.access && r.access !== "APPROVED" ? (
                  <span>Needs your teacher’s approval</span>
                ) : r.position ? (
                  <span>Stopped at {clock(r.position)}</span>
                ) : (
                  <span>Not watched yet</span>
                )}
              </div>
              {canManage && (
                <button className={`bk-chip ${counts[r.id] ? "on" : ""}`} onClick={() => setSharing(r)}>
                  {counts[r.id]
                    ? `Shared with ${counts[r.id]} student${counts[r.id] === 1 ? "" : "s"}`
                    : "Not shared yet"}
                </button>
              )}
            </div>
            <div className="rec-actions">
              {r.access && r.access !== "APPROVED" ? (
                <button className="bk-go" onClick={() => setAsk(r)}>
                  {r.access === "PENDING" ? "Request sent" : "Ask for access"}
                </button>
              ) : (
                <button className="bk-go" onClick={() => setWatching(r)}>
                  {r.position ? "Continue watching" : "Watch"}
                </button>
              )}
              {canManage && (
                <div className="bk-tools">
                  <button onClick={() => setSharing(r)}>Share</button>
                  {isAdmin && <button onClick={() => setRenaming(r)}>Rename</button>}
                  <button className="danger" onClick={() => setDeleting(r)}>
                    Delete
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {loaded && !items.length && !error && (
        <div className="empty bk-empty">
          <span className="bk-empty-icon" aria-hidden="true">
            ▶
          </span>
          <b>{canManage ? "No recordings yet" : "No recordings yet"}</b>
          <p>
            {canManage
              ? "Upload a class video, then share it with the students who should watch it."
              : "Class recordings appear here as soon as your teacher uploads them."}
          </p>
        </div>
      )}

      {upload && (
        <div className="modal-back" onClick={() => progress === null && setUpload(null)}>
          <section className="editor" role="dialog" aria-label="Upload recording" onClick={(e) => e.stopPropagation()}>
            <button className="modal-x" onClick={() => progress === null && setUpload(null)} aria-label="Close">
              ×
            </button>
            <h2>Upload recording</h2>
            <label className="required-field">
              Title <small>Required</small>
              <input
                value={upload.title}
                onChange={(e) => setUpload({ ...upload, title: e.target.value })}
                placeholder="e.g. Class 12 Dec: quadratics"
              />
            </label>
            <label>
              Description (optional)
              <textarea
                value={upload.description}
                onChange={(e) => setUpload({ ...upload, description: e.target.value })}
                placeholder="What was covered?"
              />
            </label>
            <label className={`bk-drop ${upload.file ? "has" : ""}`}>
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    setUpload(
                      (u) =>
                        u && {
                          ...u,
                          file: f,
                          title: u.title || f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "),
                        },
                    );
                }}
              />
              {upload.file ? (
                <>
                  <b>{upload.file.name}</b>
                  <small>{size(upload.file.size)} · click to change</small>
                </>
              ) : (
                <>
                  <b>Choose a video</b>
                  <small>MP4, MOV, M4V or WebM. Export at 720p to keep files small.</small>
                </>
              )}
            </label>
            {progress !== null && (
              <div
                className="rec-progress"
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <i style={{ width: `${progress}%` }} />
                <span>{progress < 100 ? `Uploading… ${progress}%` : "Saving…"}</span>
              </div>
            )}
            <button
              className="primary full"
              disabled={progress !== null || !upload.file || !upload.title.trim()}
              onClick={submitUpload}
            >
              {progress !== null ? "Uploading…" : "Upload"}
            </button>
          </section>
        </div>
      )}
      {sharing && (
        <ShareDialog
          token={token}
          kind="recordings"
          item={{ id: sharing.id, title: sharing.title }}
          onClose={() => setSharing(null)}
          onSaved={(n) => {
            setSharing(null);
            load();
            flash(n ? `Shared with ${n} student${n === 1 ? "" : "s"}` : "Sharing removed");
          }}
        />
      )}
      {renaming && (
        <NameDialog
          title="Rename recording"
          initial={renaming.title}
          onClose={() => setRenaming(null)}
          onSave={async (title) => {
            try {
              await api(token, `/recordings/${renaming.id}`, "PUT", { title });
              setRenaming(null);
              await load();
              flash("Saved");
            } catch (e: any) {
              flash(e.message || "Could not save.");
            }
          }}
        />
      )}
      {deleting && (
        <Modal title={`Delete “${deleting.title}”?`} onClose={() => setDeleting(null)}>
          <p>The video and every student’s watching progress will be removed. This cannot be undone.</p>
          <div className="ac-actions" style={{ marginTop: 16 }}>
            <button className="secondary" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button className="confirm-delete-chat" onClick={remove}>
              Yes, delete recording
            </button>
          </div>
        </Modal>
      )}
      {ask && (
        <AccessDialog
          token={token}
          kind="RECORDING"
          refId={ask.id}
          name={ask.title}
          status={ask.access ?? "NONE"}
          onClose={() => setAsk(null)}
          onChanged={load}
        />
      )}
      {toast && <div className="toast">✓ {toast}</div>}
    </div>
  );
}

/** Full-screen video player. It starts at the person's last position and remembers it while they watch. */
function Player({ token, rec, onClose }: { token: string; rec: Rec; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const last = useRef(0);
  const [failed, setFailed] = useState(false);
  const usage = useUsage("recording", rec.id, token);
  const resumed = useRef(false);
  const now = useRef(0);
  const save = useCallback(
    (keepalive = false) => {
      const pos = Math.floor(now.current);
      if (!pos || pos === last.current) return;
      last.current = pos;
      fetch(`${API}/recordings/${rec.id}/progress`, {
        method: "PUT",
        headers: { ...auth(token), "Content-Type": "application/json" },
        body: JSON.stringify({ position: pos }),
        credentials: "include",
        keepalive,
      }).catch(() => {});
    },
    [rec.id, token],
  );
  useEffect(() => {
    const t = setInterval(() => save(), 10000);
    return () => {
      clearInterval(t);
      save(true);
    };
  }, [save]);
  return (
    <div className="rec-player">
      <header className="bk-bar">
        <button className="bk-back" onClick={onClose} aria-label="Back to recordings">
          ←
        </button>
        <b>{rec.title}</b>
      </header>
      <div className="rec-stage">
        {failed ? (
          <div className="bk-status err">This video could not be played. Check the connection and try again.</div>
        ) : (
          // eslint-disable-next-line jsx-a11y/media-has-caption -- class recordings have no caption files
          <video
            ref={video}
            src={`${API}/recordings/${rec.id}/file`}
            poster={rec.hasPoster ? `${API}/recordings/${rec.id}/poster` : undefined}
            controls
            playsInline
            autoPlay
            preload="auto"
            controlsList="nodownload"
            disablePictureInPicture={false}
            onContextMenu={(e) => e.preventDefault()}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (rec.position && rec.position < (v.duration || Infinity) - 5) v.currentTime = rec.position;
            }}
            onTimeUpdate={(e) => (now.current = e.currentTarget.currentTime)}
            onPlaying={(e) => usage.playing(true, e.currentTarget.currentTime, e.currentTarget.duration || 0)}
            onPause={(e) => {
              if (!e.currentTarget.ended) usage.playing(false, e.currentTarget.currentTime);
              save();
            }}
            onSeeked={(e) => {
              // The jump to where the student stopped last time is not a skip.
              if (!resumed.current) {
                resumed.current = true;
                if (rec.position) return;
              }
              usage.seek(e.currentTarget.currentTime);
            }}
            onEnded={(e) => {
              usage.ended(e.currentTarget.duration || 0);
              save();
            }}
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </div>
  );
}
