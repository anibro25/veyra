import { useEffect, useRef, useState } from "react";
import { ChevronDown, Copy, CopyPlus, FileDown, FilePlus2, RotateCcw, RotateCw, Trash2, X } from "lucide-react";
import { renderThumbnailUrl, RenderQueue, type PDFDocumentProxy } from "../../lib/pdf";
import { TEMPLATE_LABELS, type Template } from "../../lib/pdfops";
import { Divider, IconButton, Menu, cx } from "../ui/controls";

export interface PageOps {
  rotate: (pages: number[], delta: 90 | -90) => void;
  remove: (pages: number[]) => void;
  duplicate: (pages: number[]) => void;
  extract: (pages: number[]) => void;
  insertTemplate: (afterPage: number, template: Template) => void;
  insertFile: (afterPage: number) => void;
  move: (order: number[]) => void;
  copyImage: (page: number) => void;
}

const TILE = 150;

export function OrganizeView({
  doc,
  ops,
  busy,
  onOpenPage,
  onClose,
}: {
  doc: PDFDocumentProxy;
  ops: PageOps;
  busy: boolean;
  onOpenPage: (page: number) => void;
  onClose: () => void;
}) {
  const count = doc.numPages;
  const [selected, setSelected] = useState<number[]>([]);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [drag, setDrag] = useState<{ pages: number[]; x: number; y: number; drop: number | null } | null>(null);
  const tiles = useRef(new Map<number, HTMLDivElement>());
  const queue = useRef(new RenderQueue(3));
  const requested = useRef(new Set<number>());
  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  const down = useRef<{ page: number; x: number; y: number; id: number } | null>(null);

  // Render thumbnails as tiles scroll into view.
  useEffect(() => {
    requested.current.clear();
    setUrls((old) => {
      Object.values(old).forEach((u) => URL.revokeObjectURL(u));
      return {};
    });
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const page = Number((e.target as HTMLElement).dataset.page);
          if (requested.current.has(page)) continue;
          requested.current.add(page);
          queue.current
            .run(() => renderThumbnailUrl(doc, page, TILE))
            .then((url) => {
              if (live) setUrls((u) => ({ ...u, [page]: url }));
              else URL.revokeObjectURL(url);
            })
            .catch(() => requested.current.delete(page));
        }
      },
      { rootMargin: "400px" },
    );
    tiles.current.forEach((el) => io.observe(el));
    return () => {
      live = false;
      io.disconnect();
      queue.current.clear();
    };
  }, [doc]);

  useEffect(() => () => Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        e.stopPropagation();
        setSelected(Array.from({ length: count }, (_, i) => i + 1));
      } else if ((e.key === "Delete" || e.key === "Backspace") && selected.length) {
        e.preventDefault();
        e.stopPropagation();
        ops.remove(selected);
        setSelected([]);
      } else if (e.key === "Escape") {
        e.stopPropagation();
        if (selected.length) setSelected([]);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [count, selected, ops, onClose]);

  const target = selected.length ? selected : [];
  const dropIndexAt = (x: number, y: number): number => {
    let best = count;
    let bestDist = Infinity;
    for (let p = 1; p <= count; p++) {
      const el = tiles.current.get(p);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      for (const [gx, idx] of [
        [r.left, p - 1],
        [r.right, p],
      ] as const) {
        const d = Math.hypot(x - gx, y - (r.top + r.height / 2));
        if (d < bestDist) {
          bestDist = d;
          best = idx;
        }
      }
    }
    return best;
  };

  const finishDrag = () => {
    if (!drag || drag.drop === null) {
      setDrag(null);
      return;
    }
    const moving = [...drag.pages].sort((a, b) => a - b);
    const rest = Array.from({ length: count }, (_, i) => i + 1).filter((p) => !moving.includes(p));
    const insertAt = rest.filter((p) => p <= drag.drop!).length;
    const order = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
    setDrag(null);
    if (order.some((p, i) => p !== i + 1)) {
      ops.move(order);
      setSelected(moving.map((_, i) => insertAt + i + 1));
    }
  };

  const insertMenu = (after: number) =>
    (Object.keys(TEMPLATE_LABELS) as Template[]).map((t) => ({
      label: `${TEMPLATE_LABELS[t]} page`,
      onSelect: () => ops.insertTemplate(after, t),
    }));

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-canvas">
      <div className="glass flex h-11 shrink-0 items-center gap-1 border-b border-border bg-surface px-3">
        <span className="mr-2 text-[13px] font-semibold">Organize pages</span>
        <span className="text-[12px] text-muted">{selected.length ? `${selected.length} selected` : `${count} pages`}</span>
        <Divider />
        <IconButton size="sm" label="Rotate left" disabled={!target.length || busy} onClick={() => ops.rotate(target, -90)}>
          <RotateCcw size={15} />
        </IconButton>
        <IconButton size="sm" label="Rotate right" disabled={!target.length || busy} onClick={() => ops.rotate(target, 90)}>
          <RotateCw size={15} />
        </IconButton>
        <IconButton size="sm" label="Duplicate" disabled={!target.length || busy} onClick={() => ops.duplicate(target)}>
          <CopyPlus size={15} />
        </IconButton>
        <IconButton size="sm" label="Extract to a new PDF…" disabled={!target.length || busy} onClick={() => ops.extract(target)}>
          <FileDown size={15} />
        </IconButton>
        <IconButton size="sm" label="Copy page as image" disabled={target.length !== 1 || busy} onClick={() => ops.copyImage(target[0])}>
          <Copy size={15} />
        </IconButton>
        <IconButton
          size="sm"
          label="Delete pages (Del)"
          disabled={!target.length || busy || target.length >= count}
          onClick={() => {
            ops.remove(target);
            setSelected([]);
          }}
        >
          <Trash2 size={15} />
        </IconButton>
        <Divider />
        <Menu
          items={[
            { heading: "Insert after " + (target.length ? `page ${Math.max(...target)}` : "the last page") },
            ...insertMenu(target.length ? Math.max(...target) : count),
            "divider",
            { label: "PDF or images from file…", onSelect: () => ops.insertFile(target.length ? Math.max(...target) : count) },
          ]}
          trigger={(t) => (
            <button {...t} type="button" disabled={busy} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover disabled:opacity-40">
              <FilePlus2 size={15} /> Insert <ChevronDown size={12} className="text-subtle" />
            </button>
          )}
        />
        <div className="flex-1" />
        {busy && <span className="mr-2 text-[12px] text-muted">Updating…</span>}
        <span className="mr-2 text-[11.5px] text-subtle">Drag to reorder · Ctrl/Shift-click to select · Save to keep changes</span>
        <IconButton size="sm" label="Done (Esc)" onClick={onClose}>
          <X size={16} />
        </IconButton>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto p-6"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) setSelected([]);
        }}
      >
        <div className="grid gap-x-5 gap-y-7" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${TILE + 12}px, 1fr))` }}>
          {Array.from({ length: count }, (_, i) => i + 1).map((page) => {
            const isSel = selected.includes(page);
            const dragging = drag?.pages.includes(page);
            return (
              <div key={page} className="relative flex flex-col items-center">
                {drag?.drop === page - 1 && <div className="absolute -left-3 top-0 h-full w-1 rounded-full bg-accent" />}
                {drag?.drop === page && page === count && <div className="absolute -right-3 top-0 h-full w-1 rounded-full bg-accent" />}
                <div
                  ref={(el) => {
                    if (el) tiles.current.set(page, el);
                    else tiles.current.delete(page);
                  }}
                  data-page={page}
                  role="button"
                  tabIndex={0}
                  aria-label={`Page ${page}`}
                  aria-pressed={isSel}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    down.current = { page, x: e.clientX, y: e.clientY, id: e.pointerId };
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const d = down.current;
                    if (!d || d.id !== e.pointerId) return;
                    if (!drag && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
                    const pages = drag?.pages ?? (selected.includes(d.page) ? selected : [d.page]);
                    setDrag({ pages, x: e.clientX, y: e.clientY, drop: dropIndexAt(e.clientX, e.clientY) });
                  }}
                  onPointerUp={(e) => {
                    const d = down.current;
                    down.current = null;
                    if (drag) {
                      finishDrag();
                      return;
                    }
                    if (!d) return;
                    if (e.ctrlKey || e.metaKey) setSelected(isSel ? selected.filter((p) => p !== page) : [...selected, page]);
                    else if (e.shiftKey && selected.length) {
                      const anchor = selected[selected.length - 1];
                      const [a, b] = anchor < page ? [anchor, page] : [page, anchor];
                      setSelected(Array.from({ length: b - a + 1 }, (_, k) => a + k));
                    } else setSelected([page]);
                  }}
                  onDoubleClick={() => onOpenPage(page)}
                  className={cx(
                    "relative flex items-center justify-center overflow-hidden rounded-[3px] bg-white shadow-[var(--page-shadow)] transition-[box-shadow,opacity] select-none",
                    isSel ? "ring-[3px] ring-accent" : "ring-1 ring-border hover:ring-border-strong",
                    dragging && "opacity-40",
                  )}
                  style={{ width: TILE, minHeight: TILE * 1.2 }}
                >
                  {urls[page] ? (
                    <img src={urls[page]} alt="" draggable={false} className="block w-full" />
                  ) : (
                    <span className="text-[11px] text-subtle">…</span>
                  )}
                </div>
                <span className={cx("mt-2 text-[12px]", isSel ? "font-semibold text-accent" : "text-muted")}>{page}</span>
              </div>
            );
          })}
        </div>
      </div>
      {drag && (
        <div
          className="pointer-events-none fixed z-50 rounded-md bg-accent px-2 py-1 text-[12px] font-medium text-accent-fg shadow-[var(--shadow)]"
          style={{ left: drag.x + 12, top: drag.y + 12 }}
        >
          Moving {drag.pages.length} page{drag.pages.length === 1 ? "" : "s"}
        </div>
      )}
    </div>
  );
}
