"use client";
import { useEffect, useRef, useState } from "react";
import AnnotLayer, { AnnotBar, COLORS, type Mark, type Tool } from "./AnnotLayer";

type Props = {
  title: string;
  load: () => Promise<ArrayBuffer>;
  /** When given, pages are fetched in pieces from this address, so the book opens at once instead of after a full download. */
  src?: string;
  headers?: Record<string, string>;
  /** Private notes and drawings of the signed-in person: loaded once, saved per page. */
  annotations?: {
    load: () => Promise<Record<string, Mark[]>>;
    save: (page: number, items: Mark[]) => void;
  };
  initialPage: number;
  onPage: (page: number, total: number) => void;
  onClose: () => void;
};

/** Frees a loaded PDF. In pdf.js 6 the document has no destroy(): it belongs to its loading task. Never throws. */
function closeDoc(doc: any) {
  try {
    (doc?.loadingTask ?? doc)?.destroy?.();
  } catch {
    /* already closed */
  }
}

type Mode = "page" | "scroll";
const MODE_KEY = "book-reading-mode";

/** Phones refuse canvases above roughly 16 million pixels and then show a blank page, so the sharpness is lowered instead. */
const MAX_CANVAS_PIXELS = 12_000_000;

/**
 * Draws one page onto a canvas. A page that fails to draw is tried again (twice) before giving up, and a cancelled
 * draw (scrolling, zooming) is never reported as a failure. Resolves with the drawn height, or null when cancelled.
 * Rejects only when the page really could not be drawn, so the caller can show it instead of leaving a blank.
 */
async function drawPage(
  doc: any,
  num: number,
  canvas: HTMLCanvasElement,
  width: number,
  zoom: number,
  isCancelled: () => boolean,
  setTask: (t: any) => void,
): Promise<number | null> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (isCancelled()) return null;
    if (attempt) await new Promise((r) => setTimeout(r, 400 * attempt));
    if (isCancelled()) return null;
    try {
      const pg = await doc.getPage(num);
      if (isCancelled()) return null;
      const base = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: (width / base.width) * zoom });
      let dpr = window.devicePixelRatio || 1;
      const pixels = vp.width * vp.height * dpr * dpr;
      if (pixels > MAX_CANVAS_PIXELS) dpr *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
      canvas.width = Math.max(1, Math.floor(vp.width * dpr));
      canvas.height = Math.max(1, Math.floor(vp.height * dpr));
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      const task = pg.render({
        canvas,
        canvasContext: canvas.getContext("2d"),
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      });
      setTask(task);
      await task.promise;
      return vp.height;
    } catch (e: any) {
      if (isCancelled() || e?.name === "RenderingCancelledException") return null;
      lastError = e;
    }
  }
  throw lastError ?? new Error("page failed");
}

/** One page of the continuous (scroll) reading mode. It is drawn only while it is near the screen, so long books stay light. */
function ScrollPage({
  doc,
  num,
  width,
  zoom,
  ratio,
  root,
  marks,
  tool,
  color,
  onMarks,
}: {
  doc: any;
  num: number;
  width: number;
  zoom: number;
  ratio: number;
  root: Element | null;
  marks?: Mark[];
  tool: Tool;
  color: string;
  onMarks?: (page: number, items: Mark[]) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false),
    [h, setH] = useState(0),
    [failed, setFailed] = useState(false),
    [again, setAgain] = useState(0);
  useEffect(() => {
    const el = wrap.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root, rootMargin: "1400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    const canvas = cv.current;
    if (!canvas) return;
    if (!near) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    let cancelled = false,
      task: any;
    setFailed(false);
    drawPage(
      doc,
      num,
      canvas,
      width,
      zoom,
      () => cancelled,
      (t) => (task = t),
    )
      .then((height) => {
        if (height != null && !cancelled) setH(height);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, doc, num, width, zoom, again]);
  return (
    <div ref={wrap} data-page={num} className="bk-spage" style={{ minHeight: h || Math.round(width * zoom * ratio) }}>
      <div className="bk-pagewrap">
        <canvas ref={cv} />
        {onMarks && (
          <AnnotLayer
            marks={marks ?? []}
            ratio={h ? h / (width * zoom) : ratio}
            tool={tool}
            color={color}
            onChange={(items) => onMarks(num, items)}
          />
        )}
      </div>
      {failed && (
        <button className="bk-retry" onClick={() => setAgain((n) => n + 1)}>
          Page {num} could not be drawn. Tap to try again.
        </button>
      )}
    </div>
  );
}

/** Full-screen PDF reader (pdf.js). Reports the visible page so the app can remember where the student stopped. */
export default function PdfViewer({ title, load, src, headers, annotations, initialPage, onPage, onClose }: Props) {
  const docRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(Math.max(1, initialPage));
  const [pageText, setPageText] = useState(String(Math.max(1, initialPage)));
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [pageFailed, setPageFailed] = useState(false);
  const [marks, setMarks] = useState<Record<number, Mark[]>>({});
  const [annotOpen, setAnnotOpen] = useState(false);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[1]);
  const [pageRatio, setPageRatio] = useState(1.3);
  const saveTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<number, Mark[]>>({});
  const undoStack = useRef<Record<number, Mark[][]>>({});
  const [pageTry, setPageTry] = useState(0);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>("page");
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [ratio, setRatio] = useState(1.3);
  useEffect(() => {
    try {
      if (localStorage.getItem(MODE_KEY) === "scroll") setMode("scroll");
    } catch {
      /* ignore */
    }
  }, []);
  const chooseMode = (m: Mode) => {
    setMode(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    let gone = false;
    annotations
      ?.load()
      .then((all) => {
        if (gone) return;
        const next: Record<number, Mark[]> = {};
        for (const [pg, items] of Object.entries(all)) if (Array.isArray(items)) next[Number(pg)] = items;
        setMarks(next);
      })
      .catch(() => {});
    return () => {
      gone = true;
      // Marks made in the last moments are saved when the book is closed.
      for (const [pg, items] of Object.entries(pending.current)) {
        clearTimeout(saveTimers.current[Number(pg)]);
        annotations?.save(Number(pg), items);
      }
      pending.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const changeMarks = (pg: number, items: Mark[]) => {
    setMarks((m) => {
      (undoStack.current[pg] ??= []).push(m[pg] ?? []);
      if (undoStack.current[pg].length > 50) undoStack.current[pg].shift();
      return { ...m, [pg]: items };
    });
    pending.current[pg] = items;
    clearTimeout(saveTimers.current[pg]);
    saveTimers.current[pg] = setTimeout(() => {
      delete pending.current[pg];
      annotations?.save(pg, items);
    }, 700);
  };
  const undo = () => {
    const prev = undoStack.current[page]?.pop();
    if (!prev) return;
    setMarks((m) => ({ ...m, [page]: prev }));
    pending.current[page] = prev;
    clearTimeout(saveTimers.current[page]);
    saveTimers.current[page] = setTimeout(() => {
      delete pending.current[page];
      annotations?.save(page, prev);
    }, 700);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        let doc: any = null;
        if (src) {
          try {
            // Streamed in pieces: only the parts of the file that are needed are downloaded.
            doc = await pdfjs.getDocument({
              url: src,
              httpHeaders: headers,
              withCredentials: true,
              rangeChunkSize: 1 << 19,
              disableAutoFetch: true,
            }).promise;
          } catch {
            doc = null; // the server or network does not do partial downloads: fall back to the whole file
          }
        }
        if (!doc) doc = await pdfjs.getDocument({ data: await load() }).promise;
        if (cancelled) {
          closeDoc(doc);
          return;
        }
        docRef.current = doc;
        try {
          const first = await doc.getPage(1),
            vp = first.getViewport({ scale: 1 });
          setRatio(vp.height / vp.width);
        } catch {
          /* keep the default */
        }
        setTotal(doc.numPages);
        setPage((p) => Math.min(Math.max(p, 1), doc.numPages));
        setLoading(false);
      } catch {
        if (!cancelled) {
          setError("Could not open this PDF.");
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      closeDoc(docRef.current);
      docRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, el.clientWidth - 24)));
    ro.observe(el);
    setWidth(Math.max(240, el.clientWidth - 24));
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const doc = docRef.current,
      canvas = canvasRef.current;
    if (mode !== "page" || !doc || !canvas || !width || !total) return;
    let cancelled = false,
      task: any;
    setRendering(true);
    setPageFailed(false);
    drawPage(
      doc,
      page,
      canvas,
      width,
      zoom,
      () => cancelled,
      (t) => (task = t),
    )
      .then((height) => {
        if (height != null && !cancelled) {
          setRendering(false);
          setPageRatio(height / (width * zoom));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRendering(false);
          setPageFailed(true);
        }
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [page, zoom, width, total, mode, pageTry]);

  useEffect(() => {
    if (total) {
      onPage(page, total);
      setPageText(String(page));
      if (mode === "page") stageRef.current?.scrollTo({ top: 0 });
    }
  }, [page, total]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrollTo = (p: number, smooth = false) =>
    stageRef.current
      ?.querySelector(`[data-page="${p}"]`)
      ?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  // Entering continuous mode: jump to the page you were on.
  useEffect(() => {
    if (mode === "scroll" && total) requestAnimationFrame(() => scrollTo(page));
  }, [mode, total, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    if (mode !== "scroll") return;
    const el = stageRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + 48;
    let cur = 1;
    for (const w of Array.from(el.querySelectorAll<HTMLElement>("[data-page]"))) {
      if (w.getBoundingClientRect().bottom > top) {
        cur = Number(w.dataset.page);
        break;
      }
    }
    if (cur !== page) setPage(cur);
  };

  const go = (p: number) => {
    const n = Math.min(Math.max(1, p), total || 1);
    setPage(n);
    if (mode === "scroll") scrollTo(n);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  return (
    <div className="bk-viewer">
      <header className="bk-bar">
        <button className="bk-icon" onClick={onClose} aria-label="Back to books">
          ←
        </button>
        <strong className="bk-title" title={title}>
          {title}
        </strong>
        <div className="bk-zoom">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
            aria-label="Zoom out"
            disabled={zoom <= 0.5}
          >
            −
          </button>
          <button onClick={() => setZoom(1)} aria-label="Fit width" className="fit">
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            aria-label="Zoom in"
            disabled={zoom >= 3}
          >
            +
          </button>
        </div>
        {annotations && (
          <button
            className={`bk-annot-toggle ${annotOpen ? "on" : ""}`}
            aria-pressed={annotOpen}
            onClick={() => setAnnotOpen((o) => !o)}
          >
            ✎ Annotate
          </button>
        )}
        <div className="bk-mode" role="group" aria-label="Reading style">
          <button
            className={mode === "page" ? "on" : ""}
            onClick={() => chooseMode("page")}
            aria-pressed={mode === "page"}
          >
            Pages
          </button>
          <button
            className={mode === "scroll" ? "on" : ""}
            onClick={() => chooseMode("scroll")}
            aria-pressed={mode === "scroll"}
          >
            Scroll
          </button>
        </div>
      </header>
      {annotations && annotOpen && (
        <AnnotBar
          tool={tool}
          setTool={setTool}
          color={color}
          setColor={setColor}
          onUndo={undo}
          canUndo={!!undoStack.current[page]?.length}
          onClear={() => marks[page]?.length && changeMarks(page, [])}
          canClear={!!marks[page]?.length}
        />
      )}
      <div
        className="bk-stage"
        ref={(el) => {
          stageRef.current = el;
          if (el !== stage) setStage(el);
        }}
        onScroll={onScroll}
      >
        {loading && <div className="bk-status">Opening book…</div>}
        {error && <div className="bk-status err">{error}</div>}
        {mode === "page" ? (
          <>
            <div className="bk-pagewrap">
              <canvas ref={canvasRef} className={rendering ? "busy" : ""} />
              {annotations && (
                <AnnotLayer
                  marks={marks[page] ?? []}
                  ratio={pageRatio}
                  tool={annotOpen ? tool : "hand"}
                  color={color}
                  onChange={(items) => changeMarks(page, items)}
                />
              )}
            </div>
            {pageFailed && (
              <button className="bk-retry" onClick={() => setPageTry((n) => n + 1)}>
                Page {page} could not be drawn. Tap to try again.
              </button>
            )}
          </>
        ) : (
          <div className="bk-scroll">
            {docRef.current &&
              width > 0 &&
              Array.from({ length: total }, (_, i) => (
                <ScrollPage
                  key={i + 1}
                  doc={docRef.current}
                  num={i + 1}
                  width={width}
                  zoom={zoom}
                  ratio={ratio}
                  root={stage}
                  marks={marks[i + 1]}
                  tool={annotOpen ? tool : "hand"}
                  color={color}
                  onMarks={annotations ? changeMarks : undefined}
                />
              ))}
          </div>
        )}
      </div>
      <footer className="bk-pager">
        <button onClick={() => go(page - 1)} disabled={page <= 1}>
          ‹ Previous
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(pageText, 10);
            if (!Number.isNaN(n)) go(n);
            else setPageText(String(page));
          }}
        >
          <label className="sr-only" htmlFor="bk-page">
            Page
          </label>
          <input
            id="bk-page"
            value={pageText}
            inputMode="numeric"
            onChange={(e) => setPageText(e.target.value.replace(/\D/g, ""))}
            onBlur={() => setPageText(String(page))}
          />{" "}
          <span>/ {total || "–"}</span>
        </form>
        <button onClick={() => go(page + 1)} disabled={!total || page >= total}>
          Next ›
        </button>
      </footer>
    </div>
  );
}
