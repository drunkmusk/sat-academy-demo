"use client";
import { useEffect } from "react";
import "./segment-slide.css";

// Every one-of-several switch drawn as a tray: the highlight slides between its buttons instead of jumping.
const TRAYS =
  ".gl-lang, .language-switch, .px-seg, .ac-seg, .pay-seg, .sd-seg, .ov-seg, .bk-mode, .at-tabs, .fin-tabs, .pp-tabs, .pp-status";
const ON = ':scope > :is(.on, .selected, [aria-pressed="true"], [aria-selected="true"], [aria-current="true"])';

/** Mounted once. Measures the chosen button of each switch; segment-slide.css draws and moves the highlight. */
export default function SegmentSlide() {
  useEffect(() => {
    let frame = 0;
    const seen = new Set<HTMLElement>();
    const place = (tray: HTMLElement) => {
      const on = tray.querySelector<HTMLElement>(ON);
      if (!on || !on.offsetWidth) {
        delete tray.dataset.seg;
        return;
      }
      // "set" puts the highlight in place without motion, so it never flies in from the corner
      if (!tray.dataset.seg) {
        tray.dataset.seg = "set";
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (tray.dataset.seg) tray.dataset.seg = "slide";
          }),
        );
      }
      // offsets are measured from the tray, which data-seg has just made the positioning parent
      const before = parseFloat(tray.style.getPropertyValue("--seg-x"));
      if (on.offsetLeft !== before) tray.dataset.segDir = on.offsetLeft < before ? "back" : "fwd";
      tray.style.setProperty("--seg-x", `${on.offsetLeft}px`);
      tray.style.setProperty("--seg-y", `${on.offsetTop}px`);
      tray.style.setProperty("--seg-r", `${tray.clientWidth - on.offsetLeft - on.offsetWidth}px`);
      tray.style.setProperty("--seg-h", `${on.offsetHeight}px`);
    };
    const sizes = new ResizeObserver((entries) => entries.forEach((e) => place(e.target as HTMLElement)));
    const sync = () => {
      frame = 0;
      for (const tray of seen)
        if (!tray.isConnected) {
          sizes.unobserve(tray);
          seen.delete(tray);
        }
      document.querySelectorAll<HTMLElement>(TRAYS).forEach((tray) => {
        if (!seen.has(tray)) {
          seen.add(tray);
          sizes.observe(tray);
        }
        place(tray);
      });
    };
    const later = () => {
      frame ||= requestAnimationFrame(sync);
    };
    const changes = new MutationObserver(later);
    changes.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "aria-pressed", "aria-selected", "aria-current"],
    });
    sync();
    void document.fonts?.ready.then(later);
    return () => {
      changes.disconnect();
      sizes.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
