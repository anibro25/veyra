import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Command, Copy, CopyPlus, FileText, FolderSearch, House, Pin, PinOff, Plus, RotateCcw, Settings as SettingsIcon, X } from "lucide-react";
import {
  activateTab,
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  duplicateTab,
  goHome,
  moveTab,
  reopenClosedTab,
  togglePinTab,
  useApp,
} from "../store/app";
import { copyText, openDocumentsDialog, revealInExplorer } from "../lib/actions";
import type { DocTab } from "../lib/types";
import { IconButton, MenuPopup, cx, type MenuEntry } from "./ui/controls";

/**
 * Document tabs. Reordering uses pointer events rather than HTML drag-and-drop,
 * because the native file drop handler on Windows swallows HTML5 drag events.
 */
export function TabStrip() {
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const closedCount = useApp((s) => s.closed.length);
  const [menu, setMenu] = useState<{ tab: DocTab; x: number; y: number } | null>(null);
  const tabRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ id: string; startX: number; moved: boolean } | null>(null);

  const onPointerDown = (e: ReactPointerEvent, tab: DocTab) => {
    if (e.button !== 0) return;
    drag.current = { id: tab.id, startX: e.clientX, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.startX) < 6) return;
    d.moved = true;
    const order = useApp.getState().tabs;
    const from = order.findIndex((t) => t.id === d.id);
    for (let i = 0; i < order.length; i++) {
      if (i === from) continue;
      const el = tabRefs.current.get(order[i].id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const mid = r.left + r.width / 2;
      if ((i < from && e.clientX < mid) || (i > from && e.clientX > mid)) {
        moveTab(d.id, i);
        break;
      }
    }
  };

  const onPointerUp = (tab: DocTab) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) activateTab(tab.id);
  };

  const menuItems = (tab: DocTab): MenuEntry[] => [
    {
      label: tab.pinned ? "Unpin tab" : "Pin tab",
      icon: tab.pinned ? <PinOff size={15} /> : <Pin size={15} />,
      onSelect: () => togglePinTab(tab.id),
    },
    { label: "Duplicate tab", icon: <CopyPlus size={15} />, onSelect: () => duplicateTab(tab.id) },
    "divider",
    { label: "Close tab", icon: <X size={15} />, shortcut: "Ctrl+W", onSelect: () => closeTab(tab.id) },
    { label: "Close other tabs", onSelect: () => closeOtherTabs(tab.id) },
    { label: "Close all tabs", onSelect: () => closeAllTabs() },
    {
      label: "Reopen closed tab",
      icon: <RotateCcw size={15} />,
      shortcut: "Ctrl+Shift+T",
      disabled: closedCount === 0,
      onSelect: () => reopenClosedTab(),
    },
    "divider",
    { label: "Show in File Explorer", icon: <FolderSearch size={15} />, onSelect: () => revealInExplorer(tab.path) },
    { label: "Copy file path", icon: <Copy size={15} />, onSelect: () => copyText(tab.path, "File path copied") },
  ];

  return (
    <div
      className="flex shrink-0 items-center gap-1 border-b border-border bg-bg px-2"
      style={{ height: "calc(var(--tab-h) + 10px)" }}
    >
      <IconButton label="Home (Alt+Home)" active={activeId === null} onClick={goHome}>
        <House size={16} />
      </IconButton>
      <div className="mx-1 h-4 w-px bg-border" aria-hidden />

      <div role="tablist" aria-label="Open documents" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <div
              key={tab.id}
              ref={(el) => {
                if (el) tabRefs.current.set(tab.id, el);
                else tabRefs.current.delete(tab.id);
              }}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              title={tab.path}
              onPointerDown={(e) => onPointerDown(e, tab)}
              onPointerMove={onPointerMove}
              onPointerUp={() => onPointerUp(tab)}
              onPointerCancel={() => (drag.current = null)}
              onAuxClick={(e) => {
                if (e.button === 1) closeTab(tab.id);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") activateTab(tab.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ tab, x: e.clientX, y: e.clientY });
              }}
              className={cx(
                "group relative flex shrink-0 items-center gap-2 rounded-md pl-2.5 pr-1 text-[12.5px] transition-colors",
                tab.pinned ? "max-w-[64px]" : "w-[200px] min-w-[120px] max-w-[220px]",
                active ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:bg-hover hover:text-text",
              )}
              style={{ height: "var(--tab-h)" }}
            >
              {active && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-accent" aria-hidden />}
              {tab.pinned ? <Pin size={13} className="shrink-0 text-accent" /> : <FileText size={14} className="shrink-0 opacity-70" />}
              {!tab.pinned && <span className="min-w-0 flex-1 truncate">{tab.title}</span>}
              {!tab.pinned && (
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  title="Close (Ctrl+W)"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className={cx(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded text-subtle hover:bg-hover hover:text-text",
                    !active && "opacity-0 group-hover:opacity-100",
                  )}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          );
        })}
        <IconButton label="Open document (Ctrl+O)" size="sm" onClick={openDocumentsDialog}>
          <Plus size={16} />
        </IconButton>
      </div>

      <IconButton label="Command palette (Ctrl+K)" onClick={() => useApp.setState({ paletteOpen: true })}>
        <Command size={16} />
      </IconButton>
      <IconButton label="Settings (Ctrl+,)" onClick={() => useApp.setState({ settingsOpen: true })}>
        <SettingsIcon size={16} />
      </IconButton>

      {menu && <MenuPopup point={{ x: menu.x, y: menu.y }} items={menuItems(menu.tab)} onClose={() => setMenu(null)} />}
    </div>
  );
}
