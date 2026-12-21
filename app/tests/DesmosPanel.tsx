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
  // Docked on the left by default, like the question bank; phones always get the floating window, also when they are
  // turned sideways: the space between header and footer is then too short for a calculator.
  const [floating, setFloating] = useState(false);
  const [share, setShare] = useState(0.46);
  const [area, setArea] = useState({ top: 0, bottom: 0, screen: 0, height: 0 });
  const canDock = area.screen > 700 && area.height >= 360;
  const docked = !floating && canDock;
  const width = Math.round(Math.max(320, area.screen * share));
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
  // The dock fills the space between the test header and footer, and pushes the question to the right.
  useEffect(() => {
    if (!open) return;
    const main = document.querySelector<HTMLElement>(".bb-main");
    if (!main) return;
    const measure = () => {
      const r = main.getBoundingClientRect();
      setArea({
        top: r.top,
        bottom: Math.max(0, window.innerHeight - r.bottom),
        screen: window.innerWidth,
        height: r.height,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(main);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [open]);
  useEffect(() => {
    const main = document.querySelector<HTMLElement>(".bb-main");
    if (!main || !open || !docked) return;
    main.style.marginLeft = `${width}px`;
    return () => {
      main.style.marginLeft = "";
    };
  }, [open, docked, width]);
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
      dock={
        docked
          ? {
              top: area.top,
              bottom: area.bottom,
              width,
              onResize: (w) => setShare(Math.min(0.7, Math.max(0.25, w / area.screen))),
            }
          : undefined
      }
      actions={
        canDock && (
          <button className="bb-float-mode" onClick={() => setFloating(!floating)}>
            {floating ? "Dock left" : "Pop out"}
          </button>
        )
      }
    >
      {error ? <p className="bb-float-error">{error}</p> : <div ref={host} className="bb-desmos-host" />}
    </FloatingPanel>
  );
}
