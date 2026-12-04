import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  BookOpen,
  Copy,
  FileImage,
  FileStack,
  FileText,
  Pencil,
  Shapes,
  FolderOpen,
  FolderSearch,
  LayoutGrid,
  List,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  Star,
  StarOff,
  Trash2,
  X,
} from "lucide-react";
import { useApp, closeTab, forgetDocument, refreshCanvases, refreshRecents, openCanvasTab, openPaths, promptDialog, confirmDialog, setDocumentFlags, updateSetting } from "../store/app";
import { deleteCanvas, renameCanvas } from "../lib/canvas";
import { newCanvasPrompt } from "./canvas/CanvasDrawer";
import type { CanvasMeta } from "../lib/types";
import { copyText, openDocumentsDialog, pickFolder, revealInExplorer, type FolderListing } from "../lib/actions";
import { baseName, dirName, formatBytes, formatRelative, fuzzyScore, stripExtension } from "../lib/format";
import type { DocumentRow, ViewState } from "../lib/types";
import { Button, IconButton, Kbd, Menu, MenuPopup, cx, type MenuEntry } from "./ui/controls";

const SECTIONS = [
  { id: "continue", label: "Continue reading" },
  { id: "canvases", label: "Canvases" },
  { id: "pinned", label: "Pinned" },
  { id: "favourites", label: "Favourites" },
  { id: "recent", label: "Recent documents" },
] as const;

type SortKey = "recent" | "name" | "size";

export function Home() {
  const recents = useApp((s) => s.recents);
  const canvases = useApp((s) => s.canvases);
  const settings = useApp((s) => s.settings);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [folder, setFolder] = useState<FolderListing | null>(null);
  const [menu, setMenu] = useState<{ doc: DocumentRow; x: number; y: number } | null>(null);

  // Reading progress and thumbnails may have changed while documents were open.
  useEffect(() => {
    refreshRecents();
    refreshCanvases();
  }, []);

  const hidden = new Set(settings.homeHidden);
  const show = (id: string) => !hidden.has(id) && !query;

  const filtered = useMemo(() => {
    let list = recents;
    if (query.trim()) {
      list = recents
        .map((d) => ({ d, score: fuzzyScore(query, `${d.title ?? ""} ${d.name}`) }))
        .filter((x) => x.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .map((x) => x.d);
      return list;
    }
    const sorted = [...list];
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sort === "size") sorted.sort((a, b) => b.size - a.size);
    return sorted;
  }, [recents, query, sort]);

  const continueDoc = recents.find((d) => d.exists && d.progress !== null && d.progress < 0.98 && d.viewState);
  const pinned = recents.filter((d) => d.pinned);
  const favourites = recents.filter((d) => d.favourite);

  const openContext = (doc: DocumentRow, e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ doc, x: e.clientX, y: e.clientY });
  };

  const customizeItems: MenuEntry[] = [
    { heading: "Show sections" },
    ...SECTIONS.map((s) => ({
      label: s.label,
      checked: !hidden.has(s.id),
      onSelect: () => {
        const next = new Set(hidden);
        if (next.has(s.id)) next.delete(s.id);
        else next.add(s.id);
        updateSetting("homeHidden", [...next]);
      },
    })),
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1180px] px-8 pb-16 pt-9">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[26px] font-semibold tracking-tight">Library</h1>
            <p className="mt-1 text-[13px] text-muted">Everything stays on this computer.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<FileText size={15} />} onClick={openDocumentsDialog}>
              Open document
            </Button>
            <Button
              icon={<FolderOpen size={15} />}
              onClick={async () => {
                const listing = await pickFolder();
                if (listing) setFolder(listing);
              }}
            >
              Open folder
            </Button>
            <Button icon={<FileStack size={15} />} onClick={() => useApp.setState({ toolDialog: "merge" })}>
              Merge PDFs
            </Button>
            <Button icon={<FileImage size={15} />} onClick={() => useApp.setState({ toolDialog: "images" })}>
              Images to PDF
            </Button>
            <Button
              icon={<Shapes size={15} />}
              onClick={async () => {
                const id = await newCanvasPrompt();
                const meta = useApp.getState().canvases.find((c) => c.id === id);
                if (id && meta) openCanvasTab(id, meta.name);
              }}
            >
              New canvas
            </Button>
          </div>
        </header>

        {recents.length === 0 && !folder && canvases.length === 0 ? (
          <EmptyLibrary />
        ) : (
          <>
            <div className="mt-8 flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter documents"
                  aria-label="Filter documents"
                  className="h-8 w-64 rounded-md border border-border bg-surface pl-8 pr-7 text-[13px] outline-none placeholder:text-subtle focus:border-accent"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setQuery("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-text"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort documents"
                className="h-8 rounded-md border border-border bg-surface px-2 text-[13px] text-text outline-none focus:border-accent"
              >
                <option value="recent">Last opened</option>
                <option value="name">Name</option>
                <option value="size">File size</option>
              </select>
              <div className="flex-1" />
              <IconButton label="Grid view" active={settings.homeView === "grid"} onClick={() => updateSetting("homeView", "grid")}>
                <LayoutGrid size={16} />
              </IconButton>
              <IconButton label="List view" active={settings.homeView === "list"} onClick={() => updateSetting("homeView", "list")}>
                <List size={16} />
              </IconButton>
              <Menu
                align="end"
                items={customizeItems}
                trigger={(p) => (
                  <IconButton label="Customize home" {...p}>
                    <SlidersHorizontal size={16} />
                  </IconButton>
                )}
              />
            </div>

            {folder && (
              <FolderSection folder={folder} onClose={() => setFolder(null)} />
            )}

            {show("continue") && continueDoc && <ContinueCard doc={continueDoc} onContext={openContext} />}

            {show("canvases") && canvases.length > 0 && (
              <Section title="Canvases" count={canvases.length}>
                <CanvasList canvases={canvases} />
              </Section>
            )}

            {show("pinned") && pinned.length > 0 && (
              <Section title="Pinned" count={pinned.length}>
                <DocCollection docs={pinned} view={settings.homeView} onContext={openContext} />
              </Section>
            )}
            {show("favourites") && favourites.length > 0 && (
              <Section title="Favourites" count={favourites.length}>
                <DocCollection docs={favourites} view={settings.homeView} onContext={openContext} />
              </Section>
            )}
            {(query || !hidden.has("recent")) && (
              <Section title={query ? "Matching documents" : "Recent documents"} count={filtered.length}>
                {filtered.length ? (
                  <DocCollection docs={filtered} view={settings.homeView} onContext={openContext} />
                ) : (
                  <p className="py-6 text-[13px] text-muted">No documents match “{query}”.</p>
                )}
              </Section>
            )}
          </>
        )}
      </div>
      {menu && (
        <MenuPopup point={{ x: menu.x, y: menu.y }} items={docMenu(menu.doc)} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

function docMenu(doc: DocumentRow): MenuEntry[] {
  return [
    { label: "Open", icon: <BookOpen size={15} />, disabled: !doc.exists, onSelect: () => openPaths([doc.path]) },
    "divider",
    {
      label: doc.pinned ? "Unpin" : "Pin to home",
      icon: doc.pinned ? <PinOff size={15} /> : <Pin size={15} />,
      onSelect: () => setDocumentFlags(doc.path, { pinned: !doc.pinned }),
    },
    {
      label: doc.favourite ? "Remove from favourites" : "Add to favourites",
      icon: doc.favourite ? <StarOff size={15} /> : <Star size={15} />,
      onSelect: () => setDocumentFlags(doc.path, { favourite: !doc.favourite }),
    },
    "divider",
    { label: "Show in File Explorer", icon: <FolderSearch size={15} />, disabled: !doc.exists, onSelect: () => revealInExplorer(doc.path) },
    { label: "Copy file path", icon: <Copy size={15} />, onSelect: () => copyText(doc.path, "File path copied") },
    "divider",
    {
      label: "Remove from library",
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: () => forgetDocument(doc.path),
    },
  ];
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="mb-3 flex items-baseline gap-2 text-[13px] font-semibold text-text">
        {title}
        {count !== undefined && <span className="text-[12px] font-normal text-subtle">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function DocCollection({
  docs,
  view,
  onContext,
}: {
  docs: DocumentRow[];
  view: "grid" | "list";
  onContext: (doc: DocumentRow, e: ReactMouseEvent) => void;
}) {
  if (view === "list") {
    return (
      <div className="overflow-hidden rounded-lg border border-border bg-surface" role="list">
        {docs.map((d) => (
          <DocRow key={d.path} doc={d} onContext={onContext} />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-5 gap-y-6" role="list">
      {docs.map((d) => (
        <DocCard key={d.path} doc={d} onContext={onContext} />
      ))}
    </div>
  );
}

function pageOf(doc: DocumentRow): number | null {
  if (!doc.viewState) return null;
  try {
    return (JSON.parse(doc.viewState) as ViewState).page ?? null;
  } catch {
    return null;
  }
}

function metaLine(doc: DocumentRow) {
  return [doc.kind.toUpperCase(), doc.pageCount ? `${doc.pageCount} pages` : null, formatBytes(doc.size)]
    .filter(Boolean)
    .join(" · ");
}

function Thumb({ doc, className }: { doc: DocumentRow; className?: string }) {
  return (
    <div className={cx("relative overflow-hidden rounded-md border border-border bg-surface-2", className)}>
      {doc.thumbnail ? (
        <img src={doc.thumbnail} alt="" draggable={false} className="h-full w-full object-cover object-top" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-subtle">
          <FileText size={28} strokeWidth={1.4} />
        </div>
      )}
      {!doc.exists && (
        <div className="absolute inset-0 flex items-center justify-center bg-bg/75 text-[11.5px] font-medium text-muted">
          File not found
        </div>
      )}
    </div>
  );
}

function DocCard({ doc, onContext }: { doc: DocumentRow; onContext: (d: DocumentRow, e: ReactMouseEvent) => void }) {
  const page = pageOf(doc);
  return (
    <div role="listitem" className="group relative">
      <button
        type="button"
        disabled={!doc.exists}
        onClick={() => openPaths([doc.path])}
        onContextMenu={(e) => onContext(doc, e)}
        title={doc.path}
        className="block w-full text-left disabled:cursor-default"
      >
        <Thumb
          doc={doc}
          className="aspect-[3/4] w-full shadow-sm transition-[transform,box-shadow] duration-150 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow)]"
        />
        {doc.progress !== null && doc.progress > 0 && (
          <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(doc.progress * 100)}%` }} />
          </div>
        )}
        <div className="mt-2 truncate text-[13px] font-medium">{doc.title || stripExtension(doc.name)}</div>
        <div className="mt-0.5 truncate text-[11.5px] text-subtle">
          {formatRelative(doc.lastOpened)}
          {page ? ` · Page ${page}` : ""}
        </div>
      </button>
      <div className="absolute right-1.5 top-1.5 flex gap-1">
        {doc.pinned && <Badge icon={<Pin size={11} />} label="Pinned" />}
        {doc.favourite && <Badge icon={<Star size={11} />} label="Favourite" />}
      </div>
    </div>
  );
}

function Badge({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span title={label} className="flex h-5 w-5 items-center justify-center rounded-full bg-elevated/90 text-accent shadow-sm">
      {icon}
    </span>
  );
}

function DocRow({ doc, onContext }: { doc: DocumentRow; onContext: (d: DocumentRow, e: ReactMouseEvent) => void }) {
  const page = pageOf(doc);
  return (
    <button
      type="button"
      role="listitem"
      disabled={!doc.exists}
      onClick={() => openPaths([doc.path])}
      onContextMenu={(e) => onContext(doc, e)}
      className="flex w-full items-center gap-3 border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-hover disabled:opacity-60"
    >
      <Thumb doc={doc} className="h-11 w-8 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-[13px] font-medium">
          {doc.title || stripExtension(doc.name)}
          {doc.pinned && <Pin size={12} className="shrink-0 text-accent" />}
          {doc.favourite && <Star size={12} className="shrink-0 text-accent" />}
        </div>
        <div className="truncate text-[11.5px] text-subtle">{dirName(doc.path)}</div>
      </div>
      <div className="hidden w-40 shrink-0 text-right text-[12px] text-muted md:block">{metaLine(doc)}</div>
      <div className="w-28 shrink-0 text-right text-[12px] text-muted">
        {page ? `Page ${page}` : ""}
        {doc.progress !== null && doc.progress > 0 && (
          <span className="ml-1 text-subtle">({Math.round(doc.progress * 100)}%)</span>
        )}
      </div>
      <div className="w-28 shrink-0 text-right text-[12px] text-subtle">{formatRelative(doc.lastOpened)}</div>
    </button>
  );
}

function ContinueCard({ doc, onContext }: { doc: DocumentRow; onContext: (d: DocumentRow, e: ReactMouseEvent) => void }) {
  const page = pageOf(doc);
  const pct = Math.round((doc.progress ?? 0) * 100);
  return (
    <section className="mt-8">
      <button
        type="button"
        onClick={() => openPaths([doc.path])}
        onContextMenu={(e) => onContext(doc, e)}
        className="group flex w-full items-center gap-5 rounded-xl border border-border bg-surface p-4 text-left transition-colors hover:border-border-strong"
      >
        <Thumb doc={doc} className="h-[104px] w-[78px] shrink-0 shadow-sm" />
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-accent">Continue reading</div>
          <div className="mt-1 truncate font-display text-[17px] font-semibold">{doc.title || stripExtension(doc.name)}</div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted">
            {page && doc.pageCount ? `Page ${page} of ${doc.pageCount}` : metaLine(doc)} · {formatRelative(doc.lastOpened)}
          </div>
          <div className="mt-3 flex items-center gap-3">
            <div className="h-1 max-w-[320px] flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-[12px] text-muted">{pct}%</span>
          </div>
        </div>
        <span className="mr-2 hidden rounded-md bg-accent px-3 py-1.5 text-[12.5px] font-medium text-accent-fg opacity-0 transition-opacity group-hover:opacity-100 sm:block">
          Resume
        </span>
      </button>
    </section>
  );
}

function FolderSection({ folder, onClose }: { folder: FolderListing; onClose: () => void }) {
  const [filter, setFilter] = useState("");
  const files = folder.files.filter((f) => !filter || baseName(f).toLowerCase().includes(filter.toLowerCase()));
  return (
    <section className="mt-8 rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <FolderOpen size={16} className="text-accent" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{baseName(folder.path)}</div>
          <div className="truncate text-[11.5px] text-subtle">
            {folder.files.length} PDF{folder.files.length === 1 ? "" : "s"} · {folder.path}
          </div>
        </div>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter"
          aria-label="Filter folder"
          className="h-7 w-44 rounded-md border border-border bg-bg px-2 text-[12.5px] outline-none focus:border-accent"
        />
        <IconButton label="Close folder" size="sm" onClick={onClose}>
          <X size={15} />
        </IconButton>
      </div>
      <div className="max-h-[300px] overflow-y-auto p-1">
        {files.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => openPaths([f])}
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-left text-[13px] hover:bg-hover"
          >
            <FileText size={14} className="shrink-0 text-subtle" />
            <span className="truncate">{baseName(f)}</span>
            <span className="ml-auto truncate pl-4 text-[11.5px] text-subtle">{dirName(f).slice(folder.path.length) || ""}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function EmptyLibrary() {
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-surface">
        <BookOpen size={28} strokeWidth={1.5} className="text-accent" />
      </div>
      <h2 className="mt-5 font-display text-[18px] font-semibold">Your library is empty</h2>
      <p className="mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted">
        Open a PDF or drag one into this window. VEYRA remembers where you stopped reading, and nothing leaves this
        computer.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="primary" icon={<FileText size={15} />} onClick={openDocumentsDialog}>
          Open document
        </Button>
      </div>
      <div className="mt-8 flex items-center gap-4 text-[12px] text-subtle">
        <span className="flex items-center gap-1.5">
          <Kbd>Ctrl</Kbd>
          <Kbd>O</Kbd> Open
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd> Commands
        </span>
      </div>
    </div>
  );
}

function CanvasList({ canvases }: { canvases: CanvasMeta[] }) {
  const [menu, setMenu] = useState<{ c: CanvasMeta; x: number; y: number } | null>(null);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
      {canvases.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => openCanvasTab(c.id, c.name)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ c, x: e.clientX, y: e.clientY });
          }}
          className="glass flex items-center gap-3 rounded-xl border border-border bg-surface p-3 text-left transition-colors hover:border-border-strong"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent/12 text-accent">
            <Shapes size={18} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium">{c.name}</span>
            <span className="block text-[11.5px] text-subtle">Edited {formatRelative(c.updated)}</span>
          </span>
        </button>
      ))}
      {menu && (
        <MenuPopup
          point={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          items={[
            { label: "Open", icon: <Shapes size={15} />, onSelect: () => openCanvasTab(menu.c.id, menu.c.name) },
            {
              label: "Rename…",
              icon: <Pencil size={15} />,
              onSelect: async () => {
                const name = await promptDialog({ title: "Rename canvas", defaultValue: menu.c.name, confirmLabel: "Rename" });
                if (name?.trim()) await renameCanvas(menu.c.id, name.trim());
              },
            },
            "divider",
            {
              label: "Delete",
              icon: <Trash2 size={15} />,
              danger: true,
              onSelect: async () => {
                const ok = await confirmDialog({ title: `Delete “${menu.c.name}”?`, message: "The canvas and everything on it is removed. Linked documents are not affected.", confirmLabel: "Delete", danger: true });
                if (!ok) return;
                for (const t of useApp.getState().tabs.filter((t) => t.canvasId === menu.c.id)) {
                  await closeTab(t.id, true);
                }
                await deleteCanvas(menu.c.id);
              },
            },
          ]}
        />
      )}
    </div>
  );
}
