"use client";
import { useState, type ReactNode } from "react";
import FloatingPanel from "./FloatingPanel";

const INK = "#1f2a26";
const S = { fill: "none", stroke: INK, strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const D = { ...S, strokeDasharray: "4 3", strokeWidth: 1.2 } as const;
const T = ({
  x,
  y,
  a = "middle",
  s = 12.5,
  children,
}: {
  x: number;
  y: number;
  a?: "start" | "middle" | "end";
  s?: number;
  children: ReactNode;
}) => (
  <text
    x={x}
    y={y}
    textAnchor={a}
    fontSize={s}
    fontStyle="italic"
    fill={INK}
    fontFamily="Georgia,'Times New Roman',serif"
  >
    {children}
  </text>
);
/** Right-angle marker drawn inside the corner at (x, y). dx: +1 = corner is on the right of its legs, -1 = on the left. */
const Right = ({ x, y, dx }: { x: number; y: number; dx: 1 | -1 }) => (
  <polyline points={`${x - 7 * dx},${y} ${x - 7 * dx},${y - 7} ${x},${y - 7}`} {...S} strokeWidth={1.1} />
);
const Dot = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="1.8" fill={INK} />;
const Frac = ({ n, d }: { n: string; d: string }) => (
  <span className="fr">
    <i>{n}</i>
    <i>{d}</i>
  </span>
);

type Fig = { key: string; wide?: boolean; vb?: string; caption?: string; formula?: ReactNode[]; art: ReactNode };

const FIGS: Fig[] = [
  {
    key: "circle",
    formula: [<>A = πr²</>, <>C = 2πr</>],
    art: (
      <>
        <circle cx="70" cy="50" r="36" {...S} />
        <line x1="70" y1="50" x2="106" y2="50" {...S} />
        <Dot x={70} y={50} />
        <T x={90} y={44}>
          r
        </T>
      </>
    ),
  },
  {
    key: "rectangle",
    formula: [<>A = ℓw</>],
    art: (
      <>
        <rect x="22" y="26" width="96" height="50" {...S} />
        <T x={70} y={19}>
          ℓ
        </T>
        <T x={127} y={55}>
          w
        </T>
      </>
    ),
  },
  {
    key: "triangle",
    formula: [
      <>
        A = <Frac n="1" d="2" />
        bh
      </>,
    ],
    art: (
      <>
        <polygon points="70,12 24,84 116,84" {...S} />
        <line x1="70" y1="12" x2="70" y2="84" {...D} />
        <Right x={70} y={84} dx={1} />
        <T x={76} y={52} a="start">
          h
        </T>
        <T x={70} y={99}>
          b
        </T>
      </>
    ),
  },
  {
    key: "pythagorean",
    formula: [<>c² = a² + b²</>],
    art: (
      <>
        <polygon points="30,86 112,86 30,26" {...S} />
        <Right x={30} y={86} dx={-1} />
        <T x={22} y={60} a="end">
          b
        </T>
        <T x={71} y={100}>
          a
        </T>
        <T x={76} y={50} a="start">
          c
        </T>
      </>
    ),
  },
  {
    key: "special",
    wide: true,
    vb: "0 0 230 108",
    caption: "Special right triangles",
    art: (
      <>
        <polygon points="8,88 74,88 74,50" {...S} />
        <Right x={74} y={88} dx={1} />
        <T x={26} y={64} a="end">
          2x
        </T>
        <T x={83} y={72} a="start">
          x
        </T>
        <T x={41} y={101}>
          x√3
        </T>
        <T x={19} y={84} a="start" s={10.5}>
          30°
        </T>
        <T x={70} y={68} a="end" s={10.5}>
          60°
        </T>
        <polygon points="136,88 186,88 136,38" {...S} />
        <Right x={136} y={88} dx={-1} />
        <T x={127} y={66} a="end">
          s
        </T>
        <T x={161} y={101}>
          s
        </T>
        <T x={172} y={54} a="start">
          s√2
        </T>
        <T x={140} y={58} a="start" s={10.5}>
          45°
        </T>
        <T x={181} y={84} a="end" s={10.5}>
          45°
        </T>
      </>
    ),
  },
  {
    key: "prism",
    formula: [<>V = ℓwh</>],
    art: (
      <>
        <polygon points="22,42 82,42 82,86 22,86" {...S} />
        <polyline points="22,42 48,22 108,22 82,42" {...S} />
        <polyline points="108,22 108,66 82,86" {...S} />
        <T x={52} y={99}>
          ℓ
        </T>
        <T x={104} y={84} a="start">
          w
        </T>
        <T x={116} y={48} a="start">
          h
        </T>
      </>
    ),
  },
  {
    key: "cylinder",
    formula: [<>V = πr²h</>],
    art: (
      <>
        <ellipse cx="70" cy="22" rx="32" ry="9" {...S} />
        <line x1="38" y1="22" x2="38" y2="82" {...S} />
        <line x1="102" y1="22" x2="102" y2="82" {...S} />
        <path d="M38 82 A32 9 0 0 0 102 82" {...S} />
        <path d="M38 82 A32 9 0 0 1 102 82" {...D} />
        <line x1="70" y1="22" x2="102" y2="22" {...S} />
        <Dot x={70} y={22} />
        <T x={87} y={17}>
          r
        </T>
        <T x={110} y={56} a="start">
          h
        </T>
      </>
    ),
  },
  {
    key: "sphere",
    formula: [
      <>
        V = <Frac n="4" d="3" />
        πr³
      </>,
    ],
    art: (
      <>
        <circle cx="70" cy="50" r="36" {...S} />
        <path d="M34 50 A36 10 0 0 0 106 50" {...S} strokeWidth={1.1} />
        <path d="M34 50 A36 10 0 0 1 106 50" {...D} />
        <line x1="70" y1="50" x2="106" y2="50" {...S} />
        <Dot x={70} y={50} />
        <T x={89} y={45}>
          r
        </T>
      </>
    ),
  },
  {
    key: "cone",
    formula: [
      <>
        V = <Frac n="1" d="3" />
        πr²h
      </>,
    ],
    art: (
      <>
        <path d="M70 10 L36 76 M70 10 L104 76" {...S} />
        <path d="M36 76 A34 9 0 0 0 104 76" {...S} />
        <path d="M36 76 A34 9 0 0 1 104 76" {...D} />
        <line x1="70" y1="10" x2="70" y2="76" {...D} />
        <line x1="70" y1="76" x2="104" y2="76" {...D} />
        <Dot x={70} y={76} />
        <T x={76} y={46} a="start">
          h
        </T>
        <T x={88} y={71}>
          r
        </T>
      </>
    ),
  },
  {
    key: "pyramid",
    formula: [
      <>
        V = <Frac n="1" d="3" />
        ℓwh
      </>,
    ],
    art: (
      <>
        <polygon points="71,8 28,82 90,82" {...S} />
        <polyline points="71,8 114,66 90,82" {...S} />
        <polyline points="28,82 52,66 114,66" {...D} />
        <line x1="71" y1="8" x2="52" y2="66" {...D} />
        <line x1="71" y1="8" x2="71" y2="74" {...D} />
        <Right x={71} y={74} dx={1} />
        <T x={77} y={44} a="start">
          h
        </T>
        <T x={59} y={97}>
          ℓ
        </T>
        <T x={110} y={84} a="start">
          w
        </T>
      </>
    ),
  },
];

/** The Digital SAT math reference sheet (formulas and figures drawn for this site). */
export function ReferenceSheet() {
  const [zoom, setZoom] = useState(1.2);
  return (
    <div className="bb-ref-wrap" style={{ fontSize: `${14 * zoom}px` }}>
      <div className="bb-ref-zoom" role="group" aria-label="Zoom">
        <button
          onClick={() => setZoom((z) => Math.max(0.8, +(z - 0.2).toFixed(1)))}
          disabled={zoom <= 0.8}
          aria-label="Zoom out"
        >
          −
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button
          onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.2).toFixed(1)))}
          disabled={zoom >= 1.8}
          aria-label="Zoom in"
        >
          +
        </button>
      </div>
      <div className="bb-ref-grid">
        {FIGS.map((f) => (
          <figure className={`bb-ref-cell ${f.wide ? "wide" : ""}`} key={f.key}>
            <svg viewBox={f.vb ?? "0 0 150 108"} role="img" aria-label={f.caption ?? f.key}>
              {f.art}
            </svg>
            {f.formula && (
              <div className="bb-ref-formula">
                {f.formula.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
            {f.caption && <figcaption>{f.caption}</figcaption>}
          </figure>
        ))}
      </div>
      <ul className="bb-ref-notes">
        <li>The number of degrees of arc in a circle is 360.</li>
        <li>The number of radians of arc in a circle is 2π.</li>
        <li>The sum of the measures in degrees of the angles of a triangle is 180.</li>
      </ul>
    </div>
  );
}

/** Floating version of the reference sheet. */
export default function ReferencePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <FloatingPanel
      title="Reference"
      open={open}
      onClose={onClose}
      initial={(() => {
        const W = typeof window === "undefined" ? 1200 : window.innerWidth,
          H = typeof window === "undefined" ? 800 : window.innerHeight;
        return W >= 700 && H > W * 1.1
          ? { x: 8, y: Math.round(H * 0.34), w: 640, h: Math.round(H * 0.62) }
          : { x: 80, y: 96, w: 640, h: 640 };
      })()}
      className="bb-ref"
    >
      <ReferenceSheet />
    </FloatingPanel>
  );
}
