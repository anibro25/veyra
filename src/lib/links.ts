// veyra:// deep links to a page, an area of a page or a text selection.
// Example: veyra://open?file=C%3A%5CDocs%5Cpaper.pdf&page=5&rect=72.0,140.5,220.0,40.0&text=Consensus
// Coordinates are PDF points from the top-left of the page as normally displayed.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LinkTarget {
  file: string;
  page: number;
  rect?: Rect;
  text?: string;
}

const LINK_RE = /veyra:\/\/open\?[^\s)\]>"'`]+/g;

export function buildLink(t: LinkTarget): string {
  let url = `veyra://open?file=${encodeURIComponent(t.file)}&page=${Math.max(1, Math.round(t.page))}`;
  if (t.rect) {
    const r = t.rect;
    url += `&rect=${[r.x, r.y, r.w, r.h].map((n) => n.toFixed(1)).join(",")}`;
  }
  if (t.text) url += `&text=${encodeURIComponent(t.text.replace(/\s+/g, " ").trim().slice(0, 160))}`;
  return url;
}

export function parseLink(href: string): LinkTarget | null {
  if (!href.startsWith("veyra://")) return null;
  try {
    const url = new URL(href);
    const file = url.searchParams.get("file");
    if (!file) return null;
    const page = parseInt(url.searchParams.get("page") ?? "1", 10);
    const target: LinkTarget = { file, page: Number.isFinite(page) && page > 0 ? page : 1 };
    const rect = url.searchParams.get("rect")?.split(",").map(Number);
    if (rect && rect.length === 4 && rect.every(Number.isFinite)) {
      target.rect = { x: rect[0], y: rect[1], w: rect[2], h: rect[3] };
    }
    const text = url.searchParams.get("text");
    if (text) target.text = text;
    return target;
  } catch {
    return null;
  }
}

/** The substring every link to `file` contains (used to find backlinks). */
export function linkNeedle(file: string): string {
  return `file=${encodeURIComponent(file)}&`;
}

export function fileLabel(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? file;
  return name.replace(/\.pdf$/i, "");
}

export function formatLink(t: LinkTarget, format: "markdown" | "url", label?: string): string {
  const url = buildLink(t);
  if (format === "url") return url;
  const text = label ?? `${fileLabel(t.file)}, p. ${t.page}`;
  return `[${text.replace(/[[\]]/g, "")}](${url})`;
}

export function extractLinks(text: string): string[] {
  return text.match(LINK_RE) ?? [];
}

export function isVeyraLink(text: string): boolean {
  return /^veyra:\/\/open\?/.test(text.trim());
}
