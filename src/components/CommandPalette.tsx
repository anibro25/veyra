import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  Columns2,
  Contrast,
  DatabaseBackup,
  Expand,
  FileText,
  Focus,
  FolderOpen,
  House,
  Info,
  ListTree,
  Monitor,
  Moon,
  PanelLeft,
  Presentation,
  RotateCcw,
  RotateCw,
  Search,
  Settings as SettingsIcon,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  activateTab,
  closeTab,
  cycleTab,
  goHome,
  openPaths,
  reopenClosedTab,
  updateSetting,
  useApp,
} from "../store/app";
import { backupLibrary, openDocumentsDialog, toggleFullscreen } from "../lib/actions";
import { readerRegistry } from "../lib/readers";
import { fuzzyScore, stripExtension } from "../lib/format";
import { Kbd, cx } from "./ui/controls";

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  shortcut?: string;
  icon?: ReactNode;
  keywords?: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  if (!open) return null;
  return <PaletteDialog />;
}

function PaletteDialog() {
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const recents = useApp((s) => s.recents);
  const closedCount = useApp((s) => s.closed.length);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reader = readerRegistry.get(activeId);

  const close = () => useApp.setState({ paletteOpen: false });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    const add = (c: Command) => list.push(c);

    if (reader) {
      const R = reader;
      add({ id: "find", group: "Document", label: "Find in document", shortcut: "Ctrl+F", icon: <Search size={15} />, run: R.openFind });
      add({ id: "goto", group: "Document", label: "Go to page…", shortcut: "Ctrl+G", icon: <FileText size={15} />, keywords: "page number jump", run: R.focusPageInput });
      add({ id: "first", group: "Document", label: "First page", shortcut: "Home", run: () => R.goToPage(1) });
      add({ id: "last", group: "Document", label: "Last page", shortcut: "End", run: () => R.goToPage(R.pagesCount()) });
      add({ id: "back", group: "Document", label: "Back", shortcut: "Alt+Left", icon: <ArrowLeft size={15} />, run: R.back });
      add({ id: "forward", group: "Document", label: "Forward", shortcut: "Alt+Right", icon: <ArrowRight size={15} />, run: R.forward });
      add({ id: "bm-add", group: "Document", label: "Bookmark this page", shortcut: "Ctrl+B", icon: <BookmarkPlus size={15} />, run: R.addBookmark });
      add({ id: "bm-show", group: "Document", label: "Show bookmarks", icon: <Bookmark size={15} />, run: () => R.toggleSidebar("bookmarks") });
      add({ id: "outline", group: "Document", label: "Show outline", icon: <ListTree size={15} />, keywords: "contents toc chapters", run: () => R.toggleSidebar("outline") });
      add({ id: "sidebar", group: "Document", label: "Toggle sidebar", shortcut: "F4", icon: <PanelLeft size={15} />, keywords: "thumbnails", run: () => R.toggleSidebar() });
      add({ id: "info", group: "Document", label: "Document information", shortcut: "Ctrl+D", icon: <Info size={15} />, keywords: "properties metadata", run: R.toggleInfo });
      add({ id: "zin", group: "Zoom", label: "Zoom in", shortcut: "Ctrl++", icon: <ZoomIn size={15} />, run: R.zoomIn });
      add({ id: "zout", group: "Zoom", label: "Zoom out", shortcut: "Ctrl+-", icon: <ZoomOut size={15} />, run: R.zoomOut });
      add({ id: "zfw", group: "Zoom", label: "Fit width", shortcut: "Ctrl+2", run: () => R.setZoom("page-width") });
      add({ id: "zfp", group: "Zoom", label: "Fit page", shortcut: "Ctrl+0", run: () => R.setZoom("page-fit") });
      add({ id: "zas", group: "Zoom", label: "Actual size", shortcut: "Ctrl+1", run: () => R.setZoom("page-actual") });
      add({ id: "l-cont", group: "Layout", label: "Continuous scrolling", run: () => R.setLayout("continuous") });
      add({ id: "l-single", group: "Layout", label: "Single page", run: () => R.setLayout("single") });
      add({ id: "l-spread", group: "Layout", label: "Two pages", icon: <Columns2 size={15} />, keywords: "spread book", run: () => R.setLayout("spread") });
      add({ id: "l-cover", group: "Layout", label: "Two pages with cover", icon: <Columns2 size={15} />, keywords: "spread book", run: () => R.setLayout("cover") });
      add({ id: "l-horiz", group: "Layout", label: "Horizontal scrolling", run: () => R.setLayout("horizontal") });
      add({ id: "rot-cw", group: "Layout", label: "Rotate clockwise", shortcut: "Ctrl+R", icon: <RotateCw size={15} />, run: () => R.rotate(90) });
      add({ id: "rot-ccw", group: "Layout", label: "Rotate counter-clockwise", shortcut: "Ctrl+Shift+R", icon: <RotateCcw size={15} />, run: () => R.rotate(-90) });
      add({ id: "present", group: "Reading modes", label: "Presentation", shortcut: "F5", icon: <Presentation size={15} />, keywords: "slideshow", run: R.startPresentation });
      add({ id: "focus", group: "Reading modes", label: "Focus mode", shortcut: "Ctrl+Shift+F", icon: <Focus size={15} />, keywords: "distraction free", run: () => useApp.setState({ focusMode: true }) });
      add({ id: "tone-o", group: "Reading modes", label: "Page colours: Original", run: () => R.setPageTone("original") });
      add({ id: "tone-n", group: "Reading modes", label: "Page colours: Night", keywords: "dark invert", run: () => R.setPageTone("night") });
      add({ id: "tone-s", group: "Reading modes", label: "Page colours: Sepia", keywords: "warm", run: () => R.setPageTone("sepia") });
      add({ id: "close", group: "Tabs", label: "Close document", shortcut: "Ctrl+W", icon: <X size={15} />, run: () => activeId && closeTab(activeId) });
    }

    add({ id: "open", group: "General", label: "Open document…", shortcut: "Ctrl+O", icon: <FolderOpen size={15} />, run: openDocumentsDialog });
    add({ id: "home", group: "General", label: "Go to library", shortcut: "Alt+Home", icon: <House size={15} />, keywords: "home recent", run: goHome });
    add({ id: "settings", group: "General", label: "Settings", shortcut: "Ctrl+,", icon: <SettingsIcon size={15} />, keywords: "preferences options", run: () => useApp.setState({ settingsOpen: true }) });
    add({ id: "fullscreen", group: "General", label: "Toggle full screen", shortcut: "F11", icon: <Expand size={15} />, run: toggleFullscreen });
    if (closedCount) add({ id: "reopen", group: "Tabs", label: "Reopen closed tab", shortcut: "Ctrl+Shift+T", run: reopenClosedTab });
    if (tabs.length > 1) {
      add({ id: "next-tab", group: "Tabs", label: "Next tab", shortcut: "Ctrl+Tab", run: () => cycleTab(1) });
      add({ id: "prev-tab", group: "Tabs", label: "Previous tab", shortcut: "Ctrl+Shift+Tab", run: () => cycleTab(-1) });
    }
    add({ id: "t-dark", group: "Appearance", label: "Theme: Dark", icon: <Moon size={15} />, run: () => updateSetting("theme", "dark") });
    add({ id: "t-light", group: "Appearance", label: "Theme: Light", icon: <Sun size={15} />, run: () => updateSetting("theme", "light") });
    add({ id: "t-system", group: "Appearance", label: "Theme: Match Windows", icon: <Monitor size={15} />, keywords: "system", run: () => updateSetting("theme", "system") });
    add({
      id: "contrast",
      group: "Appearance",
      label: "Toggle high contrast",
      icon: <Contrast size={15} />,
      keywords: "accessibility",
      run: () => updateSetting("highContrast", !useApp.getState().settings.highContrast),
    });
    add({ id: "d-compact", group: "Appearance", label: "Density: Compact", run: () => updateSetting("density", "compact") });
    add({ id: "d-comfortable", group: "Appearance", label: "Density: Comfortable", run: () => updateSetting("density", "comfortable") });
    add({ id: "d-spacious", group: "Appearance", label: "Density: Spacious", run: () => updateSetting("density", "spacious") });
    add({ id: "backup", group: "Library", label: "Back up library…", icon: <DatabaseBackup size={15} />, keywords: "export bookmarks positions", run: backupLibrary });

    for (const t of tabs) {
      add({ id: `tab-${t.id}`, group: "Open tabs", label: t.title, hint: t.path, icon: <FileText size={15} />, run: () => activateTab(t.id) });
    }
    const openPathsSet = new Set(tabs.map((t) => t.path.toLowerCase()));
    for (const d of recents) {
      if (!d.exists || openPathsSet.has(d.path.toLowerCase())) continue;
      add({
        id: `doc-${d.id}`,
        group: "Recent documents",
        label: d.title || stripExtension(d.name),
        hint: d.path,
        icon: <FileText size={15} />,
        keywords: d.name,
        run: () => openPaths([d.path]),
      });
    }
    return list;
  }, [reader, tabs, recents, closedCount, activeId]);

  const results = useMemo(() => {
    const q = query.trim();
    const pageMatch = reader && /^\d+$/.test(q) ? Number(q) : null;
    const scored: Command[] = [];
    if (pageMatch && reader && pageMatch >= 1 && pageMatch <= reader.pagesCount()) {
      scored.push({ id: "goto-n", group: "Document", label: `Go to page ${pageMatch}`, icon: <FileText size={15} />, run: () => reader.goToPage(pageMatch) });
    }
    if (!q) return [...scored, ...commands.filter((c) => c.group !== "Recent documents" || commands.indexOf(c) < 200)];
    const ranked = commands
      .map((c) => ({ c, s: fuzzyScore(q, `${c.label} ${c.keywords ?? ""} ${c.group}`) }))
      .filter((x) => x.s !== null)
      .sort((a, b) => (b.s ?? 0) - (a.s ?? 0))
      .slice(0, 60)
      .map((x) => x.c);
    return [...scored, ...ranked];
  }, [commands, query, reader]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    requestAnimationFrame(() => c.run());
  };

  let lastGroup = "";
  return (
    <div className="anim-fade fixed inset-0 z-[70] flex justify-center bg-black/30 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="anim-pop flex h-fit max-h-[62vh] w-full max-w-[600px] flex-col overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search size={16} className="text-subtle" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(results[index]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls="veyra-palette-list"
            aria-activedescendant={results[index] ? `cmd-${results[index].id}` : undefined}
            placeholder={reader ? "Type a command, a page number or a document name" : "Type a command or a document name"}
            className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle"
            spellCheck={false}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div ref={listRef} id="veyra-palette-list" role="listbox" className="overflow-y-auto p-1.5">
          {results.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-muted">No matching commands.</p>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <div key={c.id}>
                {header && <div className="px-2.5 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">{header}</div>}
                <button
                  id={`cmd-${c.id}`}
                  type="button"
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => run(c)}
                  className={cx(
                    "flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-[13px]",
                    i === index ? "bg-accent/15 text-text" : "text-text",
                  )}
                >
                  <span className="flex w-4 justify-center text-muted">{c.icon}</span>
                  <span className="shrink-0">{c.label}</span>
                  {c.hint && <span className="min-w-0 flex-1 truncate text-[11.5px] text-subtle">{c.hint}</span>}
                  {!c.hint && <span className="flex-1" />}
                  {c.shortcut && <span className="shrink-0 text-[11.5px] text-subtle">{c.shortcut}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
