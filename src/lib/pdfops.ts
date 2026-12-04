// Real document modification with pdf-lib: page management, merging,
// images to PDF, template pages and metadata removal.
import { PDFDocument, PDFName, PDFPage, degrees, rgb } from "pdf-lib";

export type Template = "blank" | "lined" | "grid" | "dots" | "cornell";

export const TEMPLATE_LABELS: Record<Template, string> = {
  blank: "Blank",
  lined: "Lined",
  grid: "Grid",
  dots: "Dot grid",
  cornell: "Cornell notes",
};

/** One entry per page of the result: an existing page index or a new template page. */
export type PagePlanItem = { src: number; rotate?: number } | { template: Template; size: [number, number] };

export class EncryptedError extends Error {
  constructor() {
    super("This PDF is encrypted, so its pages can't be rearranged. Save an unprotected copy first.");
  }
}

async function load(bytes: Uint8Array) {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (String(e).toLowerCase().includes("encrypt")) throw new EncryptedError();
    throw e;
  }
}

export function drawTemplate(page: PDFPage, template: Template) {
  const { width, height } = page.getSize();
  const ink = rgb(0.72, 0.76, 0.84);
  const thin = 0.5;
  if (template === "lined" || template === "cornell") {
    const top = template === "cornell" ? 96 : 72;
    const bottom = template === "cornell" ? 160 : 48;
    for (let y = height - top; y > bottom; y -= 24) {
      page.drawLine({ start: { x: 36, y }, end: { x: width - 36, y }, thickness: thin, color: ink });
    }
    if (template === "lined") {
      page.drawLine({ start: { x: 72, y: height - 36 }, end: { x: 72, y: 36 }, thickness: 0.8, color: rgb(0.9, 0.55, 0.55) });
    } else {
      const strong = rgb(0.45, 0.5, 0.6);
      page.drawLine({ start: { x: 36, y: height - 72 }, end: { x: width - 36, y: height - 72 }, thickness: 1, color: strong });
      page.drawLine({ start: { x: 180, y: height - 72 }, end: { x: 180, y: 160 }, thickness: 1, color: strong });
      page.drawLine({ start: { x: 36, y: 160 }, end: { x: width - 36, y: 160 }, thickness: 1, color: strong });
    }
  } else if (template === "grid") {
    const step = 14.17; // 5 mm
    for (let x = 18; x < width - 10; x += step) page.drawLine({ start: { x, y: 18 }, end: { x, y: height - 18 }, thickness: 0.35, color: ink });
    for (let y = 18; y < height - 10; y += step) page.drawLine({ start: { x: 18, y }, end: { x: width - 18, y }, thickness: 0.35, color: ink });
  } else if (template === "dots") {
    const step = 14.17;
    for (let x = 18; x < width - 10; x += step)
      for (let y = 18; y < height - 10; y += step) page.drawCircle({ x, y, size: 0.7, color: ink });
  }
}

/**
 * Rebuilds the page list in place (keeping outlines, form fields and metadata).
 * Pages used more than once are duplicated.
 */
export async function applyPagePlan(bytes: Uint8Array, plan: PagePlanItem[]): Promise<Uint8Array> {
  const doc = await load(bytes);
  const original = doc.getPages();
  const uses = new Map<number, number>();
  for (const item of plan) if ("src" in item) uses.set(item.src, (uses.get(item.src) ?? 0) + 1);
  // Extra copies must be made while every page is still in the page tree.
  const extras = new Map<number, PDFPage[]>();
  for (const [src, count] of uses) {
    if (count > 1) extras.set(src, await doc.copyPages(doc, new Array(count - 1).fill(src)));
  }
  for (let i = original.length - 1; i >= 0; i--) doc.removePage(i);
  const used = new Set<number>();
  for (const item of plan) {
    if ("src" in item) {
      let page: PDFPage;
      if (!used.has(item.src)) {
        page = original[item.src];
        used.add(item.src);
      } else {
        page = extras.get(item.src)!.shift()!;
      }
      doc.addPage(page);
      if (item.rotate) page.setRotation(degrees((((page.getRotation().angle + item.rotate) % 360) + 360) % 360));
    } else {
      const page = doc.addPage(item.size);
      drawTemplate(page, item.template);
    }
  }
  if (doc.getPageCount() === 0) throw new Error("A PDF needs at least one page.");
  return await doc.save();
}

export async function extractPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const src = await load(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, indices);
  pages.forEach((p) => out.addPage(p));
  out.setProducer("VEYRA");
  return await out.save();
}

export async function insertFromPdf(bytes: Uint8Array, other: Uint8Array, at: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  const src = await load(other);
  const pages = await doc.copyPages(src, src.getPageIndices());
  pages.forEach((p, i) => doc.insertPage(at + i, p));
  return await doc.save();
}

export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const bytes of files) {
    const src = await load(bytes);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  out.setProducer("VEYRA");
  return await out.save();
}

export type PageSizeOption = "fit" | "a4" | "letter";

const SIZES: Record<Exclude<PageSizeOption, "fit">, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

/** Converts any browser-decodable image to PNG or keeps JPEG/PNG as-is. */
export async function normalizeImage(bytes: Uint8Array, name: string): Promise<{ data: Uint8Array; kind: "png" | "jpg" }> {
  const lower = name.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return { data: bytes, kind: "jpg" };
  if (lower.endsWith(".png")) return { data: bytes, kind: "png" };
  const blob = new Blob([new Uint8Array(bytes)]);
  const bitmap = await createImageBitmap(blob).catch(() => {
    throw new Error(`“${name}” is not an image VEYRA can read (TIFF and HEIC are not supported yet).`);
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Conversion failed"))), "image/png"));
  return { data: new Uint8Array(await png.arrayBuffer()), kind: "png" };
}

export async function imagesToPdf(
  images: Array<{ data: Uint8Array; kind: "png" | "jpg" }>,
  size: PageSizeOption,
  margin: number,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const img of images) {
    const embedded = img.kind === "jpg" ? await doc.embedJpg(img.data) : await doc.embedPng(img.data);
    const iw = embedded.width * 0.75; // 96 dpi pixels to points
    const ih = embedded.height * 0.75;
    let pw: number;
    let ph: number;
    if (size === "fit") {
      pw = iw + margin * 2;
      ph = ih + margin * 2;
    } else {
      [pw, ph] = SIZES[size];
      if (iw > ih && pw < ph) [pw, ph] = [ph, pw];
    }
    const page = doc.addPage([pw, ph]);
    const scale = Math.min((pw - margin * 2) / iw, (ph - margin * 2) / ih, size === "fit" ? 1 : Infinity);
    const w = iw * scale;
    const h = ih * scale;
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  doc.setProducer("VEYRA");
  doc.setCreator("VEYRA");
  return await doc.save();
}

/** Removes document information, XMP metadata and other identifying data. */
export function stripMetadata(doc: PDFDocument) {
  doc.setTitle("");
  doc.setAuthor("");
  doc.setSubject("");
  doc.setKeywords([]);
  doc.setCreator("VEYRA");
  doc.setProducer("VEYRA");
  const now = new Date();
  doc.setCreationDate(now);
  doc.setModificationDate(now);
  doc.catalog.delete(PDFName.of("Metadata"));
  doc.catalog.delete(PDFName.of("PieceInfo"));
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of("Metadata"));
    page.node.delete(PDFName.of("PieceInfo"));
  }
}

export async function removeMetadata(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await load(bytes);
  stripMetadata(doc);
  return await doc.save();
}

export { load as loadPdfLib };
