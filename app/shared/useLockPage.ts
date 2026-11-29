"use client";
import { useEffect } from "react";

/**
 * While a full-screen player (practice test, question practice) is open, the page behind it must not scroll:
 * on iPad and iPhone the background otherwise moves under the player, the header looks blurred or doubled and
 * the layout "jumps". The scroll position is restored when the player closes.
 */
export function useLockPage(active = true) {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement,
      body = document.body,
      y = window.scrollY;
    const prev = {
      htmlOverflow: html.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      bodyOverscroll: body.style.overscrollBehavior,
    };
    html.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.width = "100%";
    body.style.overscrollBehavior = "none";
    return () => {
      html.style.overflow = prev.htmlOverflow;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.width = prev.bodyWidth;
      body.style.overscrollBehavior = prev.bodyOverscroll;
      window.scrollTo(0, y);
    };
  }, [active]);
}
