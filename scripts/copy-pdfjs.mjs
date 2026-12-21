// Copies what pdf.js needs at runtime next to the app (run on every install, so it always matches the installed version):
// the page worker, plus the image decoders (JPEG 2000 / JBIG2 for scanned books), character maps, fonts and colour profiles.
// Without the decoders, scanned book pages are drawn white.
import { cpSync, copyFileSync, mkdirSync, rmSync } from "node:fs";

const from = "node_modules/pdfjs-dist";
copyFileSync(`${from}/legacy/build/pdf.worker.min.mjs`, "public/pdf.worker.min.mjs");
rmSync("public/pdfjs", { recursive: true, force: true });
mkdirSync("public/pdfjs", { recursive: true });
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"])
  cpSync(`${from}/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
