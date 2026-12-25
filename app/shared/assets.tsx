"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_ORIGIN } from "../config";

const narrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 1100px)").matches;
/** On small screens the question and explanation art comes as a re-flowed, narrower image (the server falls back to the original). */
const variant = (path: string) => (narrow() && /\/asset\/(problem|explanation)$/.test(path) ? `${path}-m` : path);

/** Fetches protected question images once and caches them as object URLs. */
export function useAssets(token: string) {
  const cache = useRef(new Map<string, Promise<string>>());
  const get = useCallback(
    (raw: string) => {
      const path = variant(raw);
      let p = cache.current.get(path);
      if (!p) {
        p = fetch(API_ORIGIN + path, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => {
          if (!r.ok) throw new Error("asset");
          return URL.createObjectURL(await r.blob());
        });
        p.catch(() => cache.current.delete(path));
        cache.current.set(path, p);
      }
      return p;
    },
    [token],
  );
  const forget = useCallback((path: string) => {
    cache.current.delete(path);
  }, []);
  useEffect(
    () => () => {
      cache.current.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {}));
      cache.current.clear();
    },
    [],
  );
  return { get, forget };
}

export function Asset({
  path,
  get,
  alt,
  className,
  retry,
}: {
  path: string;
  get: (p: string) => Promise<string>;
  alt: string;
  className?: string;
  /** When given, the failed state offers a button to try again. */
  retry?: { fail: string; label: string };
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [big, setBig] = useState(false);
  const [wide, setWide] = useState(false),
    [cap, setCap] = useState(0);
  useEffect(() => {
    let live = true;
    setUrl("");
    setFailed(false);
    get(path)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [path, get, tick]);
  if (failed && retry)
    return (
      <div className="bb-asset-missing qc-retry" role="alert">
        <p>{retry.fail}</p>
        <button onClick={() => setTick((n) => n + 1)}>{retry.label}</button>
      </div>
    );
  if (failed) return <div className="bb-asset-missing">Could not load image</div>;
  if (!url) return <div className="bb-skeleton" aria-busy />;
  return (
    <>
      <img
        className={`${className ?? ""} ${wide ? "zoomable" : ""}`}
        src={url}
        alt={alt}
        style={cap ? { maxWidth: cap } : undefined}
        onLoad={(e) => {
          const w = e.currentTarget.naturalWidth;
          setWide(narrow() && /\/asset\/(problem|explanation)$/.test(path) && w > 800);
          /* re-flowed images are small (under 700px wide): on a tablet show them at about 1.2x so the text is readable but not blown up and blurry */ setCap(
            narrow() && /\/asset\/(problem|explanation)$/.test(path) && w <= 700 ? Math.round(w * 1.2) : 0,
          );
        }}
        onClick={() => wide && setBig(true)}
      />
      {big && (
        <div className="img-lightbox" onClick={() => setBig(false)} role="dialog" aria-label={`${alt} (enlarged)`}>
          <button aria-label="Close">×</button>
          <div>
            <img src={url} alt={alt} />
          </div>
        </div>
      )}
    </>
  );
}
