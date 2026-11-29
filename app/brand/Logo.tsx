/** SAT Academy Demo logos (files in /public/brand). Dark backgrounds get a cream tile so the dark-green artwork stays legible. */
export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <img
      src="/brand/logo-mark.png"
      alt="SAT Academy Demo"
      className="logo-mark"
      style={{ height: size, width: "auto" }}
    />
  );
}

export default function Logo({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  const h = compact ? 32 : 42;
  return (
    <span className={`logo ${light ? "on-dark" : ""}`}>
      <img
        src="/brand/logo-horizontal.png"
        alt="SAT Academy Demo"
        className="logo-wide"
        style={{ height: h, width: "auto" }}
      />
      <img src="/brand/logo-mark.png" alt="" aria-hidden className="logo-sq" style={{ height: 30, width: "auto" }} />
    </span>
  );
}
