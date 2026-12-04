// Infinite canvas data: cards (notes, sticky notes, images, live PDF page/area cards),
// connectors and freehand ink. Each canvas is one JSON document in SQLite.
import { backend, errorMessage } from "./backend";
import type { LinkTarget } from "./links";
import { uid } from "./types";
import { refreshCanvases, toast, toggleDrawer, updateSetting, useApp } from "../store/app";

export type CardKind = "note" | "sticky" | "image" | "page";

export interface CanvasCard {
  id: string;
  kind: CardKind;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  /** Colour id "1"–"6" (JSON Canvas palette) or null for default. */
  color?: string | null;
  text?: string;
  src?: string;
  ref?: LinkTarget;
  title?: string;
}

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface CanvasStroke {
  id: string;
  points: number[][];
  color: string;
  width: number;
}

export interface CanvasData {
  version: 1;
  cards: CanvasCard[];
  edges: CanvasEdge[];
  strokes: CanvasStroke[];
  view: { x: number; y: number; zoom: number };
}

export const CARD_COLORS: Record<string, { label: string; fill: string; border: string }> = {
  "1": { label: "Red", fill: "#fde2e1", border: "#e5484d" },
  "2": { label: "Orange", fill: "#ffe8d1", border: "#f08c3a" },
  "3": { label: "Yellow", fill: "#fff3bf", border: "#e3b505" },
  "4": { label: "Green", fill: "#dcf5e3", border: "#30a46c" },
  "5": { label: "Cyan", fill: "#d9f2f7", border: "#2aa7c0" },
  "6": { label: "Purple", fill: "#ece3fb", border: "#8e4ec6" },
};

export const emptyCanvas = (): CanvasData => ({ version: 1, cards: [], edges: [], strokes: [], view: { x: 80, y: 60, zoom: 1 } });

interface Entry {
  name: string;
  data: CanvasData;
  undo: CanvasData[];
  redo: CanvasData[];
  listeners: Set<() => void>;
  timer?: number;
  loaded: Promise<void>;
}

const entries = new Map<string, Entry>();

function parse(raw: string | null): CanvasData {
  if (!raw) return emptyCanvas();
  try {
    const d = JSON.parse(raw) as Partial<CanvasData>;
    return {
      version: 1,
      cards: d.cards ?? [],
      edges: d.edges ?? [],
      strokes: d.strokes ?? [],
      view: d.view ?? { x: 80, y: 60, zoom: 1 },
    };
  } catch {
    return emptyCanvas();
  }
}

export function canvasEntry(id: string): Entry {
  let e = entries.get(id);
  if (!e) {
    const name = useApp.getState().canvases.find((c) => c.id === id)?.name ?? "Canvas";
    const entry: Entry = { name, data: emptyCanvas(), undo: [], redo: [], listeners: new Set(), loaded: Promise.resolve() };
    entry.loaded = backend
      .getCanvas(id)
      .then((raw) => {
        entry.data = parse(raw);
        entry.listeners.forEach((fn) => fn());
      })
      .catch((err) => toast(`Canvas could not be loaded: ${errorMessage(err)}`, "error"));
    entries.set(id, entry);
    e = entry;
  }
  return e;
}

export function subscribeCanvas(id: string, fn: () => void) {
  const e = canvasEntry(id);
  e.listeners.add(fn);
  return () => {
    e.listeners.delete(fn);
  };
}

export const getCanvasData = (id: string) => canvasEntry(id).data;

function scheduleSave(id: string) {
  const e = canvasEntry(id);
  window.clearTimeout(e.timer);
  e.timer = window.setTimeout(() => {
    backend.saveCanvas(id, e.name, JSON.stringify(e.data)).catch((err) => toast(`Canvas could not be saved: ${errorMessage(err)}`, "error"));
  }, 500);
}

/** Applies a change. `record` adds an undo step (view changes are not recorded). */
export function updateCanvas(id: string, fn: (d: CanvasData) => CanvasData, record = true) {
  const e = canvasEntry(id);
  const next = fn(e.data);
  if (next === e.data) return;
  if (record) {
    e.undo.push(e.data);
    if (e.undo.length > 100) e.undo.shift();
    e.redo = [];
  }
  e.data = next;
  e.listeners.forEach((l) => l());
  scheduleSave(id);
}

export function undoCanvas(id: string) {
  const e = canvasEntry(id);
  const prev = e.undo.pop();
  if (!prev) return;
  e.redo.push(e.data);
  e.data = { ...prev, view: e.data.view };
  e.listeners.forEach((l) => l());
  scheduleSave(id);
}

export function redoCanvas(id: string) {
  const e = canvasEntry(id);
  const next = e.redo.pop();
  if (!next) return;
  e.undo.push(e.data);
  e.data = { ...next, view: e.data.view };
  e.listeners.forEach((l) => l());
  scheduleSave(id);
}

export async function createCanvas(name: string): Promise<string> {
  const id = uid("c");
  await backend.saveCanvas(id, name, JSON.stringify(emptyCanvas()));
  await refreshCanvases();
  return id;
}

export async function renameCanvas(id: string, name: string) {
  const e = canvasEntry(id);
  await e.loaded;
  e.name = name;
  await backend.saveCanvas(id, name, JSON.stringify(e.data));
  await refreshCanvases();
  useApp.setState((s) => ({ tabs: s.tabs.map((t) => (t.canvasId === id ? { ...t, title: name } : t)) }));
}

export async function deleteCanvas(id: string) {
  await backend.deleteCanvas(id);
  entries.delete(id);
  await refreshCanvases();
}

/** The canvas that "Send to canvas" uses: the drawer's, the default, the latest, or a new "Inbox". */
export async function targetCanvasId(): Promise<string> {
  const { drawerCanvasId, canvases, settings } = useApp.getState();
  const exists = (id: string | null | undefined) => !!id && canvases.some((c) => c.id === id);
  if (exists(drawerCanvasId)) return drawerCanvasId!;
  if (exists(settings.defaultCanvasId)) return settings.defaultCanvasId;
  if (canvases[0]) return canvases[0].id;
  const id = await createCanvas("Inbox");
  updateSetting("defaultCanvasId", id);
  return id;
}

export async function sendToCanvas(card: Omit<CanvasCard, "id" | "x" | "y" | "z">, canvasId?: string) {
  try {
    const id = canvasId ?? (await targetCanvasId());
    const entry = canvasEntry(id);
    await entry.loaded;
    updateCanvas(id, (d) => {
      const last = [...d.cards].sort((a, b) => b.z - a.z)[0];
      let x = 0;
      let y = 0;
      if (last) {
        x = last.x + last.w + 32;
        y = last.y;
        if (x > 2600) {
          x = Math.min(...d.cards.map((c) => c.x));
          y = Math.max(...d.cards.map((c) => c.y + c.h)) + 40;
        }
      }
      const z = (last?.z ?? 0) + 1;
      return { ...d, cards: [...d.cards, { ...card, id: uid("k"), x, y, z }] };
    });
    const name = entry.name;
    toast(`Added to canvas “${name}”`, "success", {
      label: "Show",
      run: () => {
        useApp.setState({ drawerCanvasId: id });
        toggleDrawer(true);
      },
    });
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

// ---------------------------------------------------------------- JSON Canvas export

/**
 * Converts to the open JSON Canvas format used by Obsidian. Images are returned
 * separately so they can be written next to the .canvas file and embedded by name.
 */
export function toJsonCanvas(
  data: CanvasData,
  imageName: (card: CanvasCard, index: number) => string,
  linkFor: (ref: LinkTarget) => string,
): { json: string; images: Array<{ name: string; src: string }> } {
  const images: Array<{ name: string; src: string }> = [];
  const nodes = data.cards.map((c, i) => {
    const base = { id: c.id, x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.w), height: Math.round(c.h), ...(c.color ? { color: c.color } : {}) };
    if (c.kind === "image" && c.src) {
      const name = imageName(c, i);
      images.push({ name, src: c.src });
      return { ...base, type: "text", text: `![[${name}]]` };
    }
    if (c.kind === "page" && c.ref) {
      const label = c.title ?? `Page ${c.ref.page}`;
      const quote = c.ref.text ? `\n\n> ${c.ref.text}` : "";
      return { ...base, type: "text", text: `[${label}](${linkFor(c.ref)})${quote}` };
    }
    return { ...base, type: "text", text: c.text ?? "" };
  });
  const edges = data.edges.map((e) => ({ id: e.id, fromNode: e.from, toNode: e.to, toEnd: "arrow", ...(e.label ? { label: e.label } : {}) }));
  return { json: JSON.stringify({ nodes, edges }, null, 2), images };
}
