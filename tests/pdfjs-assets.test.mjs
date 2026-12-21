import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

// Scanned books use JBIG2 / JPEG 2000 images. If the decoders are not served next to the app, those pages are drawn
// white. The reader points pdf.js at /pdfjs/..., and `npm install` copies the files there (scripts/copy-pdfjs.mjs).
test("the reader's pdf.js decoder, font and cmap paths exist", () => {
  const viewer = readFileSync("app/books/PdfViewer.tsx", "utf8");
  for (const key of ["wasmUrl", "cMapUrl", "standardFontDataUrl", "iccUrl"]) {
    const url = viewer.match(new RegExp(`${key}: "(/pdfjs/[^"]+)"`))?.[1];
    assert.ok(url, `${key} is set in PdfViewer.tsx`);
    assert.ok(existsSync(`public${url}`), `public${url} exists`);
  }
  for (const file of ["jbig2.wasm", "openjpeg.wasm", "qcms_bg.wasm"]) {
    assert.ok(existsSync(`public/pdfjs/wasm/${file}`), `${file} is copied`);
  }
});
