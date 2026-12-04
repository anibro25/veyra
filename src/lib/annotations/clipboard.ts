// Copy and paste of annotations and images. Annotations keep full fidelity inside VEYRA;
// other apps receive a PNG picture plus a text/Markdown version with a link back.
import type { Annotation } from "./model";

interface Clip {
  items: Annotation[];
  text: string;
  sourcePath: string;
  sourcePage: number;
  at: number;
}

let clip: Clip | null = null;

export function setAnnotationClip(c: Omit<Clip, "at">) {
  clip = { ...c, at: Date.now() };
}

export function getAnnotationClip(): Clip | null {
  return clip;
}

/** The system clipboard still holds what VEYRA last copied (so paste the annotations). */
export function clipMatches(text: string | null | undefined): boolean {
  return !!clip && !!text && text === clip.text;
}

export async function writeClipboard(text: string, png?: Blob | null) {
  try {
    const items: Record<string, Blob> = { "text/plain": new Blob([text], { type: "text/plain" }) };
    if (png) items["image/png"] = png;
    await navigator.clipboard.write([new ClipboardItem(items)]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

export async function writeClipboardImage(png: Blob, text?: string) {
  const items: Record<string, Blob> = { "image/png": png };
  if (text) items["text/plain"] = new Blob([text], { type: "text/plain" });
  await navigator.clipboard.write([new ClipboardItem(items)]);
}

/** Reads an image blob, scales it down to at most `maxDim` pixels and returns a data URL. */
export async function blobToDataUrl(blob: Blob, maxDim = 1800): Promise<{ src: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const opaque = blob.type === "image/jpeg";
  const src = canvas.toDataURL(opaque ? "image/jpeg" : "image/png", 0.9);
  canvas.width = 0;
  canvas.height = 0;
  return { src, width, height };
}

export function clipboardImage(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return null;
}
