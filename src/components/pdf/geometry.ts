// Conversions between screen coordinates and page points for a rendered page,
// accounting for zoom and the viewer's extra rotation.
import type { PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import type { Rect } from "../../lib/links";

export interface PageGeometry {
  page: number;
  /** Page size in points as normally displayed. */
  w: number;
  h: number;
  /** Extra rotation applied by the viewer (0, 90, 180, 270). */
  r: number;
  /** CSS pixels per point. */
  s: number;
  el: HTMLElement;
  toBase: (clientX: number, clientY: number) => [number, number];
  toClient: (x: number, y: number) => [number, number];
  rectToClient: (rect: Rect) => DOMRect;
}

interface PageViewLike {
  div: HTMLElement;
  pdfPage?: { getViewport: (o: { scale: number }) => { width: number; height: number } } | null;
}

export function pageGeometry(viewer: PDFViewer, page: number): PageGeometry | null {
  const pv = viewer.getPageView(page - 1) as unknown as PageViewLike | undefined;
  if (!pv?.div || !pv.pdfPage) return null;
  const vp = pv.pdfPage.getViewport({ scale: 1 });
  return makeGeometry(pv.div, page, vp.width, vp.height, viewer.pagesRotation || 0);
}

export function makeGeometry(el: HTMLElement, page: number, w: number, h: number, r: number): PageGeometry {
  const rot = ((r % 360) + 360) % 360;
  const box = () => el.getBoundingClientRect();
  const scaleOf = (b: DOMRect) => b.width / (rot % 180 === 0 ? w : h) || 1;
  const toBase = (cx: number, cy: number): [number, number] => {
    const b = box();
    const s = scaleOf(b);
    const X = (cx - b.left) / s;
    const Y = (cy - b.top) / s;
    switch (rot) {
      case 90:
        return [Y, h - X];
      case 180:
        return [w - X, h - Y];
      case 270:
        return [w - Y, X];
      default:
        return [X, Y];
    }
  };
  const toClient = (x: number, y: number): [number, number] => {
    const b = box();
    const s = scaleOf(b);
    let X: number;
    let Y: number;
    switch (rot) {
      case 90:
        [X, Y] = [h - y, x];
        break;
      case 180:
        [X, Y] = [w - x, h - y];
        break;
      case 270:
        [X, Y] = [y, w - x];
        break;
      default:
        [X, Y] = [x, y];
    }
    return [b.left + X * s, b.top + Y * s];
  };
  const rectToClient = (rect: Rect) => {
    const [x1, y1] = toClient(rect.x, rect.y);
    const [x2, y2] = toClient(rect.x + rect.w, rect.y + rect.h);
    return new DOMRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
  };
  return { page, w, h, r: rot, s: scaleOf(box()), el, toBase, toClient, rectToClient };
}

/** CSS transform that maps page points to the rotated, zoomed page box. */
export function worldTransform(w: number, h: number, r: number, s: number): string {
  switch (((r % 360) + 360) % 360) {
    case 90:
      return `translate(${h * s}px, 0) rotate(90deg) scale(${s})`;
    case 180:
      return `translate(${w * s}px, ${h * s}px) rotate(180deg) scale(${s})`;
    case 270:
      return `translate(0, ${w * s}px) rotate(270deg) scale(${s})`;
    default:
      return `scale(${s})`;
  }
}

/** Splits the current text selection into page-space rectangles, grouped by page. */
export function selectionRects(viewer: PDFViewer, container: HTMLElement): { page: number; rects: Rect[]; text: string }[] {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return [];
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return [];
  const pages = Array.from(container.querySelectorAll<HTMLElement>(".page[data-page-number]"));
  const byPage = new Map<number, Rect[]>();
  const lineHeights: number[] = [];
  const clientRects = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
  for (const cr of clientRects) lineHeights.push(cr.height);
  lineHeights.sort((a, b) => a - b);
  const median = lineHeights[Math.floor(lineHeights.length / 2)] ?? 0;
  for (const cr of clientRects) {
    if (median && cr.height > median * 2.6) continue; // skips PDF.js's invisible end-of-content box
    const cx = cr.left + cr.width / 2;
    const cy = cr.top + cr.height / 2;
    const pageEl = pages.find((p) => {
      const b = p.getBoundingClientRect();
      return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
    });
    if (!pageEl) continue;
    const page = Number(pageEl.dataset.pageNumber);
    const g = pageGeometry(viewer, page);
    if (!g) continue;
    const [x1, y1] = g.toBase(cr.left, cr.top);
    const [x2, y2] = g.toBase(cr.right, cr.bottom);
    const rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    if (rect.w > g.w * 0.98 && rect.h > g.h * 0.5) continue;
    const list = byPage.get(page) ?? [];
    list.push(rect);
    byPage.set(page, list);
  }
  const text = sel.toString();
  return [...byPage.entries()].map(([page, rects]) => ({ page, rects: mergeLineRects(rects), text }));
}

/** Joins rectangles on the same line that touch or overlap. */
function mergeLineRects(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Rect[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last.y + last.h / 2 - (r.y + r.h / 2)) < Math.min(last.h, r.h) * 0.5;
    if (last && sameLine && r.x <= last.x + last.w + 2) {
      const x2 = Math.max(last.x + last.w, r.x + r.w);
      const y1 = Math.min(last.y, r.y);
      const y2 = Math.max(last.y + last.h, r.y + r.h);
      last.x = Math.min(last.x, r.x);
      last.w = x2 - last.x;
      last.y = y1;
      last.h = y2 - y1;
    } else out.push({ ...r });
  }
  return out;
}
