// Annotation data model. Coordinates are PDF points measured from the top-left
// corner of the page as it is normally displayed (its own /Rotate applied).
import { getStroke } from "perfect-freehand";
import type { Rect } from "../links";
import { uid } from "../types";

export type ToolId =
  | "select"
  | "hand"
  | "highlight"
  | "underline"
  | "strike"
  | "squiggly"
  | "pen"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "note"
  | "snip"
  | "redact"
  | "place";

export const MARKUP_TOOLS: ToolId[] = ["highlight", "underline", "strike", "squiggly"];
export const DRAW_TOOLS: ToolId[] = ["pen", "highlighter", "eraser", "lasso", "rect", "ellipse", "line", "arrow", "text", "note", "snip", "redact", "place"];

interface Base {
  id: string;
  page: number;
  color: string;
  opacity: number;
  created: number;
  updated: number;
  note?: string;
}

export interface MarkupAnnotation extends Base {
  type: "highlight" | "underline" | "strike" | "squiggly" | "redact";
  rects: Rect[];
  text?: string;
}

export interface InkAnnotation extends Base {
  type: "ink";
  /** [x, y, pressure] */
  points: number[][];
  width: number;
  highlighter?: boolean;
}

export interface ShapeAnnotation extends Base {
  type: "rect" | "ellipse" | "line" | "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  fill?: string | null;
}

export interface TextAnnotation extends Base {
  type: "text";
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fontSize: number;
  bold?: boolean;
  background?: string | null;
}

export interface NoteAnnotation extends Base {
  type: "note";
  x: number;
  y: number;
  text: string;
}

export interface ImageAnnotation extends Base {
  type: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
  signature?: boolean;
}

export type Annotation =
  | MarkupAnnotation
  | InkAnnotation
  | ShapeAnnotation
  | TextAnnotation
  | NoteAnnotation
  | ImageAnnotation;

export type AnnotationType = Annotation["type"];

export const TYPE_LABELS: Record<AnnotationType, string> = {
  highlight: "Highlight",
  underline: "Underline",
  strike: "Strikethrough",
  squiggly: "Squiggly",
  redact: "Redaction mark",
  ink: "Drawing",
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  text: "Text",
  note: "Note",
  image: "Image",
};

export const isMarkup = (a: Annotation): a is MarkupAnnotation =>
  a.type === "highlight" || a.type === "underline" || a.type === "strike" || a.type === "squiggly" || a.type === "redact";

/** Markups follow the text they mark, so they cannot be moved or resized. */
export const isMovable = (a: Annotation) => !isMarkup(a);

export function newId() {
  return uid("a");
}

export function stamp<T extends Annotation>(a: T): T {
  return { ...a, updated: Date.now() };
}

// ---------------------------------------------------------------- geometry

export function normRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function unionRects(rects: Rect[]): Rect {
  if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function bbox(a: Annotation): Rect {
  switch (a.type) {
    case "highlight":
    case "underline":
    case "strike":
    case "squiggly":
    case "redact":
      return unionRects(a.rects);
    case "ink": {
      const pad = a.width / 2;
      const r = unionRects(a.points.map(([x, y]) => ({ x, y, w: 0, h: 0 })));
      return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
    }
    case "rect":
    case "ellipse":
    case "line":
    case "arrow": {
      const pad = a.width / 2 + (a.type === "arrow" ? a.width * 2 : 0);
      const r = normRect(a.x1, a.y1, a.x2, a.y2);
      return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
    }
    case "text":
    case "image":
      return { x: a.x, y: a.y, w: a.w, h: a.h };
    case "note":
      return { x: a.x, y: a.y, w: 20, h: 20 };
  }
}

export function translate(a: Annotation, dx: number, dy: number): Annotation {
  switch (a.type) {
    case "highlight":
    case "underline":
    case "strike":
    case "squiggly":
    case "redact":
      return { ...a, rects: a.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
    case "ink":
      return { ...a, points: a.points.map(([x, y, p]) => [x + dx, y + dy, p ?? 0.5]) };
    case "rect":
    case "ellipse":
    case "line":
    case "arrow":
      return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
    case "text":
    case "image":
    case "note":
      return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

/** Maps an annotation from one bounding box to another (used for resizing a selection). */
export function transformBox(a: Annotation, from: Rect, to: Rect): Annotation {
  const sx = from.w > 0.01 ? to.w / from.w : 1;
  const sy = from.h > 0.01 ? to.h / from.h : 1;
  const mx = (x: number) => to.x + (x - from.x) * sx;
  const my = (y: number) => to.y + (y - from.y) * sy;
  switch (a.type) {
    case "ink":
      return { ...a, points: a.points.map(([x, y, p]) => [mx(x), my(y), p ?? 0.5]) };
    case "rect":
    case "ellipse":
    case "line":
    case "arrow":
      return { ...a, x1: mx(a.x1), y1: my(a.y1), x2: mx(a.x2), y2: my(a.y2) };
    case "text":
      return { ...a, x: mx(a.x), y: my(a.y), w: Math.max(12, a.w * sx), h: Math.max(10, a.h * sy) };
    case "image":
      return { ...a, x: mx(a.x), y: my(a.y), w: Math.max(4, a.w * sx), h: Math.max(4, a.h * sy) };
    case "note":
      return { ...a, x: mx(a.x), y: my(a.y) };
    default:
      return a;
  }
}

/** Rotates page-space geometry when the page itself is rotated by `delta` degrees clockwise. */
export function rotateOnPage(a: Annotation, delta: number, w: number, h: number): Annotation {
  const turns = (((delta / 90) % 4) + 4) % 4;
  let out = a;
  let cw = w;
  let ch = h;
  for (let i = 0; i < turns; i++) {
    const hh = ch;
    const pt = (x: number, y: number): [number, number] => [hh - y, x];
    const rect = (r: Rect): Rect => {
      const [x1, y1] = pt(r.x, r.y);
      const [x2, y2] = pt(r.x + r.w, r.y + r.h);
      return normRect(x1, y1, x2, y2);
    };
    const cur: Annotation = out;
    switch (cur.type) {
      case "highlight":
      case "underline":
      case "strike":
      case "squiggly":
      case "redact":
        out = { ...cur, rects: cur.rects.map(rect) };
        break;
      case "ink":
        out = { ...cur, points: cur.points.map(([x, y, p]) => [...pt(x, y), p ?? 0.5]) };
        break;
      case "rect":
      case "ellipse":
      case "line":
      case "arrow": {
        const [x1, y1] = pt(cur.x1, cur.y1);
        const [x2, y2] = pt(cur.x2, cur.y2);
        out = { ...cur, x1, y1, x2, y2 };
        break;
      }
      case "text":
      case "image": {
        const r = rect({ x: cur.x, y: cur.y, w: cur.w, h: cur.h });
        out = { ...cur, x: r.x, y: r.y, w: cur.type === "text" ? cur.w : r.w, h: cur.type === "text" ? cur.h : r.h };
        break;
      }
      case "note": {
        const [x, y] = pt(cur.x + 10, cur.y + 10);
        out = { ...cur, x: x - 10, y: y - 10 };
        break;
      }
    }
    [cw, ch] = [ch, cw];
  }
  return out;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

const inRect = (x: number, y: number, r: Rect, pad = 0) =>
  x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;

/** True if point (x, y) touches the annotation (tolerance in points). */
export function hitTest(a: Annotation, x: number, y: number, tol = 4): boolean {
  switch (a.type) {
    case "highlight":
    case "underline":
    case "strike":
    case "squiggly":
    case "redact":
      return a.rects.some((r) => inRect(x, y, r, 1));
    case "ink": {
      const t = tol + a.width / 2;
      for (let i = 1; i < a.points.length; i++) {
        const [ax, ay] = a.points[i - 1];
        const [bx, by] = a.points[i];
        if (distToSegment(x, y, ax, ay, bx, by) <= t) return true;
      }
      return a.points.length === 1 && Math.hypot(x - a.points[0][0], y - a.points[0][1]) <= t;
    }
    case "line":
    case "arrow":
      return distToSegment(x, y, a.x1, a.y1, a.x2, a.y2) <= tol + a.width / 2;
    case "rect":
    case "ellipse": {
      const r = normRect(a.x1, a.y1, a.x2, a.y2);
      if (a.fill) return inRect(x, y, r, tol);
      const t = tol + a.width / 2;
      if (a.type === "rect") return inRect(x, y, r, t) && !inRect(x, y, { x: r.x + t, y: r.y + t, w: r.w - 2 * t, h: r.h - 2 * t });
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const rx = r.w / 2 || 1;
      const ry = r.h / 2 || 1;
      const d = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
      return Math.abs(d - 1) * Math.min(rx, ry) <= t;
    }
    default:
      return inRect(x, y, bbox(a), tol);
  }
}

export function pointInPolygon(x: number, y: number, poly: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

/** Lasso selection: most of the annotation (or its centre) must be inside the loop. */
export function inLasso(a: Annotation, poly: number[][]): boolean {
  if (poly.length < 3) return false;
  let samples: number[][];
  if (a.type === "ink") samples = a.points.filter((_, i) => i % Math.max(1, Math.floor(a.points.length / 24)) === 0);
  else {
    const r = bbox(a);
    samples = [
      [r.x, r.y],
      [r.x + r.w, r.y],
      [r.x, r.y + r.h],
      [r.x + r.w, r.y + r.h],
      [r.x + r.w / 2, r.y + r.h / 2],
    ];
  }
  const inside = samples.filter(([x, y]) => pointInPolygon(x, y, poly)).length;
  return inside / samples.length >= 0.6;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// ---------------------------------------------------------------- ink paths

function svgPathFromStroke(points: number[][]): string {
  if (points.length < 2) return "";
  const d = points.reduce(
    (acc: Array<string | number>, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ["M", points[0][0], points[0][1], "Q"],
  );
  d.push("Z");
  return d.map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)).join(" ");
}

/** Outline polygon of a pen stroke (variable width from pressure). */
export function inkOutline(a: InkAnnotation, smoothing = 0.5, usePressure = true): number[][] {
  const realPressure = usePressure && a.points.some((p) => p[2] !== undefined && p[2] !== 0.5);
  return getStroke(a.points, {
    size: a.width,
    thinning: usePressure ? 0.55 : 0,
    smoothing: 0.35 + smoothing * 0.5,
    streamline: 0.2 + smoothing * 0.5,
    simulatePressure: usePressure && !realPressure,
    last: true,
  });
}

export function inkPath(a: InkAnnotation, smoothing = 0.5, usePressure = true): string {
  if (a.highlighter) {
    return a.points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  }
  return svgPathFromStroke(inkOutline(a, smoothing, usePressure));
}

export function arrowHead(x1: number, y1: number, x2: number, y2: number, width: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(8, width * 4);
  const a1 = angle + Math.PI - 0.45;
  const a2 = angle + Math.PI + 0.45;
  return `M${x2 + Math.cos(a1) * len} ${y2 + Math.sin(a1) * len} L${x2} ${y2} L${x2 + Math.cos(a2) * len} ${y2 + Math.sin(a2) * len}`;
}

export function squigglePath(r: Rect): string {
  const amp = Math.max(1, r.h * 0.08);
  const step = Math.max(2, amp * 2);
  const y = r.y + r.h - amp;
  let d = `M${r.x} ${y}`;
  for (let x = r.x, up = true; x < r.x + r.w; x += step, up = !up) d += ` L${Math.min(x + step, r.x + r.w)} ${up ? y - amp : y + amp}`;
  return d;
}

/** Human-readable one-line summary for lists and exports. */
export function describe(a: Annotation): string {
  if (isMarkup(a) && a.text) return a.text;
  if (a.type === "text") return a.text || "Empty text box";
  if (a.type === "note") return a.text || "Empty note";
  if (a.type === "image") return a.signature ? "Signature" : "Image";
  if (a.note) return a.note;
  return TYPE_LABELS[a.type];
}
