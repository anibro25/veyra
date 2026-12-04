import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { setTool, useApp } from "../../store/app";
import {
  DRAW_TOOLS,
  bbox,
  hitTest,
  inLasso,
  isMovable,
  newId,
  normRect,
  translate,
  transformBox,
  unionRects,
  type Annotation,
  type ImageAnnotation,
  type InkAnnotation,
  type ShapeAnnotation,
  type TextAnnotation,
  type ToolId,
} from "../../lib/annotations/model";
import { AnnotationShape } from "../../lib/annotations/render";
import { styleFor } from "../../lib/annotations/tools";
import type { Rect } from "../../lib/links";
import { makeGeometry, pageGeometry, worldTransform, type PageGeometry } from "./geometry";
import { useReader } from "./context";

type Draft =
  | { kind: "ink"; points: number[][] }
  | { kind: "shape"; type: ShapeAnnotation["type"]; x1: number; y1: number; x2: number; y2: number }
  | { kind: "lasso"; points: number[][] }
  | { kind: "box"; purpose: "snip" | "redact" | "text"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "erase"; ids: string[] }
  | { kind: "move"; sx: number; sy: number; dx: number; dy: number }
  | { kind: "resize"; anchor: [number, number]; from: Rect; box: Rect; keepAspect: boolean }
  | { kind: "pan"; sx: number; sy: number; left: number; top: number };

const RENDERING_FINISHED = 3;

/** Mounts an annotation layer into every rendered PDF.js page. */
export function PageOverlays() {
  const ctx = useReader();
  const { viewer, bus, container } = ctx;
  const hosts = useRef(new Map<number, HTMLDivElement>());
  const [pages, setPages] = useState<number[]>([]);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    const map = hosts.current;
    const attach = (n: number) => {
      const pv = viewer.getPageView(n - 1) as { div?: HTMLElement } | undefined;
      if (!pv?.div) return;
      let host = map.get(n);
      if (!host) {
        host = document.createElement("div");
        host.className = "veyra-ann-host";
        map.set(n, host);
      }
      if (host.parentElement !== pv.div) pv.div.appendChild(host);
      setPages((prev) => (prev.includes(n) ? prev : [...prev, n].sort((a, b) => a - b)));
    };
    const onRender = (e: { pageNumber: number }) => attach(e.pageNumber);
    const prune = () =>
      setPages((prev) => {
        const next = prev.filter((n) => map.get(n)?.isConnected);
        return next.length === prev.length ? prev : next;
      });
    bus.on("pagerender", onRender);
    bus.on("pagerendered", onRender);
    bus.on("updateviewarea", prune);
    for (let i = 1; i <= viewer.pagesCount; i++) {
      const pv = viewer.getPageView(i - 1) as { renderingState?: number } | undefined;
      if (pv?.renderingState === RENDERING_FINISHED) attach(i);
    }
    return () => {
      bus.off("pagerender", onRender);
      bus.off("pagerendered", onRender);
      bus.off("updateviewarea", prune);
      map.forEach((h) => h.remove());
      map.clear();
      setPages([]);
    };
  }, [viewer, bus]);

  // Clicking an annotation selects it when the Select tool is active.
  useEffect(() => {
    const down = { x: 0, y: 0 };
    const hitAt = (e: MouseEvent): { a: Annotation; g: PageGeometry } | null => {
      const target = e.target as HTMLElement;
      const pageEl = target.closest?.(".page[data-page-number]") as HTMLElement | null;
      if (!pageEl) return null;
      const page = Number(pageEl.dataset.pageNumber);
      const g = pageGeometry(ctxRef.current.viewer, page);
      if (!g) return null;
      const [x, y] = g.toBase(e.clientX, e.clientY);
      const list = [...ctxRef.current.ann.onPage(page)].reverse();
      const a = list.find((item) => hitTest(item, x, y, 5 / g.s));
      return a ? { a, g } : null;
    };
    const onDown = (e: PointerEvent) => {
      down.x = e.clientX;
      down.y = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      const pageEl = (e.target as HTMLElement).closest?.(".page[data-page-number]") as HTMLElement | null;
      if (!pageEl) return;
      const page = Number(pageEl.dataset.pageNumber);
      const g = pageGeometry(ctxRef.current.viewer, page);
      if (!g) return;
      const [x, y] = g.toBase(e.clientX, e.clientY);
      ctxRef.current.pointer.current = { page, x, y };
    };
    const onClick = (e: MouseEvent) => {
      if (useApp.getState().tool !== "select") return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      if (window.getSelection()?.toString()) return;
      const target = e.target as HTMLElement;
      if (target.closest?.("a, input, textarea, select, button, .veyra-frame, .veyra-note-pop")) return;
      const hit = hitAt(e);
      const c = ctxRef.current;
      if (!hit) {
        if (c.selection.length) c.setSelection([]);
        return;
      }
      if (e.shiftKey) {
        c.setSelection(c.selection.includes(hit.a.id) ? c.selection.filter((id) => id !== hit.a.id) : [...c.selection, hit.a.id]);
      } else c.setSelection([hit.a.id]);
      if (hit.a.type === "note") c.setNoteEditor({ id: hit.a.id, field: "text" });
    };
    const onDouble = (e: MouseEvent) => {
      if (useApp.getState().tool !== "select") return;
      const hit = hitAt(e);
      if (!hit) return;
      const c = ctxRef.current;
      c.setSelection([hit.a.id]);
      if (hit.a.type === "text") c.setEditingId(hit.a.id);
      else if (hit.a.type === "note") c.setNoteEditor({ id: hit.a.id, field: "text" });
      else c.setNoteEditor({ id: hit.a.id, field: "note" });
    };
    container.addEventListener("pointerdown", onDown, true);
    container.addEventListener("pointermove", onMove);
    container.addEventListener("click", onClick);
    container.addEventListener("dblclick", onDouble);
    return () => {
      container.removeEventListener("pointerdown", onDown, true);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("click", onClick);
      container.removeEventListener("dblclick", onDouble);
    };
  }, [container]);

  return (
    <>
      {pages.map((n) => {
        const host = hosts.current.get(n);
        return host ? createPortal(<PageLayer key={n} page={n} host={host} />, host) : null;
      })}
    </>
  );
}

function PageLayer({ page, host }: { page: number; host: HTMLDivElement }) {
  const ctx = useReader();
  const { viewer, ann, rotation, selection, setSelection, editingId, flash, snip } = ctx;
  const tool = useApp((s) => s.tool);
  const penOnly = useApp((s) => s.settings.penOnly);
  const pressure = useApp((s) => s.settings.pressure);
  const smoothing = useApp((s) => s.settings.smoothing);
  const returnToSelect = useApp((s) => s.settings.returnToSelect);
  const anns = useSyncExternalStore(ann.subscribe, () => ann.onPage(page));
  const [size, setSize] = useState({ w: host.clientWidth, h: host.clientHeight });
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const activePointer = useRef<number | null>(null);
  const frame = useRef(0);

  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => setSize({ w: host.clientWidth, h: host.clientHeight }));
    ro.observe(host);
    setSize({ w: host.clientWidth, h: host.clientHeight });
    return () => ro.disconnect();
  }, [host]);

  const pv = viewer.getPageView(page - 1) as
    | { pdfPage?: { getViewport: (o: { scale: number }) => { width: number; height: number } } }
    | undefined;
  const vp = pv?.pdfPage?.getViewport({ scale: 1 });
  const base = vp ? { w: vp.width, h: vp.height } : null;

  const interactive = (DRAW_TOOLS as ToolId[]).includes(tool) || tool === "hand";
  useEffect(() => {
    host.style.pointerEvents = interactive ? "auto" : "none";
    host.style.touchAction = interactive && !penOnly ? "none" : "pan-x pan-y pinch-zoom";
    host.style.cursor =
      tool === "hand" ? "grab" : tool === "eraser" ? "cell" : tool === "text" ? "text" : interactive ? "crosshair" : "";
  }, [host, interactive, penOnly, tool]);

  if (!base || size.w === 0) return null;
  const s = size.w / (rotation % 180 === 0 ? base.w : base.h);
  const geom = makeGeometry(host, page, base.w, base.h, rotation);

  const setD = (d: Draft | null) => {
    draftRef.current = d;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setDraft(draftRef.current));
  };

  const selectedHere = anns.filter((a) => selection.includes(a.id));
  const selBox = selectedHere.length ? unionRects(selectedHere.map(bbox)) : null;
  const canMove = selectedHere.length > 0 && selectedHere.every(isMovable);

  const pt = (e: { clientX: number; clientY: number; pressure?: number; pointerType?: string }): number[] => {
    const [x, y] = geom.toBase(e.clientX, e.clientY);
    const p = pressure && e.pointerType === "pen" && e.pressure ? e.pressure : 0.5;
    return [x, y, p];
  };

  const commitAdd = (a: Annotation, select = false) => {
    ann.commit({ add: [a] });
    if (select) setSelection([a.id]);
  };

  const now = () => Date.now();

  const onPointerDown = (e: ReactPointerEvent<Element>) => {
    if (e.target !== e.currentTarget && (e.target as Element).closest?.(".veyra-frame, textarea")) return;
    if (penOnly && e.pointerType === "touch" && tool !== "hand") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activePointer.current !== null) return; // palm rejection: one stroke at a time
    const [x, y] = pt(e);
    const style = styleFor(tool);
    switch (tool) {
      case "pen":
      case "highlighter":
        setD({ kind: "ink", points: [pt(e)] });
        break;
      case "eraser": {
        const hit = anns.filter((a) => hitTest(a, x, y, 6 / s)).map((a) => a.id);
        setD({ kind: "erase", ids: hit });
        break;
      }
      case "lasso":
        setD({ kind: "lasso", points: [[x, y]] });
        break;
      case "rect":
      case "ellipse":
      case "line":
      case "arrow":
        setD({ kind: "shape", type: tool, x1: x, y1: y, x2: x, y2: y });
        break;
      case "snip":
      case "redact":
      case "text":
        setD({ kind: "box", purpose: tool, x1: x, y1: y, x2: x, y2: y });
        break;
      case "note": {
        const a: Annotation = { id: newId(), type: "note", page, x: x - 10, y: y - 10, text: "", color: style.color, opacity: 1, created: now(), updated: now() };
        commitAdd(a, true);
        ctx.setNoteEditor({ id: a.id, field: "text" });
        if (returnToSelect) setTool("select");
        return;
      }
      case "place": {
        const p = ctx.placement;
        if (!p) return;
        if (p.kind === "image" && p.src) {
          const a: ImageAnnotation = { id: newId(), type: "image", page, x: x - p.w / 2, y: y - p.h / 2, w: p.w, h: p.h, src: p.src, signature: p.signature, color: "#000000", opacity: 1, created: now(), updated: now() };
          commitAdd(a, true);
        } else if (p.text !== undefined) {
          const fs = p.fontSize ?? 12;
          const a: TextAnnotation = { id: newId(), type: "text", page, x: x - 2, y: y - fs * 0.8, w: p.w, h: p.h, text: p.text, fontSize: fs, color: styleFor("text").color, opacity: 1, created: now(), updated: now() };
          commitAdd(a, true);
        }
        ctx.setPlacement(null);
        setTool("select");
        return;
      }
      case "hand":
        setD({ kind: "pan", sx: e.clientX, sy: e.clientY, left: ctx.container.scrollLeft, top: ctx.container.scrollTop });
        host.style.cursor = "grabbing";
        break;
      default:
        return;
    }
    activePointer.current = e.pointerId;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e: ReactPointerEvent<Element>) => {
    const d = draftRef.current;
    if (!d || activePointer.current !== e.pointerId) return;
    switch (d.kind) {
      case "ink": {
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
        const pts = [...d.points, ...events.map((ev) => pt(ev))];
        setD({ ...d, points: pts });
        break;
      }
      case "erase": {
        const [x, y] = pt(e);
        const hit = anns.filter((a) => !d.ids.includes(a.id) && hitTest(a, x, y, 6 / s)).map((a) => a.id);
        if (hit.length) setD({ ...d, ids: [...d.ids, ...hit] });
        break;
      }
      case "lasso": {
        const [x, y] = pt(e);
        setD({ ...d, points: [...d.points, [x, y]] });
        break;
      }
      case "shape": {
        let [x, y] = pt(e);
        if (e.shiftKey) {
          const dx = x - d.x1;
          const dy = y - d.y1;
          if (d.type === "line" || d.type === "arrow") {
            const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
            const len = Math.hypot(dx, dy);
            x = d.x1 + Math.cos(ang) * len;
            y = d.y1 + Math.sin(ang) * len;
          } else {
            const m = Math.max(Math.abs(dx), Math.abs(dy));
            x = d.x1 + Math.sign(dx || 1) * m;
            y = d.y1 + Math.sign(dy || 1) * m;
          }
        }
        setD({ ...d, x2: x, y2: y });
        break;
      }
      case "box": {
        const [x, y] = pt(e);
        setD({ ...d, x2: x, y2: y });
        break;
      }
      case "move": {
        const [x, y] = pt(e);
        setD({ ...d, dx: x - d.sx, dy: y - d.sy });
        break;
      }
      case "resize": {
        const [x, y] = pt(e);
        const [ax, ay] = d.anchor;
        let w = Math.max(4, Math.abs(x - ax));
        let h = Math.max(4, Math.abs(y - ay));
        if (d.keepAspect || e.shiftKey) {
          const ratio = d.from.w / (d.from.h || 1);
          if (w / h > ratio) h = w / ratio;
          else w = h * ratio;
        }
        const box = { x: x < ax ? ax - w : ax, y: y < ay ? ay - h : ay, w, h };
        setD({ ...d, box });
        break;
      }
      case "pan":
        ctx.container.scrollLeft = d.left - (e.clientX - d.sx);
        ctx.container.scrollTop = d.top - (e.clientY - d.sy);
        break;
    }
  };

  const finish = (e: ReactPointerEvent<Element>) => {
    const d = draftRef.current;
    if (activePointer.current !== e.pointerId) return;
    activePointer.current = null;
    setD(null);
    if (!d) return;
    const style = styleFor(tool);
    switch (d.kind) {
      case "ink": {
        const points = d.points.length === 1 ? [d.points[0], [d.points[0][0] + 0.1, d.points[0][1] + 0.1, d.points[0][2]]] : d.points;
        const a: InkAnnotation = {
          id: newId(),
          type: "ink",
          page,
          points: points.map(([x, y, p]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round((p ?? 0.5) * 100) / 100]),
          width: style.width,
          highlighter: tool === "highlighter",
          color: style.color,
          opacity: style.opacity,
          created: now(),
          updated: now(),
        };
        commitAdd(a);
        break;
      }
      case "erase":
        if (d.ids.length) ann.commit({ remove: d.ids });
        break;
      case "lasso": {
        const moved = d.points.length > 3;
        if (!moved) {
          const [x, y] = d.points[0];
          const hit = [...anns].reverse().find((a) => hitTest(a, x, y, 5 / s));
          setSelection(hit ? [hit.id] : []);
        } else setSelection(anns.filter((a) => inLasso(a, d.points)).map((a) => a.id));
        break;
      }
      case "shape": {
        if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < 3) break;
        const a: ShapeAnnotation = { id: newId(), type: d.type, page, x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, width: style.width, fill: null, color: style.color, opacity: style.opacity, created: now(), updated: now() };
        commitAdd(a, true);
        if (returnToSelect) setTool("select");
        break;
      }
      case "box": {
        const r = normRect(d.x1, d.y1, d.x2, d.y2);
        if (d.purpose === "text") {
          const fs = styleFor("text").width;
          const box = r.w < 8 ? { x: d.x1, y: d.y1 - fs * 0.7, w: 200, h: fs * 1.5 + 6 } : { ...r, h: Math.max(r.h, fs * 1.5 + 6) };
          const a: TextAnnotation = { id: newId(), type: "text", page, ...box, text: "", fontSize: fs, color: styleFor("text").color, opacity: 1, background: null, created: now(), updated: now() };
          commitAdd(a, true);
          ctx.setEditingId(a.id);
          if (returnToSelect) setTool("select");
        } else if (r.w > 3 && r.h > 3) {
          if (d.purpose === "snip") ctx.setSnip({ page, rect: r });
          else commitAdd({ id: newId(), type: "redact", page, rects: [r], color: "#000000", opacity: 1, created: now(), updated: now() });
        }
        break;
      }
      case "move": {
        if (Math.hypot(d.dx, d.dy) < 0.5) break;
        ann.commit({ update: selectedHere.map((a) => ({ ...translate(a, d.dx, d.dy), updated: now() })) });
        break;
      }
      case "resize": {
        ann.commit({ update: selectedHere.map((a) => ({ ...transformBox(a, d.from, d.box), updated: now() })) });
        break;
      }
      case "pan":
        host.style.cursor = "grab";
        break;
    }
  };

  // Selection frame interactions (work with Select and Lasso tools).
  const startMove = (e: ReactPointerEvent) => {
    if (!canMove || e.button !== 0) return;
    e.stopPropagation();
    const [x, y] = pt(e);
    setD({ kind: "move", sx: x, sy: y, dx: 0, dy: 0 });
    activePointer.current = e.pointerId;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const startResize = (e: ReactPointerEvent, corner: number) => {
    if (!selBox || !canMove) return;
    e.stopPropagation();
    const b = selBox;
    const corners: Array<[number, number]> = [
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
      [b.x + b.w, b.y],
      [b.x, b.y],
    ];
    const keepAspect = selectedHere.length === 1 && selectedHere[0].type === "image";
    setD({ kind: "resize", anchor: corners[corner], from: b, box: b, keepAspect });
    activePointer.current = e.pointerId;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  // Annotations being moved or resized are drawn at their new position while dragging.
  const shown = anns.map((a) => {
    if (!selection.includes(a.id) || !draft) return a;
    if (draft.kind === "move") return translate(a, draft.dx, draft.dy);
    if (draft.kind === "resize") return transformBox(a, draft.from, draft.box);
    return a;
  });
  const erasing = draft?.kind === "erase" ? draft.ids : [];
  const liveBox =
    selBox && draft?.kind === "move"
      ? { ...selBox, x: selBox.x + draft.dx, y: selBox.y + draft.dy }
      : selBox && draft?.kind === "resize"
        ? draft.box
        : selBox;
  const handle = 7 / s;
  const style = styleFor(tool);
  const editing = editingId ? (anns.find((a) => a.id === editingId) as TextAnnotation | undefined) : undefined;

  return (
    <div
      className="veyra-ann-world"
      style={{ width: base.w, height: base.h, transform: worldTransform(base.w, base.h, rotation, s) }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      <svg width={base.w} height={base.h} viewBox={`0 0 ${base.w} ${base.h}`} className="veyra-ann-svg">
        {shown.map((a) =>
          a.id === editingId ? null : (
            <g key={a.id} opacity={erasing.includes(a.id) ? 0.2 : 1}>
              <AnnotationShape a={a} opts={{ smoothing, pressure }} />
            </g>
          ),
        )}

        {draft?.kind === "ink" && (
          <AnnotationShape
            a={{ id: "draft", type: "ink", page, points: draft.points, width: style.width, highlighter: tool === "highlighter", color: style.color, opacity: style.opacity, created: 0, updated: 0 }}
            opts={{ smoothing, pressure }}
          />
        )}
        {draft?.kind === "shape" && (
          <AnnotationShape
            a={{ id: "draft", type: draft.type, page, x1: draft.x1, y1: draft.y1, x2: draft.x2, y2: draft.y2, width: style.width, color: style.color, opacity: style.opacity, created: 0, updated: 0 }}
          />
        )}
        {draft?.kind === "lasso" && (
          <path
            d={draft.points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ")}
            fill="color-mix(in srgb, var(--accent) 10%, transparent)"
            stroke="var(--accent)"
            strokeWidth={1.2 / s}
            strokeDasharray={`${4 / s} ${3 / s}`}
          />
        )}
        {draft?.kind === "box" && (
          <rect
            {...(({ x, y, w, h }) => ({ x, y, width: w, height: h }))(normRect(draft.x1, draft.y1, draft.x2, draft.y2))}
            fill={draft.purpose === "redact" ? "rgba(229,72,77,0.18)" : "color-mix(in srgb, var(--accent) 8%, transparent)"}
            stroke={draft.purpose === "redact" ? "#e5484d" : "var(--accent)"}
            strokeWidth={1.2 / s}
            strokeDasharray={`${5 / s} ${3 / s}`}
          />
        )}
        {snip && snip.page === page && (
          <rect
            x={snip.rect.x}
            y={snip.rect.y}
            width={snip.rect.w}
            height={snip.rect.h}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5 / s}
            strokeDasharray={`${5 / s} ${3 / s}`}
          />
        )}
        {flash && flash.page === page && (
          <rect
            key={flash.key}
            className="veyra-flash"
            x={flash.rect.x - 3}
            y={flash.rect.y - 3}
            width={flash.rect.w + 6}
            height={flash.rect.h + 6}
            rx={3}
          />
        )}
        {liveBox && (
          <g className="veyra-frame">
            <rect
              x={liveBox.x - 2 / s}
              y={liveBox.y - 2 / s}
              width={liveBox.w + 4 / s}
              height={liveBox.h + 4 / s}
              fill="transparent"
              stroke="var(--accent)"
              strokeWidth={1.4 / s}
              strokeDasharray={canMove ? undefined : `${4 / s} ${3 / s}`}
              style={{ pointerEvents: "all", cursor: canMove ? "move" : "default" }}
              onPointerDown={startMove}
              onDoubleClick={() => {
                const one = selectedHere.length === 1 ? selectedHere[0] : null;
                if (one?.type === "text") ctx.setEditingId(one.id);
                else if (one) ctx.setNoteEditor({ id: one.id, field: one.type === "note" ? "text" : "note" });
              }}
            />
            {canMove &&
              [
                [liveBox.x, liveBox.y],
                [liveBox.x + liveBox.w, liveBox.y],
                [liveBox.x, liveBox.y + liveBox.h],
                [liveBox.x + liveBox.w, liveBox.y + liveBox.h],
              ].map(([hx, hy], i) => (
                <rect
                  key={i}
                  x={hx - handle / 2}
                  y={hy - handle / 2}
                  width={handle}
                  height={handle}
                  rx={1.5 / s}
                  fill="var(--elevated)"
                  stroke="var(--accent)"
                  strokeWidth={1.2 / s}
                  style={{ pointerEvents: "all", cursor: i === 0 || i === 3 ? "nwse-resize" : "nesw-resize" }}
                  onPointerDown={(e) => startResize(e, i)}
                />
              ))}
          </g>
        )}
      </svg>
      {editing && <TextEditor a={editing} scale={s} />}
    </div>
  );
}

function TextEditor({ a, scale }: { a: TextAnnotation; scale: number }) {
  const { ann, setEditingId } = useReader();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(a.text);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const commit = () => {
    const text = value.replace(/\s+$/, "");
    setEditingId(null);
    if (!text) ann.commit({ remove: [a.id] });
    else if (text !== a.text) {
      const el = ref.current;
      const h = el ? Math.max(a.h, el.scrollHeight / 1) : a.h;
      ann.commit({ update: [{ ...a, text, h, updated: Date.now() }] });
    }
  };

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        const el = e.target;
        el.style.height = "auto";
        el.style.height = `${Math.max(a.h, el.scrollHeight)}px`;
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      spellCheck
      className="veyra-text-editor"
      style={{
        left: a.x,
        top: a.y,
        width: a.w,
        minHeight: a.h,
        fontSize: a.fontSize,
        lineHeight: 1.25,
        color: a.color,
        fontWeight: a.bold ? 700 : 400,
        background: a.background ?? "rgba(255,255,255,0.85)",
        outlineWidth: 1.5 / scale,
      }}
    />
  );
}
