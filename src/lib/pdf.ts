// PDF.js setup. The legacy build is used because it bundles polyfills, so it runs
// on every WebView2 version shipped with Windows 10 and 11. All assets are local.
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { backend } from "./backend";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
// The PDF.js viewer component reads the core library from this global, so it must be
// set before pdf_viewer.mjs is evaluated (main.tsx imports this module first).
(globalThis as unknown as { pdfjsLib: typeof pdfjs }).pdfjsLib = pdfjs;

export { pdfjs };
export type { PDFDocumentProxy };

const assetUrl = (dir: string) => new URL(`/pdfjs/${dir}/`, window.location.href).href;

export class PasswordRequired extends Error {
  constructor(public incorrect: boolean) {
    super(incorrect ? "Incorrect password" : "Password required");
  }
}

/** Loads a PDF from disk. Throws PasswordRequired when a (correct) password is needed. */
export async function loadPdf(path: string, password?: string, bytes?: Uint8Array | null): Promise<PDFDocumentProxy> {
  // PDF.js takes ownership of the buffer, so in-memory copies are passed as a clone.
  const data = bytes ? bytes.slice() : new Uint8Array(await backend.readFile(path));
  const task = pdfjs.getDocument({
    data,
    password,
    cMapUrl: assetUrl("cmaps"),
    cMapPacked: true,
    standardFontDataUrl: assetUrl("standard_fonts"),
    wasmUrl: assetUrl("wasm"),
    iccUrl: assetUrl("iccs"),
    enableXfa: false,
  });
  try {
    return await task.promise;
  } catch (e) {
    const err = e as { name?: string; code?: number; message?: string };
    if (err?.name === "PasswordException") {
      throw new PasswordRequired(err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    }
    if (err?.name === "InvalidPDFException") {
      throw new Error("This file is damaged or is not a valid PDF.");
    }
    throw e;
  }
}

/** Renders one page to an off-screen canvas sized to `cssWidth`. */
async function renderToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  cssWidth: number,
  rotation = 0,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1, rotation: page.rotate + rotation });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({
    scale: (cssWidth / base.width) * ratio,
    rotation: page.rotate + rotation,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  try {
    await page.render({ canvas, viewport }).promise;
  } finally {
    releasePage(page);
  }
  return canvas;
}

/**
 * Frees the decoded images and fonts PDF.js keeps for a page after an off-screen render.
 * Without this, every thumbnail or capture of a long scanned PDF stays in memory until the
 * WebView runs out of it. PDF.js defers the cleanup while the viewer is still drawing the page.
 */
export function releasePage(page: { cleanup: () => boolean }) {
  try {
    page.cleanup();
  } catch {
    /* page already destroyed */
  }
}

/** Renders a page thumbnail and returns an object URL (caller must revoke it). */
export async function renderThumbnailUrl(
  doc: PDFDocumentProxy,
  pageNumber: number,
  cssWidth: number,
  rotation = 0,
): Promise<string> {
  const canvas = await renderToCanvas(doc, pageNumber, cssWidth, rotation);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.82),
  );
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("Thumbnail rendering failed");
  return URL.createObjectURL(blob);
}

/** Small cover image stored in the library for the home screen. */
export async function renderCoverDataUrl(doc: PDFDocumentProxy): Promise<string> {
  const canvas = await renderToCanvas(doc, 1, 180);
  const url = canvas.toDataURL("image/webp", 0.78);
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

/** Runs async jobs with bounded concurrency; newest requests go first. */
export class RenderQueue {
  private running = 0;
  private pending: Array<() => void> = [];
  constructor(private limit = 2) {}

  run<T>(job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.running++;
        job()
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.pending.pop()?.();
          });
      };
      if (this.running < this.limit) start();
      else this.pending.push(start);
    });
  }

  clear() {
    this.pending = [];
  }
}

export interface DocInfo {
  title: string | null;
  author: string | null;
  subject: string | null;
  keywords: string | null;
  creator: string | null;
  producer: string | null;
  created: Date | null;
  modified: Date | null;
  version: string | null;
  linearized: boolean;
  encrypted: boolean;
  hasSignatures: boolean;
  pageSize: string | null;
}

export async function readDocInfo(doc: PDFDocumentProxy): Promise<DocInfo> {
  const { info } = await doc.getMetadata().catch(() => ({ info: {} as Record<string, unknown> }));
  const i = (info ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof i[k] === "string" && (i[k] as string).trim() ? (i[k] as string).trim() : null);
  const date = (k: string) => {
    const v = str(k);
    return v ? pdfjs.PDFDateString.toDateObject(v) : null;
  };
  let pageSize: string | null = null;
  try {
    const page = await doc.getPage(1);
    const [x0, y0, x1, y1] = page.view;
    const wmm = Math.round(((x1 - x0) / 72) * 25.4);
    const hmm = Math.round(((y1 - y0) / 72) * 25.4);
    pageSize = `${wmm} × ${hmm} mm${paperName(wmm, hmm)}`;
  } catch {
    pageSize = null;
  }
  let hasSignatures = false;
  try {
    const fields = await doc.getFieldObjects();
    hasSignatures = !!fields && Object.values(fields).some((list) =>
      (list as Array<{ type?: string }>).some((f) => f.type === "signature"),
    );
  } catch {
    hasSignatures = false;
  }
  return {
    title: str("Title"),
    author: str("Author"),
    subject: str("Subject"),
    keywords: str("Keywords"),
    creator: str("Creator"),
    producer: str("Producer"),
    created: date("CreationDate"),
    modified: date("ModDate"),
    version: str("PDFFormatVersion"),
    linearized: i["IsLinearized"] === true,
    encrypted: i["EncryptFilterName"] != null,
    hasSignatures,
    pageSize,
  };
}

function paperName(w: number, h: number): string {
  const [a, b] = w < h ? [w, h] : [h, w];
  const near = (x: number, y: number) => Math.abs(a - x) <= 2 && Math.abs(b - y) <= 2;
  if (near(210, 297)) return " (A4)";
  if (near(297, 420)) return " (A3)";
  if (near(148, 210)) return " (A5)";
  if (near(216, 279)) return " (Letter)";
  if (near(216, 356)) return " (Legal)";
  return "";
}

/** Page size in points as normally displayed (with the page's own rotation). */
export async function basePageSize(doc: PDFDocumentProxy, pageNumber: number): Promise<{ w: number; h: number }> {
  const page = await doc.getPage(pageNumber);
  const vp = page.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height };
}

/**
 * Renders part of a page (rect in page points) to a canvas at `scale` device pixels per point.
 * Form field values are included.
 */
export async function renderRegion(
  doc: PDFDocumentProxy,
  pageNumber: number,
  rect: { x: number; y: number; w: number; h: number } | null,
  scale: number,
  background = "#ffffff",
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const r = rect ?? { x: 0, y: 0, w: viewport.width / scale, h: viewport.height / scale };
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(r.w * scale));
  canvas.height = Math.max(1, Math.round(r.h * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (ctx) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  try {
    await page.render({
      canvas,
      viewport,
      transform: [1, 0, 0, 1, -r.x * scale, -r.y * scale],
      annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE,
    }).promise;
  } finally {
    releasePage(page);
  }
  return canvas;
}
