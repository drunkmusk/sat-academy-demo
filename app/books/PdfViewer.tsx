"use client";
import { useEffect, useRef, useState } from "react";

type Props = {
  title: string;
  load: () => Promise<ArrayBuffer>;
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

/** One page of the continuous (scroll) reading mode. It is drawn only while it is near the screen, so long books stay light. */
function ScrollPage({
  doc,
  num,
  width,
  zoom,
  ratio,
  root,
}: {
  doc: any;
  num: number;
  width: number;
  zoom: number;
  ratio: number;
  root: Element | null;
}) {
  const wrap = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false),
    [h, setH] = useState(0);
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
    doc
      .getPage(num)
      .then((pg: any) => {
        if (cancelled) return;
        const base = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: (width / base.width) * zoom });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${vp.width}px`;
        canvas.style.height = `${vp.height}px`;
        setH(vp.height);
        task = pg.render({
          canvas,
          canvasContext: canvas.getContext("2d"),
          viewport: vp,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        return task.promise;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, doc, num, width, zoom]);
  return (
    <div ref={wrap} data-page={num} className="bk-spage" style={{ minHeight: h || Math.round(width * zoom * ratio) }}>
      <canvas ref={cv} />
    </div>
  );
}

/** Full-screen PDF reader (pdf.js). Reports the visible page so the app can remember where the student stopped. */
export default function PdfViewer({ title, load, initialPage, onPage, onClose }: Props) {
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
    let cancelled = false;
    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const doc = await pdfjs.getDocument({ data: await load() }).promise;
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
    doc
      .getPage(page)
      .then((pg: any) => {
        if (cancelled) return;
        const base = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: (width / base.width) * zoom });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${vp.width}px`;
        canvas.style.height = `${vp.height}px`;
        task = pg.render({
          canvas,
          canvasContext: canvas.getContext("2d"),
          viewport: vp,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        return task.promise.then(() => {
          if (!cancelled) setRendering(false);
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [page, zoom, width, total, mode]);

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
          <canvas ref={canvasRef} className={rendering ? "busy" : ""} />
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
