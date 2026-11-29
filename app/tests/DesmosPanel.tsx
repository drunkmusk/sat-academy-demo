"use client";
import { useEffect, useRef, useState } from "react";
import FloatingPanel from "./FloatingPanel";
import { DESMOS_API_KEY } from "../config";

declare global {
  interface Window {
    Desmos?: any;
  }
}
let loader: Promise<any> | null = null;
function loadDesmos(): Promise<any> {
  if (window.Desmos) return Promise.resolve(window.Desmos);
  if (!DESMOS_API_KEY)
    return Promise.reject(
      new Error(
        "The graphing calculator needs a Desmos API key, and this demo ships without one. Set NEXT_PUBLIC_DESMOS_API_KEY (see README) to enable it.",
      ),
    );
  if (!loader)
    loader = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = `https://www.desmos.com/api/v1.11/calculator.js?apiKey=${DESMOS_API_KEY}`;
      s.async = true;
      s.onload = () => resolve(window.Desmos);
      s.onerror = () => {
        loader = null;
        s.remove();
        reject(new Error("Could not load the Desmos calculator. Check your internet connection."));
      };
      document.head.appendChild(s);
    });
  return loader;
}

/** Desmos graphing calculator in a draggable window. The instance lives as long as the test player, so work survives question changes. */
export default function DesmosPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const calc = useRef<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || calc.current || !host.current) return;
    let cancelled = false;
    loadDesmos()
      .then((D) => {
        if (cancelled || !host.current || calc.current) return;
        calc.current = D.GraphingCalculator(host.current, {
          keypad: true,
          expressions: true,
          settingsMenu: false,
          zoomButtons: true,
          expressionsTopbar: true,
          border: false,
        });
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [open]);
  useEffect(() => {
    if (!host.current) return;
    const ro = new ResizeObserver(() => calc.current?.resize());
    ro.observe(host.current);
    return () => ro.disconnect();
  }, []);
  useEffect(
    () => () => {
      calc.current?.destroy();
      calc.current = null;
    },
    [],
  );
  return (
    <FloatingPanel
      title="Calculator"
      open={open}
      onClose={onClose}
      initial={(() => {
        const W = typeof window === "undefined" ? 1200 : window.innerWidth,
          H = typeof window === "undefined" ? 800 : window.innerHeight;
        const tall = W >= 700 && H > W * 1.1;
        /* iPad held upright: question on top, calculator underneath */ return tall
          ? { x: 8, y: Math.round(H * 0.4), w: 520, h: Math.round(H * 0.56) }
          : { x: Math.max(16, W - 560), y: 96, w: 520, h: 560 };
      })()}
      className="bb-calc"
    >
      {error ? <p className="bb-float-error">{error}</p> : <div ref={host} className="bb-desmos-host" />}
    </FloatingPanel>
  );
}
