// Small cache of documents and rendered snippets for link previews and canvas cards,
// kept separate from the readers so previews never disturb an open document.
import { loadPdf, renderRegion, type PDFDocumentProxy } from "./pdf";
import { session } from "./docs";
import type { LinkTarget } from "./links";
import { canvasToBlob } from "./annotations/render";

const MAX_DOCS = 4;
const MAX_IMAGES = 80;

const docs = new Map<string, Promise<PDFDocumentProxy>>();
const images = new Map<string, Promise<string>>();

export function previewDoc(path: string): Promise<PDFDocumentProxy> {
  const key = `${path.toLowerCase()}#${session(path).version}`;
  let p = docs.get(key);
  if (!p) {
    p = loadPdf(path, session(path).password, session(path).bytes);
    docs.set(key, p);
    p.catch(() => docs.delete(key));
    while (docs.size > MAX_DOCS) {
      const [oldKey, old] = docs.entries().next().value as [string, Promise<PDFDocumentProxy>];
      docs.delete(oldKey);
      old.then((d) => d.loadingTask.destroy()).catch(() => undefined);
    }
  }
  return p;
}

/** Renders a link target (page or area) to an object URL, cached. */
export function targetImage(target: LinkTarget, cssWidth: number): Promise<string> {
  const r = target.rect;
  const key = `${target.file.toLowerCase()}|${session(target.file).version}|${target.page}|${r ? [r.x, r.y, r.w, r.h].join(",") : "page"}|${cssWidth}`;
  let p = images.get(key);
  if (!p) {
    p = (async () => {
      const doc = await previewDoc(target.file);
      const page = Math.min(Math.max(1, target.page), doc.numPages);
      let rect = null;
      if (r) {
        const pad = 10;
        rect = { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
      }
      const vp = (await doc.getPage(page)).getViewport({ scale: 1 });
      const wPts = rect ? rect.w : vp.width;
      const scale = Math.min(4, (cssWidth * Math.min(window.devicePixelRatio || 1, 2)) / wPts);
      if (rect) {
        rect.x = Math.max(0, rect.x);
        rect.y = Math.max(0, rect.y);
        rect.w = Math.min(rect.w, vp.width - rect.x);
        rect.h = Math.min(rect.h, vp.height - rect.y);
      }
      const canvas = await renderRegion(doc, page, rect, scale);
      const blob = await canvasToBlob(canvas, "image/jpeg", 0.88);
      canvas.width = 0;
      canvas.height = 0;
      return URL.createObjectURL(blob);
    })();
    images.set(key, p);
    p.catch(() => images.delete(key));
    while (images.size > MAX_IMAGES) {
      const [oldKey, old] = images.entries().next().value as [string, Promise<string>];
      images.delete(oldKey);
      old.then((u) => URL.revokeObjectURL(u)).catch(() => undefined);
    }
  }
  return p;
}
