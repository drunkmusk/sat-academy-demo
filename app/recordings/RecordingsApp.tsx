"use client";
import { tr } from "../shared/ui-text";
import { HoldButton, UploadButton } from "../shared/motion";
import { useCallback, useEffect, useRef, useState } from "react";
import "../books/books.css";
import "./recordings.css";
import StaffRecordings from "./StaffRecordings";
import Layer from "../people/Layer";
import { focusTitle } from "../staff/resources";
import { API } from "../config";
import { api, Modal } from "../account/lib";
import BackLayer from "../shared/BackLayer";
import { useUsage } from "../shared/useUsage";
import { AccessDialog, type Access } from "../shared/AccessRequest";
import { auth, NameDialog, ShareDialog, size } from "../books/BooksApp";
import StudentRecordings, { clock as clockOf } from "./StudentRecordings";
import { copyFor, fmt, type Lang } from "../shell/student-copy";
import { shortDate } from "../shared/learning";

export type Rec = {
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

const clock = clockOf;

/** Class recordings: staff upload and share them, students watch what was shared with them and resume where they stopped. */
export default function Recordings({ token, user, lang }: { token: string; user: UserInfo; lang?: Lang }) {
  const canManage = !user.roles.includes("STUDENT");
  const isAdmin = user.roles.includes("ADMIN");
  const studentLang = !canManage ? (lang ?? "EN") : null;
  const [items, setItems] = useState<Rec[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [watching, setWatching] = useState<Rec | null>(null);
  const [upload, setUpload] = useState<{ title: string; description: string; file: File | null } | null>(null);
  const [progress, setProgress] = useState<number | null>(null),
    [uploaded, setUploaded] = useState(false);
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
      setError(tr("Could not load recordings."));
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
      if (xhr.status >= 200 && xhr.status < 300) {
        setUploaded(true);
        await load();
        await new Promise((done) => setTimeout(done, 900)); // long enough to read "Done"
        setUpload(null);
        setUploaded(false);
        setProgress(null);
        flash("Recording uploaded. Share it with students to let them watch.");
      } else {
        setProgress(null);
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
      // removed before the dialog closes, so focus is not sent back to a card that is about to vanish
      setItems((list) => list.filter((r) => r.id !== deleting.id));
      setDeleting(null);
      focusTitle();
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
          lang={studentLang ?? undefined}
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

  if (studentLang)
    return (
      <>
        <StudentRecordings
          lang={studentLang}
          items={items}
          loaded={loaded}
          error={error}
          onWatch={setWatching}
          onAsk={setAsk}
          onRetry={() => void load()}
        />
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
      </>
    );

  return (
    <>
      <StaffRecordings
        token={token}
        isAdmin={isAdmin}
        items={items}
        counts={counts}
        loaded={loaded}
        error={error}
        onRetry={() => void load()}
        onWatch={(r) => (r.access && r.access !== "APPROVED" ? setAsk(r) : setWatching(r))}
        onUpload={() => setUpload({ title: "", description: "", file: null })}
        onShare={setSharing}
        onRename={setRenaming}
        onDelete={setDeleting}
      />

      {upload && (
        <Layer onEscape={() => progress === null && setUpload(null)}>
          <div className="modal-back" onClick={() => progress === null && setUpload(null)}>
            <section
              className="editor rs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="Upload recording"
              onClick={(e) => e.stopPropagation()}
            >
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
                  className="sr-only"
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
              <UploadButton
                progress={progress}
                done={uploaded}
                disabled={!upload.file || !upload.title.trim()}
                onClick={submitUpload}
              >
                Upload
              </UploadButton>
            </section>
          </div>
        </Layer>
      )}
      {sharing && (
        <Layer>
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
        </Layer>
      )}
      {renaming && (
        <Layer>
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
        </Layer>
      )}
      {deleting && (
        <Layer>
          <Modal title={`Delete “${deleting.title}”?`} onClose={() => setDeleting(null)}>
            <p>The video and every student’s watching progress will be removed. This cannot be undone.</p>
            <div className="ac-actions" style={{ marginTop: 16 }}>
              <button className="secondary" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <HoldButton onConfirm={remove}>Hold to delete recording</HoldButton>
            </div>
          </Modal>
        </Layer>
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
      {toast && (
        <div className="toast" role="status">
          ✓ {toast}
        </div>
      )}
    </>
  );
}

/** Full-screen video player. It starts at the person's last position and remembers it while they watch. */
function Player({
  token,
  rec,
  onClose,
  lang,
}: {
  token: string;
  rec: Rec;
  onClose: () => void;
  /** Students only: localizes the player screen and shows what the recording is about. */
  lang?: Lang;
}) {
  const c = lang ? copyFor(lang).lr : null;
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
    <div className={`rec-player${lang ? " lr-player" : ""}`} lang={lang?.toLowerCase()}>
      <header className="bk-bar">
        <button className="bk-back" onClick={onClose} aria-label={c?.rcBack ?? "Back to recordings"}>
          ←
        </button>
        <b>{rec.title}</b>
      </header>
      <div className="rec-stage">
        {failed ? (
          <div className="bk-status err">
            {c?.rcPlayFail ?? tr("This video could not be played. Check the connection and try again.")}
          </div>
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
      {lang && c && (
        <section className="lr-player-info" aria-label={c.rcAbout}>
          <h1>{rec.title}</h1>
          <p className="lr-meta">
            <span>{fmt(c.rcAdded, { d: shortDate(rec.uploadedAt, lang) })}</span>
            {rec.position ? <span>{fmt(c.rcStopped, { t: clock(rec.position) })}</span> : null}
          </p>
          {rec.description && <p className="lr-desc">{rec.description}</p>}
          {rec.position ? <p className="lr-hint">{c.rcResumes}</p> : null}
        </section>
      )}
    </div>
  );
}
