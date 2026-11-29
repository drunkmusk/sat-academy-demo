"use client";
import { useEffect, useRef, useState } from "react";
import { DESMOS_API_KEY } from "../config";

declare global {
  interface Window {
    Desmos?: any;
  }
}
let loader: Promise<any> | null = null;
export function loadDesmos(): Promise<any> {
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

/** Desmos graphing calculator. Its expressions survive being moved between the dock and a floating window via `saved`. */
export default function DesmosHost({ saved }: { saved: { current: any } }) {
  const host = useRef<HTMLDivElement>(null),
    calc = useRef<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    loadDesmos()
      .then((D) => {
        if (cancelled || !host.current) return;
        calc.current = D.GraphingCalculator(host.current, {
          keypad: true,
          expressions: true,
          settingsMenu: false,
          zoomButtons: true,
          expressionsTopbar: true,
          border: false,
        });
        if (saved.current) calc.current.setState(saved.current);
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      if (calc.current) {
        saved.current = calc.current.getState();
        calc.current.destroy();
        calc.current = null;
      }
    };
  }, [saved]);
  useEffect(() => {
    if (!host.current) return;
    const ro = new ResizeObserver(() => calc.current?.resize());
    ro.observe(host.current);
    return () => ro.disconnect();
  }, []);
  return error ? <p className="bb-float-error">{error}</p> : <div ref={host} className="bb-desmos-host" />;
}
