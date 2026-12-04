import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ChevronRight,
  Download,
  Ellipsis,
  Link2,
  MessageSquareText,
  PanelLeftClose,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { updateSetting, useApp, openCanvasTab, openLink } from "../../store/app";
import type { SectionId } from "../../lib/types";
import { backend } from "../../lib/backend";
import { linkNeedle, extractLinks, parseLink } from "../../lib/links";
import {
  TYPE_LABELS,
  bbox,
  describe,
  isMarkup,
  type Annotation,
} from "../../lib/annotations/model";
import { IconButton, Menu, MenuPopup, cx, type MenuEntry } from "../ui/controls";
import { useReader } from "./context";
import type { Backlink } from "../../lib/types";

export interface SectionDef {
  id: SectionId;
  title: string;
  icon: ReactNode;
  node: ReactNode;
  actions?: ReactNode;
  grow?: number;
}

/** A resizable sidebar of collapsible sections that can be moved between sides. */
export function SidebarHost({
  side,
  sections,
  onClose,
}: {
  side: "left" | "right";
  sections: Record<SectionId, SectionDef>;
  onClose: () => void;
}) {
  const panels = useApp((s) => s.settings.panels);
  const savedWidth = useApp((s) => (side === "left" ? s.settings.sidebarWidth : s.settings.rightWidth));
  const [width, setWidth] = useState(savedWidth);
  const drag = useRef<{ x: number; w: number } | null>(null);
  useEffect(() => setWidth(savedWidth), [savedWidth]);

  const ids = panels[side].filter((id) => sections[id]);
  if (!ids.length) return null;

  const toggle = (id: SectionId) => {
    const collapsed = panels.collapsed.includes(id) ? panels.collapsed.filter((c) => c !== id) : [...panels.collapsed, id];
    updateSetting("panels", { ...panels, collapsed });
  };
  const move = (id: SectionId) => {
    const other = side === "left" ? "right" : "left";
    updateSetting("panels", {
      ...panels,
      [side]: panels[side].filter((x) => x !== id),
      [other]: [...panels[other].filter((x) => x !== id), id],
      collapsed: panels.collapsed.filter((c) => c !== id),
    });
  };
  const shift = (id: SectionId, dir: -1 | 1) => {
    const list = [...panels[side]];
    const i = list.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    updateSetting("panels", { ...panels, [side]: list });
  };

  return (
    <aside
      className={cx("glass relative flex shrink-0 flex-col bg-surface", side === "left" ? "border-r border-border" : "border-l border-border")}
      style={{ width }}
      aria-label={side === "left" ? "Navigation" : "Details"}
    >
      {ids.map((id, index) => {
        const def = sections[id];
        const collapsed = panels.collapsed.includes(id);
        const items: MenuEntry[] = [
          { label: `Move to ${side === "left" ? "right" : "left"} sidebar`, icon: <ArrowLeftRight size={15} />, onSelect: () => move(id) },
          { label: "Move up", disabled: index === 0, onSelect: () => shift(id, -1) },
          { label: "Move down", disabled: index === ids.length - 1, onSelect: () => shift(id, 1) },
        ];
        return (
          <section
            key={id}
            className={cx("flex min-h-0 flex-col", index > 0 && "border-t border-border", !collapsed && "min-h-[96px]")}
            style={collapsed ? undefined : { flex: `${def.grow ?? 1} 1 0%` }}
          >
            <div className="group flex h-9 shrink-0 items-center gap-1 pl-1.5 pr-1">
              <button
                type="button"
                onClick={() => toggle(id)}
                aria-expanded={!collapsed}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-[12px] font-semibold text-text hover:bg-hover"
              >
                <ChevronRight size={13} className={cx("shrink-0 text-subtle transition-transform", !collapsed && "rotate-90")} />
                <span className="text-muted">{def.icon}</span>
                <span className="truncate">{def.title}</span>
              </button>
              {!collapsed && def.actions}
              <Menu
                align="end"
                items={items}
                trigger={(p) => (
                  <IconButton size="sm" label={`${def.title} options`} className="opacity-0 group-hover:opacity-100 focus:opacity-100" {...p}>
                    <Ellipsis size={14} />
                  </IconButton>
                )}
              />
              {index === 0 && (
                <IconButton size="sm" label="Hide sidebar" onClick={onClose}>
                  {side === "left" ? <PanelLeftClose size={14} /> : <X size={14} />}
                </IconButton>
              )}
            </div>
            {!collapsed && <div className="min-h-0 flex-1 overflow-y-auto">{def.node}</div>}
          </section>
        );
      })}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        className={cx(
          "absolute top-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-accent/30",
          side === "left" ? "-right-[3px]" : "-left-[3px]",
        )}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, w: width };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const delta = (e.clientX - drag.current.x) * (side === "left" ? 1 : -1);
          setWidth(Math.min(520, Math.max(180, drag.current.w + delta)));
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = null;
          updateSetting(side === "left" ? "sidebarWidth" : "rightWidth", width);
        }}
      />
    </aside>
  );
}

// ---------------------------------------------------------------- annotations panel

type Filter = "all" | "markup" | "ink" | "shapes" | "text" | "images";

const FILTERS: Array<{ id: Filter; label: string; test: (a: Annotation) => boolean }> = [
  { id: "all", label: "All", test: () => true },
  { id: "markup", label: "Highlights", test: (a) => isMarkup(a) && a.type !== "redact" },
  { id: "ink", label: "Drawings", test: (a) => a.type === "ink" },
  { id: "shapes", label: "Shapes", test: (a) => a.type === "rect" || a.type === "ellipse" || a.type === "line" || a.type === "arrow" },
  { id: "text", label: "Text & notes", test: (a) => a.type === "text" || a.type === "note" || !!a.note },
  { id: "images", label: "Images", test: (a) => a.type === "image" },
];

export function AnnotationsPanel({
  onGo,
  onExport,
}: {
  onGo: (a: Annotation) => void;
  onExport: (kind: "json" | "md" | "pdf") => void;
}) {
  const ctx = useReader();
  const all = useSyncExternalStore(ctx.ann.subscribe, ctx.ann.getSnapshot);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ a: Annotation; x: number; y: number } | null>(null);

  const list = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    const q = query.trim().toLowerCase();
    return all.filter((a) => a.type !== "redact" && f.test(a) && (!q || `${describe(a)} ${a.note ?? ""}`.toLowerCase().includes(q)));
  }, [all, filter, query]);

  const counts = useMemo(() => {
    const out: Partial<Record<Filter, number>> = {};
    for (const f of FILTERS) out[f.id] = all.filter((a) => a.type !== "redact" && f.test(a)).length;
    return out;
  }, [all]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-2 pb-2">
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search annotations"
            aria-label="Search annotations"
            className="h-7 w-full rounded-md border border-border bg-bg/60 pl-7 pr-2 text-[12px] outline-none focus:border-accent"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.filter((f) => f.id === "all" || counts[f.id]).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cx(
                "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                filter === f.id ? "border-accent bg-accent/15 text-text" : "border-border text-muted hover:text-text",
              )}
            >
              {f.label} <span className="text-subtle">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="list">
        {list.length === 0 && (
          <p className="px-3 py-6 text-center text-[12px] leading-relaxed text-muted">
            {all.length ? "Nothing matches." : "No annotations yet. Select text to highlight it, or pick a pen from the Annotate toolbar."}
          </p>
        )}
        {list.map((a, i) => {
          const showPage = i === 0 || list[i - 1].page !== a.page;
          return (
            <div key={a.id} role="listitem">
              {showPage && <div className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-subtle">Page {a.page}</div>}
              <button
                type="button"
                onClick={() => onGo(a)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ a, x: e.clientX, y: e.clientY });
                }}
                className={cx(
                  "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-hover",
                  ctx.selection.includes(a.id) && "bg-accent/10",
                )}
              >
                <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm border border-black/10" style={{ background: a.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[10.5px] text-subtle">{TYPE_LABELS[a.type]}</span>
                  <span className="line-clamp-2 text-[12px] leading-snug text-text">{describe(a)}</span>
                  {a.note && (
                    <span className="mt-0.5 flex items-start gap-1 text-[11.5px] leading-snug text-muted">
                      <MessageSquareText size={11} className="mt-0.5 shrink-0" />
                      <span className="line-clamp-2">{a.note}</span>
                    </span>
                  )}
                </span>
              </button>
            </div>
          );
        })}
        <Backlinks />
      </div>
      <div className="flex shrink-0 items-center justify-between border-t border-border px-2 py-1.5">
        <span className="text-[11px] text-subtle">{all.filter((a) => a.type !== "redact").length} annotations</span>
        <Menu
          align="end"
          items={[
            { heading: "Export annotations" },
            { label: "Markdown (for Obsidian)…", onSelect: () => onExport("md") },
            { label: "JSON…", onSelect: () => onExport("json") },
            { label: "PDF with annotations flattened…", onSelect: () => onExport("pdf") },
          ]}
          trigger={(p) => (
            <IconButton size="sm" label="Export annotations" {...p}>
              <Download size={14} />
            </IconButton>
          )}
        />
      </div>
      {menu && (
        <MenuPopup
          point={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          items={[
            { label: "Edit comment", icon: <MessageSquareText size={15} />, onSelect: () => ctx.setNoteEditor({ id: menu.a.id, field: menu.a.type === "note" ? "text" : "note" }) },
            { label: "Copy link", icon: <Link2 size={15} />, onSelect: () => ctx.copyLink({ page: menu.a.page, rect: bbox(menu.a), text: isMarkup(menu.a) ? menu.a.text : undefined }) },
            "divider",
            { label: "Delete", icon: <Trash2 size={15} />, danger: true, onSelect: () => ctx.ann.commit({ remove: [menu.a.id] }) },
          ]}
        />
      )}
    </div>
  );
}

/** Notes and canvases elsewhere that link to this document. */
function Backlinks() {
  const { path } = useReader();
  const [links, setLinks] = useState<Backlink[] | null>(null);
  const canvases = useApp((s) => s.canvases);

  useEffect(() => {
    let live = true;
    backend
      .findBacklinks(linkNeedle(path))
      .then((rows) => live && setLinks(rows.filter((r) => !(r.source === "document" && r.sourceId.toLowerCase() === path.toLowerCase()))))
      .catch(() => live && setLinks([]));
    return () => {
      live = false;
    };
  }, [path, canvases]);

  if (!links?.length) return null;
  return (
    <div className="mt-3 border-t border-border pt-2">
      <div className="px-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-subtle">Linked from</div>
      {links.map((b, i) => {
        const target = extractLinks(b.data).map(parseLink).find((t) => t && t.file.toLowerCase() === path.toLowerCase());
        return (
          <button
            key={i}
            type="button"
            onClick={() => {
              if (b.source === "canvas") openCanvasTab(b.sourceId, b.title);
              else openLink({ file: b.sourceId, page: b.page ?? 1 });
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-hover"
          >
            <Link2 size={12} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate">
              {b.source === "canvas" ? `Canvas · ${b.title}` : `${b.title}, p. ${b.page}`}
            </span>
            {target && <span className="shrink-0 text-[11px] text-subtle">→ p. {target.page}</span>}
          </button>
        );
      })}
    </div>
  );
}
