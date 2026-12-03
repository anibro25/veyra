// Copies PDF.js runtime assets (CMaps, standard fonts, WASM decoders, ICC profiles)
// into public/pdfjs so they are bundled with the app and never fetched remotely.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("pdfjs-dist/package.json"));
const out = join(process.cwd(), "public", "pdfjs");
mkdirSync(out, { recursive: true });

for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  const src = join(root, dir);
  if (existsSync(src)) {
    cpSync(src, join(out, dir), { recursive: true });
  } else {
    console.warn(`pdfjs-dist has no ${dir}/ folder, skipping`);
  }
}
console.log("PDF.js assets copied to public/pdfjs");
