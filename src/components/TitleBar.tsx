import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Columns2,
  Command,
  Copy,
  CopyPlus,
  FileText,
  FolderSearch,
  House,
  Layers,
  Minus,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Settings as SettingsIcon,
  Shapes,
  Square,
  X,
} from "lucide-react";
import { MusicButton } from "./music/MusicButton";
import {
  activateTab,
  addToGroup,
  closeAllTabs,
  closeGroup,
  closeOtherTabs,
  closeSplit,
  closeTab,
  createGroup,
  duplicateTab,
  goHome,
  moveTab,
  openGroupSplit,
  promptDialog,
  removeFromGroup,
  reopenClosedTab,
  splitWith,
  toggleDrawer,
  togglePinTab,
  toggleTabSelection,
  ungroup,
  updateGroup,
  useApp,
} from "../store/app";
import { copyText, openDocumentsDialog, revealInExplorer } from "../lib/actions";
import { GROUP_COLORS, type Tab, type TabGroup } from "../lib/types";
import { IconButton, MenuPopup, cx, type MenuEntry } from "./ui/controls";

function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    let un: (() => void) | undefined;
    win.isMaximized().then(setMaximized).catch(() => undefined);
    win
      .onResized(() => win.isMaximized().then(setMaximized).catch(() => undefined))
      .then((f) => (un = f))
      .catch(() => undefined);
    return () => un?.();
  }, []);
  const win = getCurrentWindow();
  const base = "flex h-full w-[46px] items-center justify-center text-muted transition-colors hover:text-text";
  return (
    <div className="flex h-full shrink-0 items-stretch">
      <button type="button" aria-label="Minimize" title="Minimize" className={cx(base, "hover:bg-hover")} onClick={() => win.minimize()}>
        <Minus size={15} strokeWidth={1.6} />
      </button>
      <button type="button" aria-label={maximized ? "Restore" : "Maximize"} title={maximized ? "Restore down" : "Maximize"} className={cx(base, "hover:bg-hover")} onClick={() => win.toggleMaximize()}>
        {maximized ? <Copy size={13} strokeWidth={1.6} className="-scale-x-100" /> : <Square size={12} strokeWidth={1.6} />}
      </button>
      <button type="button" aria-label="Close" title="Close" className={cx(base, "hover:bg-[#c42b1c] hover:text-white")} onClick={() => win.close()}>
        <X size={16} strokeWidth={1.6} />
      </button>
    </div>
  );
}

export function TitleBar() {
  const platform = useApp((s) => s.platform);
  const tabs = useApp((s) => s.tabs);
  const groups = useApp((s) => s.groups);
  const activeId = useApp((s) => s.activeId);
  const split = useApp((s) => s.split);
  const focusedPane = useApp((s) => s.focusedPane);
  const selectedTabs = useApp((s) => s.selectedTabs);
  const dirty = useApp((s) => s.dirty);
  const drawerOpen = useApp((s) => s.drawerOpen);
  const closedCount = useApp((s) => s.closed.length);
  const [menu, setMenu] = useState<{ items: MenuEntry[]; x: number; y: number } | null>(null);
  const tabRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ id: string; startX: number; moved: boolean } | null>(null);

  const custom = platform === "windows";
  const mac = platform === "macos";
  const focusedId = split && focusedPane === "secondary" ? split.secondaryId : activeId;

  const onPointerDown = (e: ReactPointerEvent, tab: Tab) => {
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
  const onPointerUp = (e: ReactPointerEvent, tab: Tab) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    if (e.ctrlKey || e.metaKey) toggleTabSelection(tab.id);
    else activateTab(tab.id);
  };

  const groupMenu = (g: TabGroup): MenuEntry[] => [
    {
      label: "Rename group…",
      onSelect: async () => {
        const name = await promptDialog({ title: "Rename group", defaultValue: g.name, confirmLabel: "Rename" });
        if (name?.trim()) updateGroup(g.id, { name: name.trim() });
      },
    },
    { label: g.collapsed ? "Expand" : "Collapse", onSelect: () => updateGroup(g.id, { collapsed: !g.collapsed }) },
    { label: "Open side by side", icon: <Columns2 size={15} />, onSelect: () => openGroupSplit(g.id) },
    "divider",
    { heading: "Colour" },
    ...GROUP_COLORS.map((c) => ({
      label: c === g.color ? "Current colour" : "Use this colour",
      icon: <span className="block h-3 w-3 rounded-full" style={{ background: c }} />,
      checked: c === g.color,
      onSelect: () => updateGroup(g.id, { color: c }),
    })),
    "divider",
    { label: "Ungroup", onSelect: () => ungroup(g.id) },
    { label: "Close group", icon: <X size={15} />, danger: true, onSelect: () => closeGroup(g.id) },
  ];

  const tabMenu = (tab: Tab): MenuEntry[] => {
    const sel = selectedTabs.includes(tab.id) ? selectedTabs : [tab.id];
    return [
      ...(sel.length > 1 ? ([{ label: `Group ${sel.length} selected tabs`, icon: <Layers size={15} />, onSelect: () => createGroup(sel) }, "divider"] as MenuEntry[]) : []),
      { label: "Open to the side", icon: <Columns2 size={15} />, onSelect: () => splitWith(tab.id === activeId ? null : tab.id, "row") },
      ...(split ? ([{ label: "Close split view", onSelect: closeSplit }] as MenuEntry[]) : []),
      "divider",
      ...(tab.groupId
        ? ([{ label: "Remove from group", onSelect: () => removeFromGroup(tab.id) }] as MenuEntry[])
        : ([
            { label: "Add to new group", icon: <Layers size={15} />, onSelect: () => createGroup(sel) },
            ...groups.map((g) => ({ label: `Add to “${g.name}”`, icon: <span className="block h-3 w-3 rounded-full" style={{ background: g.color }} />, onSelect: () => addToGroup(tab.id, g.id) })),
          ] as MenuEntry[])),
      "divider",
      { label: tab.pinned ? "Unpin tab" : "Pin tab", icon: tab.pinned ? <PinOff size={15} /> : <Pin size={15} />, onSelect: () => togglePinTab(tab.id) },
      { label: "Duplicate tab", icon: <CopyPlus size={15} />, onSelect: () => { const id = duplicateTab(tab.id); if (id) activateTab(id); } },
      "divider",
      { label: "Close tab", icon: <X size={15} />, shortcut: "Ctrl+W", onSelect: () => closeTab(tab.id) },
      { label: "Close other tabs", onSelect: () => closeOtherTabs(tab.id) },
      { label: "Close all tabs", onSelect: () => closeAllTabs() },
      { label: "Reopen closed tab", icon: <RotateCcw size={15} />, shortcut: "Ctrl+Shift+T", disabled: closedCount === 0, onSelect: reopenClosedTab },
      ...(tab.kind === "pdf"
        ? ([
            "divider",
            { label: "Show in folder", icon: <FolderSearch size={15} />, onSelect: () => revealInExplorer(tab.path) },
            { label: "Copy file path", icon: <Copy size={15} />, onSelect: () => copyText(tab.path, "File path copied") },
          ] as MenuEntry[])
        : []),
    ];
  };

  let lastGroup: string | null = null;
  return (
    <div
      data-tauri-drag-region
      className={cx("glass flex shrink-0 items-center gap-1 border-b border-border bg-bg/80 pl-2", !custom && "pr-2", mac && "pl-[78px]")}
      style={{ height: "calc(var(--tab-h) + 10px)" }}
    >
      {custom && <img src="/veyra-icon.png" alt="" className="pointer-events-none mx-1 h-[18px] w-[18px]" draggable={false} />}
      <IconButton label="Library (Alt+Home)" active={activeId === null} onClick={goHome}>
        <House size={16} />
      </IconButton>
      <div className="mx-0.5 h-4 w-px bg-border" aria-hidden />

      <div role="tablist" aria-label="Open documents" data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab) => {
          const group = tab.groupId ? groups.find((g) => g.id === tab.groupId) : undefined;
          const showChip = group && lastGroup !== group.id;
          lastGroup = tab.groupId;
          const hidden = group?.collapsed;
          const inPane = tab.id === activeId || tab.id === split?.secondaryId;
          const isFocused = tab.id === focusedId;
          const isDirty = tab.kind === "pdf" && dirty.includes(tab.path);
          const memberCount = group ? tabs.filter((t) => t.groupId === group.id).length : 0;
          return (
            <Fragment key={tab.id}>
              {showChip && group && (
                <button
                  type="button"
                  onClick={() => updateGroup(group.id, { collapsed: !group.collapsed })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ items: groupMenu(group), x: e.clientX, y: e.clientY });
                  }}
                  title={`${group.name} — click to ${group.collapsed ? "expand" : "collapse"}, right-click for options`}
                  className="flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-semibold text-white shadow-sm"
                  style={{ background: group.color }}
                >
                  {group.name}
                  {group.collapsed && <span className="rounded bg-black/20 px-1 text-[10px]">{memberCount}</span>}
                </button>
              )}
              {!hidden && (
                <div
                  ref={(el) => {
                    if (el) tabRefs.current.set(tab.id, el);
                    else tabRefs.current.delete(tab.id);
                  }}
                  role="tab"
                  aria-selected={inPane}
                  tabIndex={isFocused ? 0 : -1}
                  title={tab.kind === "pdf" ? tab.path : `Canvas · ${tab.title}`}
                  onPointerDown={(e) => onPointerDown(e, tab)}
                  onPointerMove={onPointerMove}
                  onPointerUp={(e) => onPointerUp(e, tab)}
                  onPointerCancel={() => (drag.current = null)}
                  onAuxClick={(e) => e.button === 1 && closeTab(tab.id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && activateTab(tab.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ items: tabMenu(tab), x: e.clientX, y: e.clientY });
                  }}
                  className={cx(
                    "group relative flex shrink-0 items-center gap-2 rounded-md pl-2.5 pr-1 text-[12.5px] transition-colors",
                    tab.pinned ? "max-w-[64px]" : "w-[196px] min-w-[110px] max-w-[220px]",
                    inPane ? "bg-surface text-text shadow-sm ring-1 ring-border" : "text-muted hover:bg-hover hover:text-text",
                    selectedTabs.includes(tab.id) && "ring-2 ring-accent/60",
                  )}
                  style={{ height: "var(--tab-h)" }}
                >
                  {group && <span className="absolute inset-x-2 top-0 h-[2px] rounded-full" style={{ background: group.color }} aria-hidden />}
                  {isFocused && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-accent" aria-hidden />}
                  {tab.pinned ? (
                    <Pin size={13} className="shrink-0 text-accent" />
                  ) : tab.kind === "canvas" ? (
                    <Shapes size={14} className="shrink-0 text-accent opacity-80" />
                  ) : (
                    <FileText size={14} className="shrink-0 opacity-70" />
                  )}
                  {!tab.pinned && <span className="min-w-0 flex-1 truncate">{tab.title}</span>}
                  {!tab.pinned && (
                    <button
                      type="button"
                      aria-label={`Close ${tab.title}`}
                      title={isDirty ? "Unsaved changes — close (Ctrl+W)" : "Close (Ctrl+W)"}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className={cx(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded text-subtle hover:bg-hover hover:text-text",
                        !inPane && !isDirty && "opacity-0 group-hover:opacity-100",
                      )}
                    >
                      {isDirty ? <span className="h-2 w-2 rounded-full bg-accent group-hover:hidden" /> : null}
                      <X size={13} className={cx(isDirty && "hidden group-hover:block")} />
                    </button>
                  )}
                </div>
              )}
            </Fragment>
          );
        })}
        <IconButton label="Open document (Ctrl+O)" size="sm" onClick={openDocumentsDialog}>
          <Plus size={16} />
        </IconButton>
        {selectedTabs.length > 1 && (
          <button
            type="button"
            onClick={() => createGroup(selectedTabs)}
            className="ml-1 inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-accent px-2 text-[11.5px] font-medium text-accent-fg"
          >
            <Layers size={12} /> Group {selectedTabs.length}
          </button>
        )}
        <div data-tauri-drag-region className="h-full min-w-[24px] flex-1" />
      </div>

      <MusicButton />
      <IconButton label="Canvas drawer (Alt+C)" active={drawerOpen} onClick={() => toggleDrawer()}>
        <Shapes size={16} />
      </IconButton>
      <IconButton label="Command palette (Ctrl+K)" onClick={() => useApp.setState({ paletteOpen: true })}>
        <Command size={16} />
      </IconButton>
      <IconButton label="Settings (Ctrl+,)" onClick={() => useApp.setState({ settingsOpen: true })}>
        <SettingsIcon size={16} />
      </IconButton>
      {custom && <div className="ml-1 h-4 w-px bg-border" aria-hidden />}
      {custom && <WindowControls />}

      {menu && <MenuPopup point={{ x: menu.x, y: menu.y }} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
