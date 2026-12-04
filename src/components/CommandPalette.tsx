import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FileText, Link2, Plus, Search, Shapes } from "lucide-react";
import { activateTab, openCanvasTab, openLink, openPaths, useApp } from "../store/app";
import { COMMANDS, bindingsFor, commandContext } from "../lib/commands";
import { fuzzyScore, stripExtension } from "../lib/format";
import { displayKey } from "../lib/keys";
import { isVeyraLink, parseLink } from "../lib/links";
import { Kbd, cx } from "./ui/controls";
import { newCanvasPrompt } from "./canvas/CanvasDrawer";

interface Item {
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
  const recents = useApp((s) => s.recents);
  const canvases = useApp((s) => s.canvases);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const ctx = useMemo(() => commandContext(), []);
  const close = () => useApp.setState({ paletteOpen: false });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    for (const c of COMMANDS) {
      if (c.id === "app.palette" || (c.when && !c.when(ctx))) continue;
      const keys = bindingsFor(c);
      list.push({ id: c.id, group: c.group, label: c.label, icon: c.icon, keywords: c.keywords, shortcut: keys[0] ? displayKey(keys[0]) : undefined, run: () => c.run(ctx) });
    }
    for (const t of tabs) {
      list.push({
        id: `tab-${t.id}`,
        group: "Open tabs",
        label: t.title,
        hint: t.kind === "pdf" ? t.path : "Canvas",
        icon: t.kind === "pdf" ? <FileText size={15} /> : <Shapes size={15} />,
        run: () => activateTab(t.id),
      });
    }
    const open = new Set(tabs.map((t) => t.path.toLowerCase()));
    for (const d of recents) {
      if (!d.exists || open.has(d.path.toLowerCase())) continue;
      list.push({ id: `doc-${d.id}`, group: "Recent documents", label: d.title || stripExtension(d.name), hint: d.path, icon: <FileText size={15} />, keywords: d.name, run: () => openPaths([d.path]) });
    }
    for (const c of canvases) {
      list.push({ id: `canvas-${c.id}`, group: "Canvases", label: c.name, icon: <Shapes size={15} />, keywords: "canvas whiteboard", run: () => openCanvasTab(c.id, c.name) });
    }
    list.push({
      id: "canvas-new",
      group: "Canvases",
      label: "New canvas…",
      icon: <Plus size={15} />,
      keywords: "whiteboard board",
      run: async () => {
        const id = await newCanvasPrompt();
        const meta = useApp.getState().canvases.find((c) => c.id === id);
        if (id && meta) openCanvasTab(id, meta.name);
      },
    });
    return list;
  }, [ctx, tabs, recents, canvases]);

  const results = useMemo(() => {
    const q = query.trim();
    const special: Item[] = [];
    if (ctx.reader && /^\d+$/.test(q)) {
      const n = Number(q);
      if (n >= 1 && n <= ctx.reader.pagesCount()) special.push({ id: "goto-n", group: "Document", label: `Go to page ${n}`, icon: <FileText size={15} />, run: () => ctx.reader?.goToPage(n) });
    }
    if (isVeyraLink(q)) {
      const target = parseLink(q);
      if (target) special.push({ id: "open-link", group: "Links", label: `Open link: ${stripExtension(target.file.split(/[\\/]/).pop() ?? "")}, page ${target.page}`, icon: <Link2 size={15} />, run: () => openLink(target) });
    }
    if (!q) return [...special, ...items];
    const ranked = items
      .map((it) => ({ it, s: fuzzyScore(q, `${it.label} ${it.keywords ?? ""} ${it.group}`) }))
      .filter((x) => x.s !== null)
      .sort((a, b) => (b.s ?? 0) - (a.s ?? 0))
      .slice(0, 80)
      .map((x) => x.it);
    return [...special, ...ranked];
  }, [items, query, ctx]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    close();
    requestAnimationFrame(() => it.run());
  };

  let lastGroup = "";
  return (
    <div className="anim-fade fixed inset-0 z-[70] flex justify-center bg-black/30 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="anim-pop flex h-fit max-h-[64vh] w-full max-w-[620px] flex-col overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search size={16} className="text-subtle" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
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
            placeholder={ctx.reader ? "Search commands, tools, settings, documents — or type a page number" : "Search commands, settings, documents and canvases"}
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
                  onMouseMove={(e) => {
                    // Chrome sends synthetic mouse moves when the list scrolls under a resting
                    // pointer; only real pointer movement should change the highlighted row.
                    const p = lastPointer.current;
                    lastPointer.current = { x: e.clientX, y: e.clientY };
                    if (!p || (p.x === e.clientX && p.y === e.clientY)) return;
                    if (i !== index) setIndex(i);
                  }}
                  onClick={() => run(c)}
                  className={cx("flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-[13px]", i === index ? "bg-accent/15 text-text" : "text-text")}
                >
                  <span className="flex w-4 justify-center text-muted">{c.icon}</span>
                  <span className="shrink-0">{c.label}</span>
                  {c.hint ? <span className="min-w-0 flex-1 truncate text-[11.5px] text-subtle">{c.hint}</span> : <span className="flex-1" />}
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
