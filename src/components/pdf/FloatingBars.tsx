import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Bold,
  Copy,
  CopyPlus,
  Ellipsis,
  Highlighter,
  ImageDown,
  Images,
  Link2,
  MessageSquareText,
  PaintBucket,
  Scissors,
  Search,
  Send,
  SquareDashed,
  Stamp,
  Strikethrough,
  Trash2,
  Underline,
  Waves,
  X,
} from "lucide-react";
import { placeHint, toast, useApp } from "../../store/app";
import { backend, errorMessage } from "../../lib/backend";
import {
  bbox,
  isMarkup,
  newId,
  translate,
  unionRects,
  type Annotation,
  type MarkupAnnotation,
} from "../../lib/annotations/model";
import { styleFor } from "../../lib/annotations/tools";
import { annotationsSvg, canvasToBlob, svgToCanvas } from "../../lib/annotations/render";
import { writeClipboard, writeClipboardImage } from "../../lib/annotations/clipboard";
import { renderRegion } from "../../lib/pdf";
import { sendToCanvas } from "../../lib/canvas";
import { formatLink, type Rect } from "../../lib/links";
import { stripExtension, baseName } from "../../lib/format";
import { IconButton, MenuPopup, cx, type MenuEntry } from "../ui/controls";
import { pageGeometry, selectionRects } from "./geometry";
import { useReader } from "./context";

function useMainRect() {
  const { main } = useReader();
  return useCallback(() => main.getBoundingClientRect(), [main]);
}

/** Positions a bar above (or below) a client rectangle, inside the reader. */
function Bar({ anchor, children, label }: { anchor: DOMRect; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const mainRect = useMainRect()();
  const [pos, setPos] = useState({ left: 0, top: 0, visible: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top = anchor.top - mainRect.top - h - 10;
    if (top < 8) top = anchor.bottom - mainRect.top + 10;
    let left = anchor.left - mainRect.left + anchor.width / 2 - w / 2;
    left = Math.max(8, Math.min(left, mainRect.width - w - 8));
    top = Math.max(8, Math.min(top, mainRect.height - h - 8));
    setPos({ left, top, visible: true });
  }, [anchor.top, anchor.left, anchor.width, anchor.bottom, mainRect.top, mainRect.left, mainRect.width, mainRect.height]);
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        // Keep the text selection alive when pressing buttons, but let fields take focus.
        if (!(e.target as HTMLElement).closest("textarea, input")) e.preventDefault();
      }}
      className="glass anim-pop absolute z-30 flex items-center gap-0.5 rounded-xl border border-border bg-elevated p-1 shadow-[var(--shadow)]"
      style={{ left: pos.left, top: pos.top, visibility: pos.visible ? "visible" : "hidden" }}
    >
      {children}
    </div>
  );
}

function Swatch({ color, active, onClick, label }: { color: string; active?: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={label ?? color}
      title={label ?? color}
      onClick={onClick}
      className={cx(
        "h-5 w-5 shrink-0 rounded-full border border-black/15 transition-transform hover:scale-110",
        active && "ring-2 ring-accent ring-offset-1 ring-offset-elevated",
      )}
      style={{ background: color }}
    />
  );
}

const Sep = () => <div className="mx-0.5 h-5 w-px bg-border" />;

// ---------------------------------------------------------------- text selection

export function createMarkupFromSelection(
  ctx: ReturnType<typeof useReader>,
  type: MarkupAnnotation["type"],
  color?: string,
): MarkupAnnotation[] {
  const groups = selectionRects(ctx.viewer, ctx.container);
  if (!groups.length) return [];
  const style = styleFor(type === "redact" ? "highlight" : type);
  const now = Date.now();
  const created: MarkupAnnotation[] = groups
    .filter((g) => g.rects.length)
    .map((g) => ({
      id: newId(),
      type,
      page: g.page,
      rects: g.rects,
      text: groups.length === 1 ? g.text : g.text,
      color: type === "redact" ? "#000000" : (color ?? style.color),
      opacity: type === "redact" ? 1 : style.opacity,
      created: now,
      updated: now,
    }));
  if (created.length) ctx.ann.commit({ add: created });
  window.getSelection()?.removeAllRanges();
  return created;
}

export function TextSelectionBar() {
  const ctx = useReader();
  const tool = useApp((s) => s.tool);
  const highlightColors = useApp((s) => s.settings.highlightColors);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const { container } = ctx;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  // Show the bar for selections inside this document; markup tools apply immediately.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount || !container.contains(sel.anchorNode)) {
          setAnchor(null);
          return;
        }
        const r = sel.getRangeAt(0).getBoundingClientRect();
        setAnchor(r.width || r.height ? r : null);
      });
    };
    const onUp = () => {
      const t = useApp.getState().tool;
      if (t === "highlight" || t === "underline" || t === "strike" || t === "squiggly") {
        requestAnimationFrame(() => createMarkupFromSelection(ctxRef.current, t));
      } else update();
    };
    document.addEventListener("selectionchange", update);
    container.addEventListener("pointerup", onUp);
    container.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", update);
      container.removeEventListener("pointerup", onUp);
      container.removeEventListener("scroll", update);
    };
  }, [container]);

  if (!anchor || (tool !== "select" && tool !== "hand")) return null;
  const text = () => window.getSelection()?.toString() ?? "";
  const first = () => selectionRects(ctx.viewer, ctx.container)[0];

  const comment = () => {
    const [a] = createMarkupFromSelection(ctx, "highlight");
    if (a) {
      ctx.setSelection([a.id]);
      ctx.setNoteEditor({ id: a.id, field: "note" });
    }
  };
  const copyLink = () => {
    const g = first();
    if (g) ctx.copyLink({ page: g.page, rect: unionRects(g.rects), text: text() });
  };
  const toCanvas = () => {
    const g = first();
    if (!g) return;
    const quote = text().replace(/\s+/g, " ").trim();
    const link = ctx.linkFor({ page: g.page, rect: unionRects(g.rects), text: quote });
    sendToCanvas({ kind: "note", w: 300, h: 160, text: `> ${quote}\n\n[${ctx.title}, p. ${g.page}](${link})` });
    window.getSelection()?.removeAllRanges();
  };

  const more: MenuEntry[] = [
    { label: "Squiggly underline", icon: <Waves size={15} />, onSelect: () => createMarkupFromSelection(ctx, "squiggly") },
    { label: "Mark for redaction", icon: <SquareDashed size={15} />, onSelect: () => createMarkupFromSelection(ctx, "redact") },
    "divider",
    { label: "Find in document", icon: <Search size={15} />, onSelect: () => ctx.bus.dispatch("veyra:find", { query: text() }) },
  ];

  return (
    <Bar anchor={anchor} label="Text selection">
      <IconButton size="sm" label="Highlight" onClick={() => createMarkupFromSelection(ctx, "highlight")}>
        <Highlighter size={15} style={{ color: styleFor("highlight").color }} />
      </IconButton>
      <div className="flex items-center gap-1 px-1">
        {highlightColors.slice(0, 5).map((c) => (
          <Swatch key={c} color={c} label={`Highlight ${c}`} onClick={() => createMarkupFromSelection(ctx, "highlight", c)} />
        ))}
      </div>
      <Sep />
      <IconButton size="sm" label="Underline" onClick={() => createMarkupFromSelection(ctx, "underline")}>
        <Underline size={15} />
      </IconButton>
      <IconButton size="sm" label="Strikethrough" onClick={() => createMarkupFromSelection(ctx, "strike")}>
        <Strikethrough size={15} />
      </IconButton>
      <IconButton size="sm" label="Comment" onClick={comment}>
        <MessageSquareText size={15} />
      </IconButton>
      <Sep />
      <IconButton size="sm" label="Copy (Ctrl+C)" onClick={() => writeClipboard(text()).then(() => toast("Copied", "success"))}>
        <Copy size={15} />
      </IconButton>
      <IconButton size="sm" label="Copy link to this text" onClick={copyLink}>
        <Link2 size={15} />
      </IconButton>
      <IconButton size="sm" label="Send to canvas" onClick={toCanvas}>
        <Send size={15} />
      </IconButton>
      <IconButton size="sm" label="More" onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}>
        <Ellipsis size={15} />
      </IconButton>
      {menu && <MenuPopup point={menu} items={more} onClose={() => setMenu(null)} />}
    </Bar>
  );
}

// ---------------------------------------------------------------- annotation selection

export async function annotationsPng(anns: Annotation[], scale = 3): Promise<{ blob: Blob; box: Rect }> {
  const raw = unionRects(anns.map(bbox));
  const box = { x: raw.x - 4, y: raw.y - 4, w: raw.w + 8, h: raw.h + 8 };
  const svg = annotationsSvg(anns, box, scale);
  const canvas = await svgToCanvas(svg, box.w * scale, box.h * scale);
  const blob = await canvasToBlob(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return { blob, box };
}

export function AnnotationSelectionBar() {
  const ctx = useReader();
  const { ann, selection, viewer, container } = ctx;
  const penColors = useApp((s) => s.settings.penColors);
  const highlightColors = useApp((s) => s.settings.highlightColors);
  const [, setTick] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);

  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    container.addEventListener("scroll", bump, { passive: true });
    const un = ann.subscribe(bump);
    return () => {
      container.removeEventListener("scroll", bump);
      un();
    };
  }, [container, ann]);

  const selected = selection.map((id) => ann.get(id)).filter((a): a is Annotation => !!a);
  if (!selected.length || ctx.editingId) return null;
  const rects = selected
    .map((a) => pageGeometry(viewer, a.page)?.rectToClient(bbox(a)))
    .filter((r): r is DOMRect => !!r);
  if (!rects.length) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  const anchor = new DOMRect(left, top, right - left, bottom - top);

  const highlighterLike = selected.every((a) => a.type === "highlight" || (a.type === "ink" && a.highlighter));
  const palette = highlighterLike ? highlightColors : penColors;
  const single = selected.length === 1 ? selected[0] : null;
  const update = (fn: (a: Annotation) => Annotation) =>
    ann.commit({ update: selected.map((a) => ({ ...fn(a), updated: Date.now() })) });
  const sized = selected.filter((a) => a.type === "ink" || a.type === "rect" || a.type === "ellipse" || a.type === "line" || a.type === "arrow");
  const texts = selected.filter((a) => a.type === "text");
  const shapes = selected.filter((a) => a.type === "rect" || a.type === "ellipse");
  const first = selected[0];

  const copyImage = async () => {
    try {
      const { blob } = await annotationsPng(selected);
      await writeClipboardImage(blob);
      toast("Copied as image", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };
  const toCanvas = async () => {
    const markup = selected.filter(isMarkup);
    const link = ctx.linkFor({ page: first.page, rect: unionRects(selected.map(bbox)), text: markup[0]?.text });
    if (markup.length === selected.length && markup.some((m) => m.text)) {
      const quote = markup.map((m) => m.text).join(" … ");
      sendToCanvas({ kind: "note", w: 300, h: 160, text: `> ${quote}\n\n[${ctx.title}, p. ${first.page}](${link})` });
      return;
    }
    const { blob, box } = await annotationsPng(selected);
    const src = await new Promise<string>((res) => {
      const reader = new FileReader();
      reader.onload = () => res(reader.result as string);
      reader.readAsDataURL(blob);
    });
    sendToCanvas({ kind: "image", w: Math.min(420, box.w * 1.3), h: Math.min(420, box.w * 1.3) * (box.h / box.w), src, ref: { file: ctx.path, page: first.page, rect: box } });
  };

  const more: MenuEntry[] = [
    { label: "Copy", icon: <Copy size={15} />, shortcut: "Ctrl+C", onSelect: () => ctx.copyAnnotations(selected, false) },
    { label: "Cut", icon: <Scissors size={15} />, shortcut: "Ctrl+X", onSelect: () => ctx.copyAnnotations(selected, true) },
    {
      label: "Duplicate",
      icon: <CopyPlus size={15} />,
      shortcut: "Ctrl+D",
      disabled: selected.some(isMarkup),
      onSelect: () => {
        const moved = selected.map((a) => ({ ...translate(a, 12, 12), id: newId(), created: Date.now(), updated: Date.now() }));
        ann.commit({ add: moved });
        ctx.setSelection(moved.map((a) => a.id));
      },
    },
    { label: "Copy as image", icon: <Images size={15} />, onSelect: copyImage },
    {
      label: "Copy link",
      icon: <Link2 size={15} />,
      onSelect: () => ctx.copyLink({ page: first.page, rect: unionRects(selected.filter((a) => a.page === first.page).map(bbox)) }),
    },
    { label: "Send to canvas", icon: <Send size={15} />, onSelect: toCanvas },
    "divider",
    { label: "Delete", icon: <Trash2 size={15} />, shortcut: "Del", danger: true, onSelect: () => ann.commit({ remove: selection }) },
  ];

  return (
    <Bar anchor={anchor} label="Annotation">
      <div className="flex items-center gap-1 px-1">
        {palette.slice(0, 6).map((c) => (
          <Swatch key={c} color={c} active={selected.every((a) => a.color === c)} onClick={() => update((a) => ({ ...a, color: c }))} />
        ))}
      </div>
      {(sized.length > 0 || texts.length > 0) && (
        <>
          <Sep />
          <IconButton
            size="sm"
            label="Thinner / smaller"
            onClick={() =>
              update((a) =>
                a.type === "text"
                  ? { ...a, fontSize: Math.max(6, a.fontSize - 1) }
                  : "width" in a
                    ? { ...a, width: Math.max(0.5, Math.round((a.width / 1.25) * 10) / 10) }
                    : a,
              )
            }
          >
            <span className="text-[15px] leading-none">−</span>
          </IconButton>
          <IconButton
            size="sm"
            label="Thicker / larger"
            onClick={() =>
              update((a) =>
                a.type === "text"
                  ? { ...a, fontSize: Math.min(96, a.fontSize + 1) }
                  : "width" in a
                    ? { ...a, width: Math.min(60, Math.round(a.width * 1.25 * 10) / 10) }
                    : a,
              )
            }
          >
            <span className="text-[15px] leading-none">+</span>
          </IconButton>
        </>
      )}
      {texts.length > 0 && (
        <IconButton size="sm" label="Bold" active={texts.every((t) => t.type === "text" && t.bold)} onClick={() => update((a) => (a.type === "text" ? { ...a, bold: !a.bold } : a))}>
          <Bold size={15} />
        </IconButton>
      )}
      {shapes.length > 0 && (
        <IconButton
          size="sm"
          label="Fill"
          active={shapes.every((a) => (a.type === "rect" || a.type === "ellipse") && !!a.fill)}
          onClick={() => update((a) => (a.type === "rect" || a.type === "ellipse" ? { ...a, fill: a.fill ? null : `${a.color}33` } : a))}
        >
          <PaintBucket size={15} />
        </IconButton>
      )}
      <div className="relative">
        <IconButton size="sm" label="Opacity" active={styleOpen} onClick={() => setStyleOpen((o) => !o)}>
          <span className="text-[11px] font-semibold">{Math.round(first.opacity * 100)}%</span>
        </IconButton>
        {styleOpen && (
          <div className="glass absolute left-1/2 top-9 z-40 w-44 -translate-x-1/2 rounded-lg border border-border bg-elevated p-3 shadow-[var(--shadow)]">
            <label className="flex flex-col gap-2 text-[12px] text-muted">
              Opacity
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(first.opacity * 100)}
                onChange={(e) => update((a) => ({ ...a, opacity: Number(e.target.value) / 100 }))}
                className="accent-[var(--accent)]"
              />
            </label>
          </div>
        )}
      </div>
      <Sep />
      <IconButton
        size="sm"
        label={single?.type === "note" ? "Edit note" : "Comment"}
        onClick={() => single && ctx.setNoteEditor({ id: single.id, field: single.type === "note" ? "text" : "note" })}
        disabled={!single}
      >
        <MessageSquareText size={15} />
      </IconButton>
      <IconButton size="sm" label="Delete (Del)" onClick={() => ann.commit({ remove: selection })}>
        <Trash2 size={15} />
      </IconButton>
      <IconButton size="sm" label="More" onClick={(e) => setMenu({ x: e.clientX, y: e.clientY })}>
        <Ellipsis size={15} />
      </IconButton>
      {menu && <MenuPopup point={menu} items={more} onClose={() => setMenu(null)} />}
    </Bar>
  );
}

// ---------------------------------------------------------------- snip / crop

async function snipBlob(ctx: ReturnType<typeof useReader>, page: number, rect: Rect, withAnnotations = true): Promise<Blob> {
  const scale = 3;
  const canvas = await renderRegion(ctx.doc, page, rect, scale);
  if (withAnnotations) {
    const anns = ctx.ann.onPage(page).filter((a) => a.type !== "redact");
    if (anns.length) {
      const svg = annotationsSvg(anns, rect, scale);
      const layer = await svgToCanvas(svg, canvas.width, canvas.height);
      canvas.getContext("2d")!.drawImage(layer, 0, 0);
    }
  }
  const blob = await canvasToBlob(canvas);
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}

const blobToDataUrlRaw = (blob: Blob) =>
  new Promise<string>((res) => {
    const reader = new FileReader();
    reader.onload = () => res(reader.result as string);
    reader.readAsDataURL(blob);
  });

export function SnipBar() {
  const ctx = useReader();
  const { snip, setSnip, viewer, container } = ctx;
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    container.addEventListener("scroll", bump, { passive: true });
    return () => container.removeEventListener("scroll", bump);
  }, [container]);
  if (!snip) return null;
  const anchor = pageGeometry(viewer, snip.page)?.rectToClient(snip.rect);
  if (!anchor) return null;

  const run = async (fn: (blob: Blob) => Promise<void>) => {
    setBusy(true);
    try {
      await fn(await snipBlob(ctx, snip.page, snip.rect));
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const link = ctx.linkFor({ page: snip.page, rect: snip.rect });

  return (
    <Bar anchor={anchor} label="Captured area">
      <span className="px-2 text-[12px] font-medium text-muted">Capture</span>
      <IconButton
        size="sm"
        label="Copy image"
        disabled={busy}
        onClick={() =>
          run(async (blob) => {
            await writeClipboardImage(blob, formatLink({ file: ctx.path, page: snip.page, rect: snip.rect }, "markdown", `${ctx.title}, p. ${snip.page}`));
            toast("Area copied as image", "success");
          })
        }
      >
        <Copy size={15} />
      </IconButton>
      <IconButton
        size="sm"
        label="Save as PNG…"
        disabled={busy}
        onClick={() =>
          run(async (blob) => {
            const dest = await save({
              title: "Save capture",
              defaultPath: `${stripExtension(baseName(ctx.path))} p${snip.page}.png`,
              filters: [{ name: "PNG image", extensions: ["png"] }],
            });
            if (!dest) return;
            await backend.writeFile(dest, new Uint8Array(await blob.arrayBuffer()));
            toast("Capture saved", "success");
          })
        }
      >
        <ImageDown size={15} />
      </IconButton>
      <IconButton
        size="sm"
        label="Send to canvas"
        disabled={busy}
        onClick={() =>
          run(async (blob) => {
            const src = await blobToDataUrlRaw(blob);
            const w = Math.min(460, snip.rect.w * 1.4);
            await sendToCanvas({ kind: "page", w, h: w * (snip.rect.h / snip.rect.w) + 30, ref: { file: ctx.path, page: snip.page, rect: snip.rect }, title: `${ctx.title}, p. ${snip.page}`, src });
          })
        }
      >
        <Send size={15} />
      </IconButton>
      <IconButton
        size="sm"
        label="Place as image on the page"
        disabled={busy}
        onClick={() =>
          run(async (blob) => {
            const src = await blobToDataUrlRaw(blob);
            ctx.setPlacement({ kind: "image", src, w: snip.rect.w, h: snip.rect.h, label: "Captured area" });
            useApp.setState({ tool: "place" });
            setSnip(null);
            placeHint("Click where the capture should go");
          })
        }
      >
        <Stamp size={15} />
      </IconButton>
      <IconButton
        size="sm"
        label="Copy link to this area"
        onClick={() => {
          ctx.copyLink({ page: snip.page, rect: snip.rect });
        }}
      >
        <Link2 size={15} />
      </IconButton>
      <Sep />
      <IconButton size="sm" label="Close (Esc)" onClick={() => setSnip(null)}>
        <X size={15} />
      </IconButton>
      <span className="sr-only">{link}</span>
    </Bar>
  );
}

// ---------------------------------------------------------------- note editor

export function NotePopover() {
  const ctx = useReader();
  const { noteEditor, setNoteEditor, ann, viewer } = ctx;
  const target = noteEditor ? ann.get(noteEditor.id) : undefined;
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!target || !noteEditor) return;
    setValue(noteEditor.field === "text" && target.type === "note" ? target.text : (target.note ?? ""));
    requestAnimationFrame(() => ref.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteEditor?.id, noteEditor?.field]);

  if (!noteEditor || !target) return null;
  const anchor = pageGeometry(viewer, target.page)?.rectToClient(bbox(target));
  if (!anchor) return null;

  const commit = () => {
    const text = value.trimEnd();
    if (noteEditor.field === "text" && target.type === "note") {
      if (!text && !target.text) ann.commit({ remove: [target.id] });
      else if (text !== target.text) ann.commit({ update: [{ ...target, text, updated: Date.now() }] });
    } else if (text !== (target.note ?? "")) {
      ann.commit({ update: [{ ...target, note: text || undefined, updated: Date.now() }] });
    }
    setNoteEditor(null);
  };

  return (
    <Bar anchor={anchor} label="Note">
      <div className="veyra-note-pop flex w-[300px] flex-col gap-2 p-1.5">
        <div className="flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-wide text-subtle">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: target.color }} />
          {target.type === "note" ? "Note" : "Comment"} · page {target.page}
        </div>
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
              e.preventDefault();
              commit();
            }
          }}
          rows={5}
          placeholder="Write a note… Paste veyra:// links to connect ideas."
          className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-text outline-none focus:border-accent"
        />
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              ann.commit({ remove: [target.id] });
              setNoteEditor(null);
            }}
            className="rounded-md px-2 py-1 text-[12px] text-danger hover:bg-hover"
          >
            Delete {target.type === "note" ? "note" : "annotation"}
          </button>
          <button type="button" onClick={commit} className="rounded-md bg-accent px-3 py-1 text-[12px] font-medium text-accent-fg">
            Done
          </button>
        </div>
      </div>
    </Bar>
  );
}

export { snipBlob };
