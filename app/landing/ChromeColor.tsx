"use client";
import { useEffect } from "react";

/** The home page opens on a dark hero, so the browser's own bar (the strip behind the clock on iPhone Safari) is tinted dark
 *  while it is shown, then put back for the rest of the app. */
export default function ChromeColor({ color = "#1f2928" }: { color?: string }) {
  useEffect(() => {
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    const created =
      metas.length === 0
        ? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }))
        : null;
    const all = created ? [created] : metas;
    const before = all.map((m) => m.content);
    all.forEach((m) => (m.content = color));
    return () => {
      all.forEach((m, i) => (m.content = before[i]));
      created?.remove();
    };
  }, [color]);
  return null;
}
