// Exports of the annotation layer: JSON, Obsidian-ready Markdown and a flattened PDF.
import { BlendMode, PDFDocument, PDFFont, StandardFonts, degrees, rgb } from "pdf-lib";
import type { PDFDocumentProxy } from "../pdf";
import { buildLink, formatLink } from "../links";
import { loadPdfLib } from "../pdfops";
import { inkOutline, normRect, type Annotation, TYPE_LABELS, isMarkup } from "./model";
import { wrapText } from "./render";

export function exportJson(file: string, title: string, anns: Annotation[]): string {
  return JSON.stringify(
    {
      format: "veyra-annotations",
      version: 1,
      file,
      title,
      exported: new Date().toISOString(),
      annotations: anns,
    },
    null,
    2,
  );
}

export function exportMarkdown(file: string, title: string, anns: Annotation[], linkFormat: "markdown" | "url"): string {
  const lines: string[] = [`# ${title}`, "", `Annotations exported from VEYRA on ${new Date().toLocaleDateString()}.`, ""];
  const pages = [...new Set(anns.map((a) => a.page))].sort((a, b) => a - b);
  for (const page of pages) {
    lines.push(`## Page ${page}`, "");
    for (const a of anns.filter((x) => x.page === page)) {
      const link = formatLink({ file, page, rect: undefined }, linkFormat, `p. ${page}`);
      let body: string;
      if (isMarkup(a)) {
        if (a.type === "redact") continue;
        const text = (a.text ?? "").replace(/\s+/g, " ").trim();
        body = a.type === "highlight" ? `==${text}==` : a.type === "strike" ? `~~${text}~~` : `*${text}*`;
        const rect = a.rects[0];
        const precise = buildLink({ file, page, rect, text: a.text });
        body += linkFormat === "markdown" ? ` ([p. ${page}](${precise}))` : ` (${precise})`;
      } else if (a.type === "text" || a.type === "note") {
        body = `${a.type === "note" ? "Note" : "Text"}: ${a.text.replace(/\n+/g, " ")} (${link})`;
      } else {
        body = `${TYPE_LABELS[a.type]} (${link})`;
      }
      lines.push(`- ${body}`);
      if (a.note?.trim()) lines.push(...a.note.trim().split("\n").map((l) => `  > ${l}`));
    }
    lines.push("");
  }
  return lines.join("\n");
}

function hexColor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Replaces characters the standard PDF fonts cannot encode. */
function safeText(font: PDFFont, text: string) {
  let out = "";
  for (const ch of text) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

async function embedDataUrl(doc: PDFDocument, src: string) {
  const res = await fetch(src);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return src.startsWith("data:image/jpeg") || src.startsWith("data:image/jpg") ? doc.embedJpg(bytes) : doc.embedPng(bytes);
}

/**
 * Draws annotations permanently into a copy of the document.
 * `jsDoc` provides the coordinate mapping from page points to PDF space.
 */
export async function flattenToPdf(
  bytes: Uint8Array,
  jsDoc: PDFDocumentProxy,
  anns: Annotation[],
  opts: { smoothing: number; pressure: boolean },
): Promise<Uint8Array> {
  const doc = await loadPdfLib(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  for (const pageNumber of [...new Set(anns.map((a) => a.page))]) {
    const page = pages[pageNumber - 1];
    if (!page) continue;
    const vp = (await jsDoc.getPage(pageNumber)).getViewport({ scale: 1 });
    const angle = page.getRotation().angle;
    const P = (x: number, y: number) => {
      const [px, py] = vp.convertToPdfPoint(x, y);
      return { x: px, y: py };
    };
    const R = (x: number, y: number, w: number, h: number) => {
      const a = P(x, y);
      const b = P(x + w, y + h);
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
    };
    const svgPath = (pts: number[][], close: boolean) =>
      pts.map(([x, y], i) => {
        const p = P(x, y);
        return `${i ? "L" : "M"}${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`;
      }).join(" ") + (close ? " Z" : "");

    for (const a of anns.filter((x) => x.page === pageNumber)) {
      const color = hexColor(a.color);
      switch (a.type) {
        case "highlight":
          for (const r of a.rects) page.drawRectangle({ ...R(r.x, r.y, r.w, r.h), color, opacity: a.opacity, blendMode: BlendMode.Multiply });
          break;
        case "underline":
        case "strike":
        case "squiggly":
          for (const r of a.rects) {
            const y = a.type === "strike" ? r.y + r.h * 0.55 : r.y + r.h * 0.94;
            page.drawLine({ start: P(r.x, y), end: P(r.x + r.w, y), thickness: Math.max(0.8, r.h * 0.07), color, opacity: a.opacity });
          }
          break;
        case "redact":
          break; // pending redaction marks are applied by the redaction tool, not exported
        case "ink":
          if (a.highlighter) {
            page.drawSvgPath(svgPath(a.points, false), {
              x: 0,
              y: 0,
              borderColor: color,
              borderWidth: a.width,
              borderOpacity: a.opacity,
              borderLineCap: 1,
              blendMode: BlendMode.Multiply,
            });
          } else {
            page.drawSvgPath(svgPath(inkOutline(a, opts.smoothing, opts.pressure), true), { x: 0, y: 0, color, opacity: a.opacity });
          }
          break;
        case "rect":
        case "ellipse": {
          const r = normRect(a.x1, a.y1, a.x2, a.y2);
          const box = R(r.x, r.y, r.w, r.h);
          const fill = a.fill ? hexColor(a.fill) : undefined;
          if (a.type === "rect") {
            page.drawRectangle({ ...box, borderColor: color, borderWidth: a.width, color: fill, opacity: a.opacity, borderOpacity: a.opacity });
          } else {
            page.drawEllipse({
              x: box.x + box.width / 2,
              y: box.y + box.height / 2,
              xScale: box.width / 2,
              yScale: box.height / 2,
              borderColor: color,
              borderWidth: a.width,
              color: fill,
              opacity: a.opacity,
              borderOpacity: a.opacity,
            });
          }
          break;
        }
        case "line":
        case "arrow": {
          page.drawLine({ start: P(a.x1, a.y1), end: P(a.x2, a.y2), thickness: a.width, color, opacity: a.opacity });
          if (a.type === "arrow") {
            const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
            const len = Math.max(8, a.width * 4);
            for (const d of [-0.45, 0.45]) {
              const end = P(a.x2 + Math.cos(ang + Math.PI + d) * len, a.y2 + Math.sin(ang + Math.PI + d) * len);
              page.drawLine({ start: P(a.x2, a.y2), end, thickness: a.width, color, opacity: a.opacity });
            }
          }
          break;
        }
        case "text": {
          if (a.background) page.drawRectangle({ ...R(a.x, a.y, a.w, a.h), color: hexColor(a.background), opacity: a.opacity });
          const f = a.bold ? bold : font;
          wrapText(a.text, a.w - 4, a.fontSize).forEach((line, i) => {
            const at = P(a.x + 2, a.y + 2 + a.fontSize * (0.82 + i * 1.25));
            page.drawText(safeText(f, line), { ...at, size: a.fontSize, font: f, color, opacity: a.opacity, rotate: degrees(angle) });
          });
          break;
        }
        case "note":
          page.drawRectangle({ ...R(a.x, a.y, 18, 16), color, borderColor: rgb(0.3, 0.3, 0.3), borderWidth: 0.6 });
          break;
        case "image": {
          const img = await embedDataUrl(doc, a.src);
          const at = P(a.x, a.y + a.h);
          page.drawImage(img, { ...at, width: a.w, height: a.h, opacity: a.opacity, rotate: degrees(angle) });
          break;
        }
      }
    }
  }
  return await doc.save();
}
