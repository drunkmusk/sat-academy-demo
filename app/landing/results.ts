/** Made-up sample score cards for the demo. The names, scores and dates are invented; nothing here is real data. */
export type Evidence = { id: string; math: number; total: number; date: string; alias: string };

export const EVIDENCE: Evidence[] = [
  { id: "s01", math: 800, total: 1540, date: "2026-12-05", alias: "Student A" },
  { id: "s02", math: 790, total: 1480, date: "2026-10-03", alias: "Student B" },
  { id: "s03", math: 780, total: 1450, date: "2026-11-07", alias: "Student C" },
  { id: "s04", math: 770, total: 1420, date: "2026-03-14", alias: "Student D" },
  { id: "s05", math: 760, total: 1390, date: "2026-10-03", alias: "Student E" },
  { id: "s06", math: 750, total: 1360, date: "2026-11-07", alias: "Student F" },
  { id: "s07", math: 740, total: 1330, date: "2026-12-05", alias: "Student G" },
  { id: "s08", math: 730, total: 1300, date: "2026-03-14", alias: "Student H" },
  { id: "s09", math: 720, total: 1280, date: "2026-10-03", alias: "Student I" },
  { id: "s10", math: 710, total: 1250, date: "2026-11-07", alias: "Student J" },
  { id: "s11", math: 700, total: 1230, date: "2026-12-05", alias: "Student K" },
  { id: "s12", math: 690, total: 1200, date: "2026-03-14", alias: "Student L" },
];

const dateText = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** A 4:5 score card drawn as SVG, so the demo needs no image files. */
function card(e: Evidence, big: boolean) {
  const w = 1728;
  const h = 2160;
  const bar = (x: number, y: number, len: number, fill: string) =>
    `<rect x="${x}" y="${y}" width="${len}" height="26" rx="13" fill="${fill}"/>`;
  const pct = (e.math - 200) / 600;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${big ? w : 640}" height="${big ? h : 800}">
<rect width="${w}" height="${h}" fill="#f6f1e4"/>
<rect x="96" y="96" width="${w - 192}" height="${h - 192}" rx="64" fill="#ffffff" stroke="#e1d8c0" stroke-width="6"/>
<rect x="96" y="96" width="${w - 192}" height="360" rx="64" fill="#24352f"/>
<rect x="96" y="380" width="${w - 192}" height="76" fill="#24352f"/>
<text x="200" y="262" font-family="Georgia,serif" font-size="92" fill="#f6f1e4">Sample score report</text>
<text x="200" y="352" font-family="Arial,sans-serif" font-size="52" fill="#d7b46b" letter-spacing="6">SAMPLE PREP DEMO</text>
<text x="200" y="620" font-family="Arial,sans-serif" font-size="56" fill="#6b6b60">${e.alias}</text>
<text x="200" y="700" font-family="Arial,sans-serif" font-size="46" fill="#6b6b60">${dateText(e.date)}</text>
<text x="200" y="1010" font-family="Georgia,serif" font-size="300" font-weight="700" fill="#24352f">${e.math}</text>
<text x="200" y="1110" font-family="Arial,sans-serif" font-size="56" fill="#6b6b60">SAT Math · out of 800</text>
${bar(200, 1180, w - 400, "#ece6d4")}${bar(200, 1180, Math.round((w - 400) * pct), "#c19a4a")}
<text x="200" y="1420" font-family="Georgia,serif" font-size="200" font-weight="700" fill="#24352f">${e.total}</text>
<text x="200" y="1510" font-family="Arial,sans-serif" font-size="56" fill="#6b6b60">Total · out of 1600</text>
${bar(200, 1580, w - 400, "#ece6d4")}${bar(200, 1580, Math.round((w - 400) * ((e.total - 400) / 1200)), "#24352f")}
<text x="200" y="1900" font-family="Arial,sans-serif" font-size="44" fill="#9a9482">Made-up sample data for the demo.</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const evidenceSrc = (e: Evidence) => card(e, true);
export const evidenceThumb = (e: Evidence) => card(e, false);
/** Every card is 4:5 */
export const EVIDENCE_SIZE = { width: 1728, height: 2160, thumbWidth: 640, thumbHeight: 800 };
