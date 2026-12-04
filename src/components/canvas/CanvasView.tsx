import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { getStroke } from "perfect-freehand";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowUpRight,
  BringToFront,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Hand,
  ImagePlus,
  Maximize,
  Minus,
  MousePointer2,
  PenLine,
  Plus,
  StickyNote,
  Trash2,
  Type,
} from "lucide-react";
import {
  CARD_COLORS,
  getCanvasData,
  redoCanvas,
  subscribeCanvas,
  toJsonCanvas,
  undoCanvas,
  updateCanvas,
  type CanvasCard,
  type CanvasData,
} from "../../lib/canvas";
import { backend, errorMessage } from "../../lib/backend";
import { buildLink, fileLabel, isVeyraLink, parseLink } from "../../lib/links";
import { uid } from "../../lib/types";
import { baseName, extension } from "../../lib/format";
import { isTypingTarget } from "../../lib/keys";
import { blobToDataUrl, clipboardImage, clipMatches, getAnnotationClip } from "../../lib/annotations/clipboard";
import { annotationsSvg, canvasToBlob, svgToCanvas } from "../../lib/annotations/render";
import { bbox, unionRects } from "../../lib/annotations/model";
import { readerRegistry, type CanvasApi } from "../../lib/readers";
import { openLink, promptDialog, toast, useApp } from "../../store/app";
import { IconButton, Menu, cx } from "../ui/controls";
import { Markdown, TargetPreview } from "../LinkChip";

type CanvasTool = "select" | "hand" | "note" | "sticky" | "pen" | "eraser" | "connect";

type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "move"; sx: number; sy: number; ids: string[]; origin: Record<string, { x: number; y: number }> }
  | { kind: "resize"; id: string; sx: number; sy: number; w: number; h: number }
  | { kind: "marquee"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "pen"; points: number[][] }
  | { kind: "erase" }
  | { kind: "connect"; from: string; x: number; y: number };

let cardClipboard: CanvasCard[] = [];

function strokePath(points: number[][], width: number) {
  const outline = getStroke(points, { size: width, thinning: 0.5, smoothing: 0.6, streamline: 0.45, simulatePressure: !points.some((p) => p[2] !== 0.5) });
  if (outline.length < 2) return "";
  return `M${outline.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L")} Z`;
}

/** Point where the line from a card's centre towards (tx, ty) leaves the card. */
function borderPoint(c: CanvasCard, tx: number, ty: number): [number, number] {
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = dx ? c.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? c.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

export function CanvasView({ canvasId, tabId, compact = false }: { canvasId: string; tabId?: string; compact?: boolean }) {
  const subscribe = useCallback((fn: () => void) => subscribeCanvas(canvasId, fn), [canvasId]);
  const data = useSyncExternalStore(subscribe, () => getCanvasData(canvasId));
  const [view, setView] = useState(data.view);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [penColor, setPenColor] = useState("#1f2430");
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dataRef = useRef(data);
  dataRef.current = data;
  const spaceDown = useRef(false);
  const viewTimer = useRef<number | undefined>(undefined);
  const loadedView = useRef(false);
  const recorded = useRef(false);

  // Use the saved viewport once the canvas has loaded.
  useEffect(() => {
    if (!loadedView.current && (data.cards.length || data.strokes.length)) {
      loadedView.current = true;
      setView(data.view);
    }
  }, [data]);

  const commitView = (v: CanvasData["view"]) => {
    setView(v);
    window.clearTimeout(viewTimer.current);
    viewTimer.current = window.setTimeout(() => updateCanvas(canvasId, (d) => ({ ...d, view: v }), false), 600);
  };

  const toWorld = (clientX: number, clientY: number): [number, number] => {
    const r = rootRef.current!.getBoundingClientRect();
    return [(clientX - r.left - view.x) / view.zoom, (clientY - r.top - view.y) / view.zoom];
  };

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const r = rootRef.current!.getBoundingClientRect();
    const cx = clientX ?? r.left + r.width / 2;
    const cy = clientY ?? r.top + r.height / 2;
    const v = viewRef.current;
    const zoom = Math.min(4, Math.max(0.1, v.zoom * factor));
    const wx = (cx - r.left - v.x) / v.zoom;
    const wy = (cy - r.top - v.y) / v.zoom;
    commitView({ zoom, x: cx - r.left - wx * zoom, y: cy - r.top - wy * zoom });
  };

  const fitAll = useCallback(() => {
    const d = dataRef.current;
    const el = rootRef.current;
    if (!el || !d.cards.length) {
      commitView({ x: 80, y: 60, zoom: 1 });
      return;
    }
    const box = unionRects(d.cards.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })));
    const r = el.getBoundingClientRect();
    const zoom = Math.min(1.5, Math.max(0.1, Math.min((r.width - 80) / box.w, (r.height - 80) / box.h)));
    commitView({ zoom, x: (r.width - box.w * zoom) / 2 - box.x * zoom, y: (r.height - box.h * zoom) / 2 - box.y * zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addCard = (card: Omit<CanvasCard, "id" | "z">, select = true) => {
    const z = Math.max(0, ...dataRef.current.cards.map((c) => c.z)) + 1;
    const full: CanvasCard = { ...card, id: uid("k"), z };
    updateCanvas(canvasId, (d) => ({ ...d, cards: [...d.cards, full] }));
    if (select) setSelected([full.id]);
    return full;
  };

  const centerWorld = (): [number, number] => {
    const r = rootRef.current!.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };

  const deleteSelected = () => {
    if (!selected.length) return;
    updateCanvas(canvasId, (d) => ({
      ...d,
      cards: d.cards.filter((c) => !selected.includes(c.id)),
      edges: d.edges.filter((e) => !selected.includes(e.id) && !selected.includes(e.from) && !selected.includes(e.to)),
    }));
    setSelected([]);
  };

  const duplicateSelected = () => {
    const cards = dataRef.current.cards.filter((c) => selected.includes(c.id));
    if (!cards.length) return;
    const z = Math.max(0, ...dataRef.current.cards.map((c) => c.z));
    const copies = cards.map((c, i) => ({ ...c, id: uid("k"), x: c.x + 24, y: c.y + 24, z: z + 1 + i }));
    updateCanvas(canvasId, (d) => ({ ...d, cards: [...d.cards, ...copies] }));
    setSelected(copies.map((c) => c.id));
  };

  const addImageFromBlob = async (blob: Blob, at?: [number, number], ref?: CanvasCard["ref"]) => {
    const { src, width, height } = await blobToDataUrl(blob);
    const w = Math.min(420, width);
    const h = w * (height / width);
    const [x, y] = at ?? centerWorld();
    addCard({ kind: "image", x: x - w / 2, y: y - h / 2, w, h, src, ref });
  };

  // Registration for commands (undo, zoom, …) when shown as a tab.
  const api = useMemo<CanvasApi>(
    () => ({
      kind: "canvas",
      zoomIn: () => zoomAt(1.2),
      zoomOut: () => zoomAt(1 / 1.2),
      fitAll,
      undo: () => undoCanvas(canvasId),
      redo: () => redoCanvas(canvasId),
      hasSelection: () => selectedRef.current.length > 0,
      deleteSelection: () => deleteRef.current(),
      duplicateSelection: () => duplicateRef.current(),
      selectAll: () => setSelected(dataRef.current.cards.map((c) => c.id)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canvasId, fitAll],
  );
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const deleteRef = useRef(deleteSelected);
  deleteRef.current = deleteSelected;
  const duplicateRef = useRef(duplicateSelected);
  duplicateRef.current = duplicateSelected;
  useEffect(() => (tabId ? readerRegistry.register(tabId, api) : undefined), [tabId, api]);

  // Keyboard, clipboard and dropped files while the canvas has focus.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const inside = () => root.contains(document.activeElement) || document.activeElement === root;
    const onKey = (e: KeyboardEvent) => {
      if (!inside() || isTypingTarget(e.target)) {
        if (e.key === " ") spaceDown.current = false;
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      let handled = true;
      if (e.key === " ") spaceDown.current = e.type === "keydown";
      if (e.type !== "keydown") return;
      if (e.key === "Delete" || e.key === "Backspace") deleteSelected();
      else if (ctrl && e.key.toLowerCase() === "z") (e.shiftKey ? redoCanvas : undoCanvas)(canvasId);
      else if (ctrl && e.key.toLowerCase() === "y") redoCanvas(canvasId);
      else if (ctrl && e.key.toLowerCase() === "d") duplicateSelected();
      else if (ctrl && e.key.toLowerCase() === "a") setSelected(dataRef.current.cards.map((c) => c.id));
      else if (e.key === "Escape") {
        setSelected([]);
        setTool("select");
      } else if (!ctrl && !e.altKey && e.key.length === 1) {
        const map: Record<string, CanvasTool> = { v: "select", h: "hand", n: "note", s: "sticky", p: "pen", e: "eraser", c: "connect" };
        const t = map[e.key.toLowerCase()];
        if (t) setTool(t);
        else handled = false;
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      if (!inside() || isTypingTarget(document.activeElement)) return;
      const cards = dataRef.current.cards.filter((c) => selectedRef.current.includes(c.id));
      if (!cards.length) return;
      e.preventDefault();
      cardClipboard = cards;
      const text = cards.map((c) => c.text ?? (c.ref ? buildLink(c.ref) : "")).filter(Boolean).join("\n\n");
      e.clipboardData?.setData("text/plain", text || " ");
      if (e.type === "cut") deleteSelected();
    };
    const onPaste = async (e: ClipboardEvent) => {
      if (!inside() || isTypingTarget(document.activeElement)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const [cx, cy] = centerWorld();
      e.preventDefault();
      const clip = getAnnotationClip();
      if (clip && clipMatches(text)) {
        const raw = unionRects(clip.items.map(bbox));
        const box = { x: raw.x - 4, y: raw.y - 4, w: raw.w + 8, h: raw.h + 8 };
        const canvas = await svgToCanvas(annotationsSvg(clip.items, box, 3), box.w * 3, box.h * 3);
        await addImageFromBlob(await canvasToBlob(canvas), [cx, cy], { file: clip.sourcePath, page: clip.sourcePage, rect: box });
        return;
      }
      if (cardClipboard.length && cardClipboard.map((c) => c.text ?? (c.ref ? buildLink(c.ref) : "")).filter(Boolean).join("\n\n") === (text.trim() ? text : " ").trim()) {
        const z = Math.max(0, ...dataRef.current.cards.map((c) => c.z));
        const box = unionRects(cardClipboard.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })));
        const copies = cardClipboard.map((c, i) => ({ ...c, id: uid("k"), x: c.x - box.x + cx - box.w / 2, y: c.y - box.y + cy - box.h / 2, z: z + 1 + i }));
        updateCanvas(canvasId, (d) => ({ ...d, cards: [...d.cards, ...copies] }));
        setSelected(copies.map((c) => c.id));
        return;
      }
      const file = clipboardImage(e.clipboardData);
      if (file) return void addImageFromBlob(file, [cx, cy]);
      const trimmed = text.trim();
      if (!trimmed) return;
      const link = isVeyraLink(trimmed) ? parseLink(trimmed) : null;
      if (link) addCard({ kind: "page", x: cx - 130, y: cy - 110, w: 260, h: 220, ref: link, title: `${fileLabel(link.file)}, p. ${link.page}` });
      else addCard({ kind: "note", x: cx - 140, y: cy - 70, w: 280, h: Math.min(360, 60 + trimmed.split("\n").length * 20), text: trimmed });
    };
    const onDrop = async (e: Event) => {
      const { paths, x, y } = (e as CustomEvent<{ paths: string[]; x: number; y: number }>).detail;
      const [wx, wy] = toWorld(x, y);
      let offset = 0;
      for (const p of paths) {
        const ext = extension(p);
        try {
          if (ext === "pdf") {
            addCard({ kind: "page", x: wx + offset, y: wy + offset, w: 240, h: 330, ref: { file: p, page: 1 }, title: baseName(p) });
          } else if (["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(ext)) {
            const bytes = new Uint8Array(await backend.readFile(p));
            await addImageFromBlob(new Blob([bytes], { type: ext === "png" ? "image/png" : "image/jpeg" }), [wx + offset, wy + offset]);
          }
        } catch (err) {
          toast(errorMessage(err), "error");
        }
        offset += 30;
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    root.addEventListener("veyra:canvas-drop", onDrop);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
      root.removeEventListener("veyra:canvas-drop", onDrop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasId, selected, view]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey) zoomAt(Math.exp(-e.deltaY / (e.deltaMode === 0 && Math.abs(e.deltaY) < 50 ? 100 : 400)), e.clientX, e.clientY);
      else {
        const v = viewRef.current;
        commitView({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- pointer handling
  const onBackgroundDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && !(e.target as Element).closest("svg.veyra-canvas-ink")) return;
    rootRef.current?.focus({ preventScroll: true });
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 1 || tool === "hand" || spaceDown.current) {
      setDrag({ kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y });
      return;
    }
    setEditing(null);
    switch (tool) {
      case "note":
      case "sticky": {
        const sticky = tool === "sticky";
        const card = addCard({ kind: sticky ? "sticky" : "note", x: wx, y: wy, w: sticky ? 200 : 280, h: sticky ? 200 : 140, text: "", color: sticky ? "3" : null });
        setEditing(card.id);
        setTool("select");
        return;
      }
      case "pen":
        setDrag({ kind: "pen", points: [[wx, wy, e.pointerType === "pen" ? e.pressure : 0.5]] });
        return;
      case "eraser":
        setDrag({ kind: "erase" });
        eraseAt(wx, wy);
        return;
      default:
        setSelected([]);
        setDrag({ kind: "marquee", x1: wx, y1: wy, x2: wx, y2: wy });
    }
  };

  const eraseAt = (wx: number, wy: number) => {
    const hit = dataRef.current.strokes.filter((s) => s.points.some(([x, y]) => Math.hypot(x - wx, y - wy) < 10 / viewRef.current.zoom + s.width));
    if (hit.length) updateCanvas(canvasId, (d) => ({ ...d, strokes: d.strokes.filter((s) => !hit.includes(s)) }));
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    switch (drag.kind) {
      case "pan":
        setView({ ...view, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy });
        break;
      case "move": {
        if (!recorded.current) {
          recorded.current = true;
          updateCanvas(canvasId, (d) => ({ ...d })); // undo point before the move
        }
        const dx = (e.clientX - drag.sx) / view.zoom;
        const dy = (e.clientY - drag.sy) / view.zoom;
        updateCanvas(
          canvasId,
          (d) => ({ ...d, cards: d.cards.map((c) => (drag.ids.includes(c.id) ? { ...c, x: Math.round(drag.origin[c.id].x + dx), y: Math.round(drag.origin[c.id].y + dy) } : c)) }),
          false,
        );
        break;
      }
      case "resize": {
        if (!recorded.current) {
          recorded.current = true;
          updateCanvas(canvasId, (d) => ({ ...d }));
        }
        const w = Math.max(120, drag.w + (e.clientX - drag.sx) / view.zoom);
        const h = Math.max(60, drag.h + (e.clientY - drag.sy) / view.zoom);
        updateCanvas(canvasId, (d) => ({ ...d, cards: d.cards.map((c) => (c.id === drag.id ? { ...c, w: Math.round(w), h: Math.round(h) } : c)) }), false);
        break;
      }
      case "marquee":
        setDrag({ ...drag, x2: wx, y2: wy });
        break;
      case "pen": {
        const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
        setDrag({ ...drag, points: [...drag.points, ...evs.map((ev) => [...toWorld(ev.clientX, ev.clientY), ev.pointerType === "pen" ? ev.pressure : 0.5])] });
        break;
      }
      case "erase":
        eraseAt(wx, wy);
        break;
      case "connect":
        setDrag({ ...drag, x: wx, y: wy });
        break;
    }
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag;
    setDrag(null);
    recorded.current = false;
    if (!d) return;
    if (d.kind === "pan") commitView(view);
    else if (d.kind === "marquee") {
      const x = Math.min(d.x1, d.x2);
      const y = Math.min(d.y1, d.y2);
      const w = Math.abs(d.x2 - d.x1);
      const h = Math.abs(d.y2 - d.y1);
      if (w > 4 || h > 4) setSelected(data.cards.filter((c) => c.x < x + w && c.x + c.w > x && c.y < y + h && c.y + c.h > y).map((c) => c.id));
    } else if (d.kind === "pen" && d.points.length) {
      updateCanvas(canvasId, (cd) => ({ ...cd, strokes: [...cd.strokes, { id: uid("s"), points: d.points, color: penColor, width: 3 }] }));
    } else if (d.kind === "connect") {
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      const target = [...data.cards].sort((a, b) => b.z - a.z).find((c) => wx >= c.x && wx <= c.x + c.w && wy >= c.y && wy <= c.y + c.h && c.id !== d.from);
      if (target && !data.edges.some((x) => x.from === d.from && x.to === target.id)) {
        updateCanvas(canvasId, (cd) => ({ ...cd, edges: [...cd.edges, { id: uid("e"), from: d.from, to: target.id }] }));
      }
    }
  };

  const onCardDown = (e: ReactPointerEvent<HTMLDivElement>, card: CanvasCard) => {
    if ((e.target as HTMLElement).closest("textarea, button, a, .veyra-card-resize")) return;
    e.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });
    if (e.button === 1 || tool === "hand" || spaceDown.current) {
      (rootRef.current as HTMLElement).setPointerCapture(e.pointerId);
      setDrag({ kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y });
      return;
    }
    if (tool === "connect") {
      (rootRef.current as HTMLElement).setPointerCapture(e.pointerId);
      const [wx, wy] = toWorld(e.clientX, e.clientY);
      setDrag({ kind: "connect", from: card.id, x: wx, y: wy });
      return;
    }
    let ids = selected;
    if (e.shiftKey) ids = selected.includes(card.id) ? selected.filter((i) => i !== card.id) : [...selected, card.id];
    else if (!selected.includes(card.id)) ids = [card.id];
    setSelected(ids);
    if (editing !== card.id) setEditing(null);
    const origin: Record<string, { x: number; y: number }> = {};
    for (const c of data.cards) if (ids.includes(c.id)) origin[c.id] = { x: c.x, y: c.y };
    (rootRef.current as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ kind: "move", sx: e.clientX, sy: e.clientY, ids, origin });
  };

  const cardsById = new Map(data.cards.map((c) => [c.id, c]));
  const sorted = [...data.cards].sort((a, b) => a.z - b.z);
  const single = selected.length === 1 ? cardsById.get(selected[0]) : undefined;

  const ToolBtn = ({ id, icon, label }: { id: CanvasTool; icon: ReactNode; label: string }) => (
    <IconButton size="sm" label={label} active={tool === id} onClick={() => setTool(id)}>
      {icon}
    </IconButton>
  );

  const exportJsonCanvas = async () => {
    const name = useApp.getState().canvases.find((c) => c.id === canvasId)?.name ?? "Canvas";
    const dest = await saveDialog({ title: "Export for Obsidian", defaultPath: `${name}.canvas`, filters: [{ name: "JSON Canvas", extensions: ["canvas"] }] });
    if (!dest) return;
    try {
      const safe = name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "canvas";
      const { json, images } = toJsonCanvas(data, (_c, i) => `${safe} image ${i + 1}.png`, buildLink);
      const folder = dest.slice(0, Math.max(dest.lastIndexOf("\\"), dest.lastIndexOf("/")) + 1);
      for (const img of images) {
        const blob = await (await fetch(img.src)).blob();
        await backend.writeFile(`${folder}${img.name}`, new Uint8Array(await blob.arrayBuffer()));
      }
      await backend.writeFile(dest, new TextEncoder().encode(json));
      toast(`Exported to “${baseName(dest)}”${data.strokes.length ? " (drawings are not part of the JSON Canvas format)" : ""}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const addPage = async () => {
    const tabs = useApp.getState().tabs.filter((t) => t.kind === "pdf");
    const recents = useApp.getState().recents.filter((r) => r.exists && !tabs.some((t) => t.path === r.path)).slice(0, 8);
    return [...tabs.map((t) => ({ path: t.path, title: t.title })), ...recents.map((r) => ({ path: r.path, title: r.title ?? r.name }))];
  };
  const [pageChoices, setPageChoices] = useState<Array<{ path: string; title: string }>>([]);

  const toolbar = (
    <div className={cx("glass flex items-center gap-0.5 rounded-xl border border-border bg-elevated/90 p-1 shadow-[var(--shadow)]", compact && "shadow-none")}>
      <ToolBtn id="select" icon={<MousePointer2 size={15} />} label="Select (V)" />
      <ToolBtn id="hand" icon={<Hand size={15} />} label="Pan (H or hold Space)" />
      <ToolBtn id="note" icon={<Type size={15} />} label="Note card (N)" />
      <ToolBtn id="sticky" icon={<StickyNote size={15} />} label="Sticky note (S)" />
      <ToolBtn id="pen" icon={<PenLine size={15} />} label="Pen (P)" />
      <ToolBtn id="eraser" icon={<Eraser size={15} />} label="Eraser (E)" />
      <ToolBtn id="connect" icon={<ArrowUpRight size={15} />} label="Connect cards (C)" />
      {tool === "pen" && (
        <div className="flex items-center gap-1 px-1">
          {["#1f2430", "#2f6fed", "#e5484d", "#30a46c"].map((c) => (
            <button key={c} type="button" aria-label={c} onClick={() => setPenColor(c)} className={cx("h-4 w-4 rounded-full", penColor === c && "ring-2 ring-accent ring-offset-1 ring-offset-elevated")} style={{ background: c }} />
          ))}
        </div>
      )}
      <div className="mx-0.5 h-5 w-px bg-border" />
      <IconButton
        size="sm"
        label="Add image…"
        onClick={async () => {
          const picked = await openDialog({ multiple: true, filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
          if (!picked) return;
          const [cx0, cy0] = centerWorld();
          for (const [i, p] of (Array.isArray(picked) ? picked : [picked]).entries()) {
            const bytes = new Uint8Array(await backend.readFile(p));
            await addImageFromBlob(new Blob([bytes], { type: extension(p) === "png" ? "image/png" : "image/jpeg" }), [cx0 + i * 30, cy0 + i * 30]);
          }
        }}
      >
        <ImagePlus size={15} />
      </IconButton>
      <Menu
        items={
          pageChoices.length
            ? [
                { heading: "Add a page card" },
                ...pageChoices.map((c) => ({
                  label: c.title,
                  icon: <FileText size={15} />,
                  onSelect: async () => {
                    const raw = await promptDialog({ title: "Which page?", defaultValue: "1", confirmLabel: "Add" });
                    const page = parseInt(raw ?? "", 10);
                    if (!Number.isFinite(page) || page < 1) return;
                    const [x, y] = centerWorld();
                    addCard({ kind: "page", x: x - 120, y: y - 160, w: 240, h: 330, ref: { file: c.path, page }, title: `${c.title}, p. ${page}` });
                  },
                })),
              ]
            : [{ label: "Open a PDF first", disabled: true, onSelect: () => undefined }]
        }
        trigger={(t) => (
          <IconButton
            size="sm"
            label="Add page card"
            {...t}
            onClick={async () => {
              setPageChoices(await addPage());
              t.onClick();
            }}
          >
            <FileText size={15} />
          </IconButton>
        )}
      />
      <div className="mx-0.5 h-5 w-px bg-border" />
      <IconButton size="sm" label="Zoom out" onClick={() => zoomAt(1 / 1.2)}>
        <Minus size={14} />
      </IconButton>
      <button type="button" onClick={() => commitView({ ...view, zoom: 1 })} className="h-7 min-w-[46px] rounded-md px-1 text-[11.5px] text-muted hover:bg-hover" title="Reset zoom">
        {Math.round(view.zoom * 100)}%
      </button>
      <IconButton size="sm" label="Zoom in" onClick={() => zoomAt(1.2)}>
        <Plus size={14} />
      </IconButton>
      <IconButton size="sm" label="Fit everything" onClick={fitAll}>
        <Maximize size={14} />
      </IconButton>
      <IconButton size="sm" label="Export for Obsidian (.canvas)" onClick={exportJsonCanvas}>
        <Download size={14} />
      </IconButton>
    </div>
  );

  const marquee = drag?.kind === "marquee" ? { x: Math.min(drag.x1, drag.x2), y: Math.min(drag.y1, drag.y2), w: Math.abs(drag.x2 - drag.x1), h: Math.abs(drag.y2 - drag.y1) } : null;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        ref={rootRef}
        tabIndex={0}
        data-canvas-drop={canvasId}
        className={cx("veyra-canvas relative min-h-0 flex-1 overflow-hidden outline-none", tool === "hand" || drag?.kind === "pan" ? "cursor-grab" : tool === "pen" || tool === "eraser" ? "cursor-crosshair" : "")}
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px` }}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setDrag(null)}
        onDoubleClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const [wx, wy] = toWorld(e.clientX, e.clientY);
          const card = addCard({ kind: "note", x: wx - 140, y: wy - 40, w: 280, h: 140, text: "" });
          setEditing(card.id);
        }}
        aria-label="Canvas"
      >
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <svg className="veyra-canvas-ink pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1}>
            <defs>
              <marker id={`arrow-${canvasId}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="var(--muted)" />
              </marker>
            </defs>
            {data.edges.map((edge) => {
              const a = cardsById.get(edge.from);
              const b = cardsById.get(edge.to);
              if (!a || !b) return null;
              const [x1, y1] = borderPoint(a, b.x + b.w / 2, b.y + b.h / 2);
              const [x2, y2] = borderPoint(b, a.x + a.w / 2, a.y + a.h / 2);
              const sel = selected.includes(edge.id);
              return (
                <g key={edge.id}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} style={{ pointerEvents: "stroke" }} onPointerDown={(e) => { e.stopPropagation(); setSelected([edge.id]); }} />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={sel ? "var(--accent)" : "var(--muted)"} strokeWidth={sel ? 2.5 : 1.8} markerEnd={`url(#arrow-${canvasId})`} />
                </g>
              );
            })}
            {drag?.kind === "connect" &&
              (() => {
                const a = cardsById.get(drag.from);
                if (!a) return null;
                const [x1, y1] = borderPoint(a, drag.x, drag.y);
                return <line x1={x1} y1={y1} x2={drag.x} y2={drag.y} stroke="var(--accent)" strokeWidth={2} strokeDasharray="6 4" markerEnd={`url(#arrow-${canvasId})`} />;
              })()}
            {data.strokes.map((s) => (
              <path key={s.id} d={strokePath(s.points, s.width)} fill={s.color} />
            ))}
            {drag?.kind === "pen" && <path d={strokePath(drag.points, 3)} fill={penColor} />}
            {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="color-mix(in srgb, var(--accent) 10%, transparent)" stroke="var(--accent)" strokeWidth={1 / view.zoom} />}
          </svg>
          {sorted.map((card) => (
            <Card
              key={card.id}
              card={card}
              selected={selected.includes(card.id)}
              editing={editing === card.id}
              onPointerDown={(e) => onCardDown(e, card)}
              onStartEdit={() => (card.kind === "note" || card.kind === "sticky") && setEditing(card.id)}
              onEndEdit={(text) => {
                setEditing(null);
                if (!text.trim() && !card.text) updateCanvas(canvasId, (d) => ({ ...d, cards: d.cards.filter((c) => c.id !== card.id) }));
                else if (text !== card.text) updateCanvas(canvasId, (d) => ({ ...d, cards: d.cards.map((c) => (c.id === card.id ? { ...c, text } : c)) }));
              }}
              onResizeStart={(e) => {
                e.stopPropagation();
                (rootRef.current as HTMLElement).setPointerCapture(e.pointerId);
                setDrag({ kind: "resize", id: card.id, sx: e.clientX, sy: e.clientY, w: card.w, h: card.h });
              }}
            />
          ))}
        </div>

        {data.cards.length === 0 && data.strokes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center text-[13px] text-muted">
            <span className="font-medium text-text">An empty canvas</span>
            <span className="max-w-[360px] leading-relaxed">
              Double-click to add a note. Paste images, links or annotations, drop files here, or use “Send to canvas” from any document.
            </span>
          </div>
        )}
      </div>

      <div className={cx("pointer-events-none absolute left-3 top-3 z-10 flex flex-col gap-2", compact && "left-2 top-2")}>
        <div className="pointer-events-auto">{toolbar}</div>
        {single && (
          <div className="glass pointer-events-auto flex w-fit items-center gap-1 rounded-xl border border-border bg-elevated/90 p-1 shadow-[var(--shadow)]">
            {(["", "1", "2", "3", "4", "5", "6"] as const).map((id) => (
              <button
                key={id || "none"}
                type="button"
                aria-label={id ? CARD_COLORS[id].label : "No colour"}
                onClick={() => updateCanvas(canvasId, (d) => ({ ...d, cards: d.cards.map((c) => (c.id === single.id ? { ...c, color: id || null } : c)) }))}
                className={cx("h-4 w-4 rounded-full border border-black/15", (single.color ?? "") === id && "ring-2 ring-accent ring-offset-1 ring-offset-elevated")}
                style={{ background: id ? CARD_COLORS[id].border : "var(--elevated)" }}
              />
            ))}
            <div className="mx-0.5 h-5 w-px bg-border" />
            {single.ref && (
              <IconButton size="sm" label="Open in document" onClick={() => single.ref && openLink(single.ref)}>
                <ExternalLink size={14} />
              </IconButton>
            )}
            <IconButton size="sm" label="Bring to front" onClick={() => updateCanvas(canvasId, (d) => ({ ...d, cards: d.cards.map((c) => (c.id === single.id ? { ...c, z: Math.max(...d.cards.map((x) => x.z)) + 1 } : c)) }))}>
              <BringToFront size={14} />
            </IconButton>
            <IconButton size="sm" label="Duplicate (Ctrl+D)" onClick={duplicateSelected}>
              <Copy size={14} />
            </IconButton>
            <IconButton size="sm" label="Delete (Del)" onClick={deleteSelected}>
              <Trash2 size={14} />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  );
}

function Card({
  card,
  selected,
  editing,
  onPointerDown,
  onStartEdit,
  onEndEdit,
  onResizeStart,
}: {
  card: CanvasCard;
  selected: boolean;
  editing: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onStartEdit: () => void;
  onEndEdit: (text: string) => void;
  onResizeStart: (e: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const color = card.color ? CARD_COLORS[card.color] : null;
  const [draft, setDraft] = useState(card.text ?? "");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) {
      setDraft(card.text ?? "");
      requestAnimationFrame(() => ref.current?.focus());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const sticky = card.kind === "sticky";
  return (
    <div
      className={cx(
        "absolute flex flex-col overflow-hidden rounded-lg border shadow-sm",
        sticky ? "rounded-sm shadow-md" : "",
        selected ? "ring-2 ring-accent" : "",
      )}
      style={{
        left: card.x,
        top: card.y,
        width: card.w,
        height: card.h,
        zIndex: card.z,
        background: sticky ? (color?.fill ?? "#fff3bf") : card.kind === "image" ? "transparent" : color ? color.fill : "var(--elevated)",
        borderColor: color ? color.border : card.kind === "image" ? "transparent" : "var(--border-strong)",
        color: sticky || color ? "#1f2430" : "var(--text)",
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (card.kind === "page" && card.ref) openLink(card.ref);
        else onStartEdit();
      }}
    >
      {card.kind === "page" && card.ref && (
        <>
          <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-black/10 bg-black/[0.03] px-2 text-[11.5px] font-medium">
            <FileText size={12} className="shrink-0 opacity-60" />
            <span className="truncate">{card.title ?? `${fileLabel(card.ref.file)}, p. ${card.ref.page}`}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden bg-white">
            {card.src ? <img src={card.src} alt="" draggable={false} className="block w-full" /> : <TargetPreview target={card.ref} width={Math.round(card.w)} />}
          </div>
        </>
      )}
      {card.kind === "image" && card.src && <img src={card.src} alt="" draggable={false} className="block h-full w-full rounded-lg object-contain" />}
      {(card.kind === "note" || card.kind === "sticky") &&
        (editing ? (
          <textarea
            ref={ref}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => onEndEdit(draft)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            placeholder={sticky ? "Write something…" : "Write in Markdown… paste veyra:// links to connect pages"}
            className={cx("h-full w-full resize-none bg-transparent p-3 text-[13px] leading-relaxed outline-none", sticky && "text-[15px]")}
            style={sticky ? { fontFamily: '"Ink Free", "Segoe Print", cursive' } : undefined}
          />
        ) : (
          <div className={cx("h-full overflow-hidden p-3 text-[13px] leading-relaxed", sticky && "text-[15px]")} style={sticky ? { fontFamily: '"Ink Free", "Segoe Print", cursive' } : undefined}>
            {card.text ? <Markdown text={card.text} className="space-y-1" /> : <span className="opacity-50">{sticky ? "Double-click to write" : "Empty note"}</span>}
          </div>
        ))}
      {selected && (
        <div
          className="veyra-card-resize absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize"
          onPointerDown={onResizeStart}
          style={{ background: "linear-gradient(135deg, transparent 50%, var(--accent) 50%)" }}
        />
      )}
    </div>
  );
}
