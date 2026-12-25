"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EVIDENCE, EVIDENCE_SIZE, evidenceSrc, evidenceThumb } from "./results";

/** The strings the tiles and the viewer need. Passed down from the localized copy so this component has no language logic. */
export type EvidenceCopy = {
  title: string;
  carousel: string;
  pause: string;
  play: string;
  skip: string;
  scoreName: string;
  outOf: string;
  open: string;
  viewer: {
    title: string;
    math: string;
    total: string;
    source: string;
    alt: string;
    close: string;
    prev: string;
    next: string;
    missing: string;
    loading: string;
  };
};

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

/** Highest Math score first, then highest total, so the strip opens with the best results. */
const LIST = [...EVIDENCE].sort((a, b) => b.math - a.math || b.total - a.total);

/** Endless horizontal drift. The track holds the list twice; when the first copy has scrolled out the position wraps back by one
 *  copy's width, which looks identical, so there is no end. Touch, drag, wheel and keyboard scrolling all still work, hovering or
 *  focusing pauses it, and people who asked for reduced motion get a plain swipeable strip. */
function useMarquee(ref: React.RefObject<HTMLDivElement | null>, paused: React.RefObject<boolean>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = 0;
    let pos = el.scrollLeft;
    let hold = 0; // timestamp until which the user is in charge
    const half = () => el.scrollWidth / 2;
    const pause = () => (hold = performance.now() + 2500);
    const hover = (e: Event) => {
      if ((e as PointerEvent).pointerType === "mouse") hold = Infinity;
    };
    const leave = () => (hold = performance.now() + 800);
    const focus = () => {
      if (el.querySelector(":focus-visible")) hold = Infinity; // keyboard users keep control; a tapped tile does not freeze it
    };
    const tick = (now: number) => {
      const dt = Math.min(now - last, 64);
      last = now;
      const w = half();
      if (w > 0) {
        if (now >= hold && !reduce.matches && !paused.current) {
          pos += dt * 0.035; // about 35 px per second
          if (pos >= w) pos -= w;
          el.scrollLeft = pos;
        } else {
          pos = el.scrollLeft;
          if (pos >= w) el.scrollLeft = pos -= w;
          else if (pos <= 0) el.scrollLeft = pos = w;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (!document.hidden) {
        last = performance.now();
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(tick);
      } else cancelAnimationFrame(raf);
    };
    el.scrollLeft = 1;
    pos = 1;
    start();
    el.addEventListener("pointerdown", pause);
    el.addEventListener("touchstart", pause, { passive: true });
    el.addEventListener("wheel", pause, { passive: true });
    el.addEventListener("keydown", pause);
    el.addEventListener("pointerenter", hover);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", leave);
    document.addEventListener("visibilitychange", start);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointerdown", pause);
      el.removeEventListener("touchstart", pause);
      el.removeEventListener("wheel", pause);
      el.removeEventListener("keydown", pause);
      el.removeEventListener("pointerenter", hover);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", leave);
      document.removeEventListener("visibilitychange", start);
    };
  }, [ref, paused]);
}

/** The score tiles plus an accessible viewer for the original report excerpts behind them.
 *  The viewer is a native modal <dialog>: focus is trapped, Escape closes it and focus returns to the tile that opened it. */
export default function ResultsEvidence({ copy }: { copy: EvidenceCopy }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [currentId, setCurrentId] = useState<string>(LIST[0].id);
  const [failed, setFailed] = useState<Record<string, boolean>>({});

  const list = LIST;
  const index = Math.max(
    0,
    list.findIndex((e) => e.id === currentId),
  );
  const current = list[index];
  const v = copy.viewer;

  const show = useCallback((id: string, from: HTMLElement | null) => {
    opener.current = from;
    setCurrentId(id);
    setOpen(true);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      document.documentElement.style.overflow = "hidden";
    }
    if (!open && d.open) d.close();
  }, [open]);

  const closed = useCallback(() => {
    document.documentElement.style.overflow = "";
    setOpen(false);
    // showModal() already restores focus; this is the fallback for browsers that do not
    const el = opener.current;
    if (el && document.contains(el)) el.focus();
  }, []);

  useEffect(() => () => void (document.documentElement.style.overflow = ""), []);

  const strip = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useMarquee(strip, pausedRef);
  const nudge = (d: number) => {
    const el = strip.current;
    if (!el) return;
    el.dispatchEvent(new Event("wheel")); // takes control for a moment so the drift does not fight the scroll
    const half = el.scrollWidth / 2;
    let to = el.scrollLeft + d * 480;
    if (to < 0) {
      el.scrollLeft += half;
      to += half;
    }
    el.scrollTo({ left: to, behavior: "smooth" });
  };

  const step = (d: number) => setCurrentId(list[(index + d + list.length) % list.length].id);

  /* Full-size reports are large: show the small version at once (it is already cached), fade the sharp one in when it has
   * arrived, and fetch the neighbours quietly so the arrows feel instant. */
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const markReady = useCallback((id: string) => setReady((r) => (r[id] ? r : { ...r, [id]: true })), []);
  useEffect(() => {
    if (!open) return;
    for (const d of [1, -1]) new Image().src = evidenceSrc(list[(index + d + list.length) % list.length]);
  }, [open, index, list]);

  return (
    <>
      <div className="gl-mq-bar">
        <a className="gl-mq-skip" href="#method">
          {copy.skip}
        </a>
        <button
          type="button"
          className="gl-mq-pause"
          aria-label={paused ? copy.play : copy.pause}
          title={paused ? copy.play : copy.pause}
          onClick={() => setPaused((p) => !p)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="currentColor">
            {paused ? <path d="M8 5v14l11-7z" /> : <path d="M7 5h4v14H7zM13 5h4v14h-4z" />}
          </svg>
        </button>
      </div>
      <div className="gl-marquee" role="region" aria-label={copy.carousel}>
        <button type="button" className="gl-mq-arrow prev" aria-label={copy.viewer.prev} onClick={() => nudge(-1)}>
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            aria-hidden
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <button type="button" className="gl-mq-arrow next" aria-label={copy.viewer.next} onClick={() => nudge(1)}>
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            aria-hidden
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
        <div className="gl-marquee-track" ref={strip}>
          {[0, 1].map((copyNo) => (
            <ul key={copyNo} className="gl-marquee-set" aria-hidden={copyNo ? true : undefined}>
              {LIST.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    tabIndex={copyNo ? -1 : 0}
                    onClick={(ev) => show(e.id, ev.currentTarget)}
                    aria-label={fill(copy.viewer.alt, { math: e.math, total: e.total })}
                  >
                    <span className="gl-mq-shot">
                      <img
                        src={evidenceThumb(e)}
                        width={EVIDENCE_SIZE.thumbWidth}
                        height={EVIDENCE_SIZE.thumbHeight}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onLoad={(ev) => ev.currentTarget.parentElement?.classList.add("in")}
                        ref={(el) => {
                          if (el?.complete && el.naturalWidth) el.parentElement?.classList.add("in");
                        }}
                      />
                    </span>
                    <span className="gl-mq-cap">
                      <b>{e.math}</b>
                      <small>
                        {copy.scoreName} · {copy.outOf}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      <dialog
        ref={dialog}
        className="gl-viewer"
        aria-labelledby="gl-viewer-title"
        onClose={closed}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            step(-1);
          }
        }}
      >
        {open && current && (
          <div className="gl-viewer-in">
            <button type="button" className="gl-viewer-x" onClick={() => dialog.current?.close()} aria-label={v.close}>
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                aria-hidden
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <div className="gl-viewer-img">
              {failed[current.id] ? (
                <p className="gl-viewer-miss" role="status">
                  {v.missing}
                </p>
              ) : (
                <>
                  {!ready[current.id] && (
                    <>
                      <img className="gl-viewer-ph" src={evidenceThumb(current)} alt="" aria-hidden draggable={false} />
                      <span className="gl-viewer-load" role="status">
                        <i aria-hidden />
                        <span className="gl-sr">{v.loading}</span>
                      </span>
                    </>
                  )}
                  <img
                    key={current.id}
                    ref={(el) => {
                      if (el?.complete && el.naturalWidth) markReady(current.id);
                    }}
                    className={ready[current.id] ? "is-ready" : undefined}
                    src={evidenceSrc(current)}
                    width={EVIDENCE_SIZE.width}
                    height={EVIDENCE_SIZE.height}
                    alt={fill(v.alt, { math: current.math, total: current.total })}
                    onLoad={() => markReady(current.id)}
                    onError={() => setFailed((f) => ({ ...f, [current.id]: true }))}
                  />
                </>
              )}
            </div>
            <div className="gl-viewer-info">
              <h3 id="gl-viewer-title">{v.title}</h3>
              <p className="gl-viewer-math" aria-live="polite">
                {fill(v.math, { math: current.math })}
              </p>
              <p className="gl-viewer-total">{fill(v.total, { total: current.total })}</p>
              <p className="gl-viewer-src">{v.source}</p>
              <div className="gl-viewer-nav">
                <button type="button" onClick={() => step(-1)} aria-label={v.prev}>
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    aria-hidden
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M15 5l-7 7 7 7" />
                  </svg>
                </button>
                <span aria-hidden>
                  {index + 1} / {list.length}
                </span>
                <button type="button" onClick={() => step(1)} aria-label={v.next}>
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    aria-hidden
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
