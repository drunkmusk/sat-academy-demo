"use client";
import { useEffect, useRef } from "react";

/** Set while WE call history.back() to remove our own entry, so other listeners ignore that popstate. */
let ownBack = false;
export const isOwnBack = () => {
  const v = ownBack;
  ownBack = false;
  return v;
};

/**
 * Makes the browser/phone Back button close a full-screen screen (a test, a practice session, a book) instead of
 * leaving the site. The screen adds one history entry while it is open. Back from the browser calls `onBack`;
 * closing it with its own button removes the entry again.
 */
export function useBackLayer(onBack: () => void) {
  const cb = useRef(onBack);
  cb.current = onBack;
  useEffect(() => {
    let pushed = false,
      done = false;
    // Delayed one tick so React's development double-mount does not leave a stray entry behind.
    const t = setTimeout(() => {
      history.pushState({ ...(history.state || {}), __layer: true }, "", location.href);
      pushed = true;
    }, 0);
    const onPop = () => {
      if (!pushed || done || isOwnBack()) return;
      done = true;
      cb.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      clearTimeout(t);
      window.removeEventListener("popstate", onPop);
      if (pushed && !done && history.state && history.state.__layer) {
        done = true;
        ownBack = true;
        history.back();
      }
    };
  }, []);
}
