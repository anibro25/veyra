// Permanent redaction. Every page that has redaction marks is re-rendered as an image
// with the marked areas painted black, so the original text, vector content and form
// data on that page are gone from the output. Document metadata is stripped as well.
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import type { PDFDocumentProxy } from "./pdf";
import { renderRegion } from "./pdf";
import { loadPdfLib, stripMetadata } from "./pdfops";
import type { MarkupAnnotation } from "./annotations/model";
import { canvasToBlob } from "./annotations/render";

export async function applyRedactions(
  bytes: Uint8Array,
  jsDoc: PDFDocumentProxy,
  marks: MarkupAnnotation[],
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const doc = await loadPdfLib(bytes);
  // Form values live in the document's field list, not on the page, so forms are flattened
  // (or removed if that fails) before redacted pages are replaced.
  try {
    doc.getForm().flatten({ updateFieldAppearances: true });
  } catch {
    doc.catalog.delete(PDFName.of("AcroForm"));
  }
  // Embedded files and document JavaScript can carry hidden copies of content.
  const names = doc.catalog.lookupMaybe(PDFName.of("Names"), PDFDict);
  names?.delete(PDFName.of("EmbeddedFiles"));
  names?.delete(PDFName.of("JavaScript"));
  doc.catalog.delete(PDFName.of("OpenAction"));
  const pages = [...new Set(marks.map((m) => m.page))].sort((a, b) => a - b);
  const DPI_SCALE = 2.5; // about 180 dpi: readable, reasonably small
  let done = 0;
  for (const pageNumber of pages) {
    const canvas = await renderRegion(jsDoc, pageNumber, null, DPI_SCALE);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000000";
    for (const m of marks.filter((x) => x.page === pageNumber)) {
      for (const r of m.rects) {
        ctx.fillRect(
          Math.floor(r.x * DPI_SCALE) - 1,
          Math.floor(r.y * DPI_SCALE) - 1,
          Math.ceil(r.w * DPI_SCALE) + 2,
          Math.ceil(r.h * DPI_SCALE) + 2,
        );
      }
    }
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    const jpg = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const w = canvas.width / DPI_SCALE;
    const h = canvas.height / DPI_SCALE;
    canvas.width = 0;
    canvas.height = 0;
    const index = pageNumber - 1;
    doc.removePage(index);
    const page = doc.insertPage(index, [w, h]);
    page.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
    onProgress?.(++done, pages.length);
  }
  stripMetadata(doc);
  return await doc.save();
}

export async function stripDocumentMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  stripMetadata(doc);
  return await doc.save();
}
