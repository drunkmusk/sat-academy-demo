"use client";
import { useEffect, useRef, useState } from "react";
import { useUsage } from "../shared/useUsage";
import AnnotLayer, { AnnotBar, COLORS, type Mark, type Tool } from "./AnnotLayer";

/** Pages already prepared as pictures on the server: the phone then never has to open the PDF. */
export type PagePictures = { ratios: number[]; url: (page: number, size: "s" | "l") => string };

/** Words around the reader (buttons and labels). Students get these in their language; staff keep the English defaults. */
export type ReaderLabels = {
  back: string;
  zoomOut: string;
  zoomIn: string;
  fit: string;
  annotate: string;
  style: string;
  pages: string;
  scroll: string;
  prev: string;
  next: string;
  page: string;
  opening: string;
  progress: string;
};
type Props = {
  /** Student reading screen: localized words and a reading-progress line. Omit for the staff reader. */
  labels?: ReaderLabels;
  title: string;
  /** When given, the reader only shows these pictures; `load` and `src` are not used. */
  pictures?: PagePictures;
  load: () => Promise<ArrayBuffer>;
  /** When given, pages are fetched in pieces from this address, so the book opens at once instead of after a full download. */
  src?: string;
  headers?: Record<string, string>;
  /** Private notes and drawings of the signed-in person: loaded once, saved per page. */
  annotations?: {
    load: () => Promise<Record<string, Mark[]>>;
    save: (page: number, items: Mark[]) => void;
  };
  /** Reports how long the book is open and really read (students only; the server ignores staff). */
  track?: { id: number; token: string };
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

/**
 * Where pdf.js finds what it needs to draw some books: the JPEG 2000 / JBIG2 image decoders (scanned books), the
 * character maps and the standard fonts. Without these such pages come out white. Copied from `pdfjs-dist` into
 * `public/pdfjs` by `scripts/copy-pdfjs.mjs` on every `npm install`.
 */
const PDF_ASSETS = {
  wasmUrl: "/pdfjs/wasm/",
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  iccUrl: "/pdfjs/iccs/",
};

type Mode = "page" | "scroll";
const MODE_KEY = "book-reading-mode";

/** Phones refuse canvases above roughly 16 million pixels and then show a blank page, so the sharpness is lowered instead. */
const MAX_CANVAS_PIXELS = 12_000_000;

/** Books are fetched in pieces of this size, one after another, until the whole file is here. */
const CHUNK = 1 << 20;
/** Drawn pages are kept as pictures up to this much; beyond it the ones farthest from the reader are dropped. */
const MAX_CACHE_BYTES = 150 * 1024 * 1024;
/**
 * Only this many pages each side of the reader exist on screen; the rest of the book is empty space of the right height.
 * A 600-page book built whole makes iPhones stop painting and then kill the tab.
 */
const SHOWN_AROUND = 4;
/** Space between pages in scroll mode (matches .bk-scroll in books.css). */
const GAP = 12;
/** Phones and tablets have far less memory than laptops. */
const isHandheld = () => window.matchMedia("(pointer: coarse)").matches;

type PageImage = { url: string; bytes: number; ratio: number; key: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One piece of the file. A busy server or a dropped connection is waited out and tried again, so a book never ends up
 * with a hole in it. Only a refusal that will not change (signed out, not shared, deleted) is given up on.
 */
async function fetchPiece(
  url: string,
  headers: Record<string, string> | undefined,
  begin: number,
  end: number,
  stopped: () => boolean,
) {
  for (let attempt = 0; !stopped(); attempt++) {
    let wait = Math.min(8000, 500 * 2 ** attempt);
    try {
      const r = await fetch(url, {
        headers: { ...headers, Range: `bytes=${begin}-${end - 1}` },
        credentials: "include",
      });
      if (r.ok) {
        const total = Number(r.headers.get("Content-Range")?.split("/")[1]) || 0;
        return { data: new Uint8Array(await r.arrayBuffer()), total, partial: r.status === 206 };
      }
      if ([401, 403, 404].includes(r.status)) throw Object.assign(new Error("refused"), { final: true });
      wait = Math.max(wait, Math.min(30, Number(r.headers.get("Retry-After")) || 0) * 1000);
    } catch (e: any) {
      if (e?.final) throw e;
    }
    await sleep(wait);
  }
  throw new Error("closed");
}

/** Draws one page into a picture. The picture stays when the page leaves the screen, so scrolling never shows blanks. */
async function drawPage(
  doc: any,
  num: number,
  width: number,
  zoom: number,
  setTask: (t: any) => void,
): Promise<Omit<PageImage, "key">> {
  const pg = await doc.getPage(num);
  const base = pg.getViewport({ scale: 1 });
  const vp = pg.getViewport({ scale: (width / base.width) * zoom });
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const limit = isHandheld() ? MAX_CANVAS_PIXELS / 3 : MAX_CANVAS_PIXELS;
  const pixels = vp.width * vp.height * dpr * dpr;
  if (pixels > limit) dpr *= Math.sqrt(limit / pixels);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(vp.width * dpr));
  canvas.height = Math.max(1, Math.floor(vp.height * dpr));
  const task = pg.render({
    canvas,
    canvasContext: canvas.getContext("2d"),
    viewport: vp,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
  });
  setTask(task);
  await task.promise;
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.88));
  // Free the canvas and the decoded scans at once: phones have little room for them.
  canvas.width = 0;
  canvas.height = 0;
  pg.cleanup();
  if (!blob) throw new Error("page failed");
  return { url: URL.createObjectURL(blob), bytes: blob.size, ratio: vp.height / vp.width };
}

/** One page on screen: its picture (or a placeholder while it is being drawn) and the reader's own marks. */
function PageView({
  num,
  image,
  width,
  ratio,
  failed,
  onRetry,
  onBroken,
  marks,
  tool,
  color,
  onMarks,
}: {
  num: number;
  image?: PageImage;
  width: number;
  ratio: number;
  failed: boolean;
  onRetry: () => void;
  onBroken?: () => void;
  marks?: Mark[];
  tool: Tool;
  color: string;
  onMarks?: (page: number, items: Mark[]) => void;
}) {
  const shape = image?.ratio ?? ratio;
  return (
    <div data-page={num} className="bk-spage">
      <div className="bk-pagewrap" style={{ width, height: Math.round(width * shape) }}>
        {image && !(failed && onBroken) ? (
          // eslint-disable-next-line @next/next/no-img-element -- drawn in the browser from the PDF
          <img
            className="bk-pageimg"
            src={image.url}
            alt={`Page ${num}`}
            draggable={false}
            decoding="async"
            onError={onBroken}
          />
        ) : (
          <div className="bk-ph">{failed ? "" : `Loading page ${num}…`}</div>
        )}
        {onMarks && (
          <AnnotLayer
            marks={marks ?? []}
            ratio={shape}
            tool={tool}
            color={color}
            onChange={(items) => onMarks(num, items)}
          />
        )}
      </div>
      {failed && (onBroken || !image) && (
        <button className="bk-retry" onClick={onRetry}>
          Page {num} could not be drawn. Tap to try again.
        </button>
      )}
    </div>
  );
}

/** Full-screen PDF reader (pdf.js). Reports the visible page so the app can remember where the student stopped. */
export default function PdfViewer({
  labels,
  title,
  pictures,
  load,
  src,
  headers,
  annotations,
  initialPage,
  onPage,
  onClose,
  track,
}: Props) {
  const usage = useUsage("book", track?.id ?? 0, track?.token ?? "", !!track);
  const docRef = useRef<any>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(Math.max(1, initialPage));
  const [pageText, setPageText] = useState(String(Math.max(1, initialPage)));
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [marks, setMarks] = useState<Record<number, Mark[]>>({});
  const [annotOpen, setAnnotOpen] = useState(false);
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[1]);
  const saveTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const pending = useRef<Record<number, Mark[]>>({});
  const undoStack = useRef<Record<number, Mark[][]>>({});
  const [error, setError] = useState("");
  const [mode, setMode] = useState<Mode>("page");
  const images = useRef(new Map<number, PageImage>());
  const failed = useRef(new Set<number>());
  const ratios = useRef(new Map<number, number>());
  const current = useRef(page);
  current.current = page;
  const [, setDrawn] = useState(0);
  const [tries, setTries] = useState(0);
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
    if (pictures) {
      const count = pictures.ratios.length;
      setRatio(pictures.ratios[0] ?? 1.3);
      pictures.ratios.forEach((r, i) => ratios.current.set(i + 1, r));
      setTotal(count);
      setPage((p) => Math.min(Math.max(p, 1), count));
      setLoading(false);
      return;
    }
    let cancelled = false;
    const stopped = () => cancelled;
    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        let source: any;
        if (src) {
          const first = await fetchPiece(src, headers, 0, CHUNK, stopped);
          if (first.partial && first.total > first.data.length) {
            const range = new pdfjs.PDFDataRangeTransport(first.total, first.data);
            range.requestDataRange = (begin: number, end: number) => {
              fetchPiece(src, headers, begin, end, stopped)
                .then((piece) => {
                  if (!cancelled) range.onDataRange(begin, piece.data);
                })
                .catch(() => {
                  if (!cancelled) setError("Could not load the rest of this book. Please log in again.");
                });
            };
            // Books too big to hold in this device's memory are fetched only where the reader is.
            const whole = first.total <= (isHandheld() ? 80 : 400) * 1024 * 1024;
            source = { range, rangeChunkSize: CHUNK, disableStream: true, disableAutoFetch: !whole };
          } else source = { data: first.data };
        } else source = { data: await load() };
        const doc = await pdfjs.getDocument({ ...source, ...PDF_ASSETS }).promise;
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
    const cache = images.current;
    return () => {
      cancelled = true;
      closeDoc(docRef.current);
      docRef.current = null;
      cache.forEach((i) => URL.revokeObjectURL(i.url));
      cache.clear();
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

  // Draws every page of the book in the background, starting with the ones closest to the reader.
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || !width || !total) return;
    const key = `${width}:${zoom}`;
    const busy = new Set<number>();
    const tasks = new Set<any>();
    let cancelled = false;
    failed.current.clear();
    // A laptop draws the whole book; a phone only the pages around the reader.
    const ahead = isHandheld() ? 10 : total;
    // Pages ahead count as closer than pages behind.
    const distance = (n: number) => (n >= current.current ? n - current.current : (current.current - n) * 2);
    const pick = () => {
      let best = 0;
      for (let n = Math.max(1, current.current - ahead); n <= Math.min(total, current.current + ahead); n++) {
        if (busy.has(n) || failed.current.has(n) || images.current.get(n)?.key === key) continue;
        if (!best || distance(n) < distance(best)) best = n;
      }
      return best;
    };
    /** Makes room when a very long book fills the cache. False when the new page is the farthest of all. */
    const fits = (next: number) => {
      let used = 0;
      images.current.forEach((i) => (used += i.bytes));
      while (used > (isHandheld() ? MAX_CACHE_BYTES / 3 : MAX_CACHE_BYTES)) {
        let far = 0;
        images.current.forEach((_, n) => {
          if (!far || distance(n) > distance(far)) far = n;
        });
        if (distance(far) <= distance(next)) return false;
        const gone = images.current.get(far)!;
        URL.revokeObjectURL(gone.url);
        images.current.delete(far);
        used -= gone.bytes;
      }
      return true;
    };
    const work = async () => {
      while (!cancelled) {
        const n = pick();
        if (!n || !fits(n)) {
          await sleep(500);
          continue;
        }
        busy.add(n);
        for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
          let task: any;
          try {
            const drawn = await drawPage(doc, n, width, zoom, (t) => tasks.add((task = t)));
            if (cancelled) URL.revokeObjectURL(drawn.url);
            else {
              const old = images.current.get(n);
              images.current.set(n, { ...drawn, key });
              ratios.current.set(n, drawn.ratio);
              setDrawn((v) => v + 1);
              // The old picture is freed only after the new one has replaced it on screen.
              if (old) setTimeout(() => URL.revokeObjectURL(old.url), 1000);
            }
            break;
          } catch {
            if (cancelled) break;
            if (attempt === 2) {
              failed.current.add(n);
              setDrawn((v) => v + 1);
            } else await sleep(400 * (attempt + 1));
          } finally {
            tasks.delete(task);
          }
        }
        busy.delete(n);
      }
    };
    void work();
    void work();
    return () => {
      cancelled = true;
      tasks.forEach((t) => t.cancel());
    };
  }, [zoom, width, total, tries]);

  useEffect(() => {
    if (total) {
      onPage(page, total);
      setPageText(String(page));
      if (mode === "page") stageRef.current?.scrollTo({ top: 0 });
    }
  }, [page, total]); // eslint-disable-line react-hooks/exhaustive-deps
  const pageWidth = Math.round(width * zoom);
  // The sharper picture only when the screen can really show the difference.
  const size = typeof window !== "undefined" && pageWidth * (window.devicePixelRatio || 1) > 1300 ? "l" : "s";
  const slot = (n: number) => Math.round(pageWidth * (ratios.current.get(n) ?? ratio)) + GAP;
  /** Height of pages from..to (with the space after each), without them having to exist. */
  const span = (from: number, to: number) => {
    let h = 0;
    for (let n = from; n <= to; n++) h += slot(n);
    return h;
  };
  const scrollTo = (p: number) => stageRef.current?.scrollTo({ top: span(1, p - 1) });
  // Entering continuous mode: jump to the page you were on.
  useEffect(() => {
    if (mode === "scroll" && total) requestAnimationFrame(() => scrollTo(page));
  }, [mode, total, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const el = stageRef.current;
    if (mode !== "scroll" || !el || !total) return;
    let cur = 1;
    let bottom = slot(1);
    while (cur < total && bottom <= el.scrollTop + 48) bottom += slot(++cur);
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

  useEffect(() => {
    if (total > 0) usage.page(page, total);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- usage is a stable-enough handle
  }, [page, total]);
  // Pinch with two fingers (or ctrl + wheel on a trackpad) zooms, also while annotating, when one finger draws.
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const [pinch, setPinch] = useState(1);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const snap = (z: number) => Math.min(3, Math.max(0.5, Math.round(z * 4) / 4));
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    let start = 0,
      live = 1;
    const ts = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        start = gap(e.touches);
        live = 1;
      }
    };
    const tm = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !start) return;
      e.preventDefault();
      live = Math.min(3, Math.max(0.5, zoomRef.current * (gap(e.touches) / start))) / zoomRef.current;
      setPinch(live);
    };
    const te = (e: TouchEvent) => {
      if (!start || e.touches.length >= 2) return;
      start = 0;
      const next = snap(zoomRef.current * live);
      setPinch(1);
      if (next !== zoomRef.current) setZoom(next);
    };
    let wheelTimer: ReturnType<typeof setTimeout> | undefined,
      wheel = 1;
    const wh = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      wheel = Math.min(3 / zoomRef.current, Math.max(0.5 / zoomRef.current, wheel * Math.exp(-e.deltaY * 0.01)));
      setPinch(wheel);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        const next = snap(zoomRef.current * wheel);
        wheel = 1;
        setPinch(1);
        if (next !== zoomRef.current) setZoom(next);
      }, 160);
    };
    el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchmove", tm, { passive: false });
    el.addEventListener("touchend", te);
    el.addEventListener("touchcancel", te);
    el.addEventListener("wheel", wh, { passive: false });
    return () => {
      el.removeEventListener("touchstart", ts);
      el.removeEventListener("touchmove", tm);
      el.removeEventListener("touchend", te);
      el.removeEventListener("touchcancel", te);
      el.removeEventListener("wheel", wh);
      clearTimeout(wheelTimer);
    };
  }, [total, width]);

  const first = mode === "page" ? page : Math.max(1, page - SHOWN_AROUND);
  const last = mode === "page" ? page : Math.min(total, page + SHOWN_AROUND);
  return (
    <div className={`bk-viewer${labels ? " lr-reader" : ""}`}>
      <header className="bk-bar">
        <button className="bk-icon" onClick={onClose} aria-label={labels?.back ?? "Back to books"}>
          ←
        </button>
        <strong className="bk-title" title={title}>
          {title}
        </strong>
        <div className="bk-zoom">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
            aria-label={labels?.zoomOut ?? "Zoom out"}
            disabled={zoom <= 0.5}
          >
            −
          </button>
          <button onClick={() => setZoom(1)} aria-label={labels?.fit ?? "Fit width"} className="fit">
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            aria-label={labels?.zoomIn ?? "Zoom in"}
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
            {labels?.annotate ?? "✎ Annotate"}
          </button>
        )}
        <div className="bk-mode" role="group" aria-label={labels?.style ?? "Reading style"}>
          <button
            className={mode === "page" ? "on" : ""}
            onClick={() => chooseMode("page")}
            aria-pressed={mode === "page"}
          >
            {labels?.pages ?? "Pages"}
          </button>
          <button
            className={mode === "scroll" ? "on" : ""}
            onClick={() => chooseMode("scroll")}
            aria-pressed={mode === "scroll"}
          >
            {labels?.scroll ?? "Scroll"}
          </button>
        </div>
      </header>
      {labels && total > 0 && (
        <div
          className="lr-rprog"
          role="progressbar"
          aria-label={labels.progress.replace("{p}", String(page)).replace("{t}", String(total))}
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={page}
        >
          <i style={{ width: `${Math.max(1, Math.round((page / total) * 100))}%` }} />
        </div>
      )}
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
      <div className="bk-stage" ref={stageRef} onScroll={onScroll}>
        {loading && <div className="bk-status">{labels?.opening ?? "Opening book…"}</div>}
        {error && <div className="bk-status err">{error}</div>}
        {total > 0 && width > 0 && (
          <div
            className="bk-scroll"
            style={pinch !== 1 ? { transform: `scale(${pinch})`, transformOrigin: "50% 0" } : undefined}
          >
            {mode === "scroll" && first > 1 && <div style={{ flex: "none", height: span(1, first - 1) - GAP }} />}
            {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((n) => (
              <PageView
                key={n}
                num={n}
                image={
                  pictures
                    ? { url: pictures.url(n, size), bytes: 0, ratio: pictures.ratios[n - 1], key: size }
                    : images.current.get(n)
                }
                width={pageWidth}
                ratio={ratios.current.get(n) ?? ratio}
                failed={failed.current.has(n)}
                onRetry={() => {
                  failed.current.delete(n);
                  setTries((v) => v + 1);
                }}
                onBroken={
                  pictures
                    ? () => {
                        failed.current.add(n);
                        setDrawn((v) => v + 1);
                      }
                    : undefined
                }
                marks={marks[n]}
                tool={annotOpen ? tool : "hand"}
                color={color}
                onMarks={annotations ? changeMarks : undefined}
              />
            ))}
            {mode === "scroll" && last < total && <div style={{ flex: "none", height: span(last + 1, total) - GAP }} />}
          </div>
        )}
      </div>
      <footer className="bk-pager">
        <button onClick={() => go(page - 1)} disabled={page <= 1}>
          {labels?.prev ?? "‹ Previous"}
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
            {labels?.page ?? "Page"}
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
          {labels?.next ?? "Next ›"}
        </button>
      </footer>
    </div>
  );
}
