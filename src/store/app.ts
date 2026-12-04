import { create } from "zustand";
import { backend, errorMessage } from "../lib/backend";
import { baseName, extension, stripExtension } from "../lib/format";
import { parseLink, type LinkTarget } from "../lib/links";
import { readerRegistry } from "../lib/readers";
import type { ToolId } from "../lib/annotations/model";
import {
  DEFAULT_SETTINGS,
  GROUP_COLORS,
  uid,
  type CanvasMeta,
  type DocumentRow,
  type Settings,
  type SplitState,
  type Tab,
  type TabGroup,
  type ViewState,
} from "../lib/types";

/** How many views stay alive in the background (others restore on demand). */
const MAX_MOUNTED = 5;

export interface DialogRequest {
  kind: "confirm" | "prompt";
  title: string;
  message?: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  alternateLabel?: string;
  danger?: boolean;
  inputType?: "text" | "password";
  defaultValue?: string;
  placeholder?: string;
  resolve: (value: string | boolean | null) => void;
}

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
  action?: { label: string; run: () => void };
}

interface AppState {
  ready: boolean;
  platform: string;
  settings: Settings;
  resolvedTheme: "dark" | "light";
  wallpaperUrl: string | null;
  tabs: Tab[];
  groups: TabGroup[];
  selectedTabs: string[];
  activeId: string | null;
  split: SplitState | null;
  focusedPane: "primary" | "secondary";
  mounted: string[];
  recents: DocumentRow[];
  canvases: CanvasMeta[];
  closed: Array<{ path: string; title: string }>;
  dirty: string[];
  pendingReveal: Record<string, LinkTarget>;
  tool: ToolId;
  drawerOpen: boolean;
  drawerCanvasId: string | null;
  paletteOpen: boolean;
  settingsOpen: boolean;
  settingsSection: string | null;
  focusMode: boolean;
  presentation: boolean;
  dropActive: boolean;
  toolDialog: "merge" | "images" | null;
  dialog: DialogRequest | null;
  toasts: Toast[];
}

export const useApp = create<AppState>(() => ({
  ready: false,
  platform: "windows",
  settings: DEFAULT_SETTINGS,
  resolvedTheme: "dark",
  wallpaperUrl: null,
  tabs: [],
  groups: [],
  selectedTabs: [],
  activeId: null,
  split: null,
  focusedPane: "primary",
  mounted: [],
  recents: [],
  canvases: [],
  closed: [],
  dirty: [],
  pendingReveal: {},
  tool: "select",
  drawerOpen: false,
  drawerCanvasId: null,
  paletteOpen: false,
  settingsOpen: false,
  settingsSection: null,
  focusMode: false,
  presentation: false,
  dropActive: false,
  toolDialog: null,
  dialog: null,
  toasts: [],
}));

const set = useApp.setState;
const get = useApp.getState;

// ---------------------------------------------------------------- feedback

let toastCounter = 0;
export function toast(message: string, tone: Toast["tone"] = "info", action?: Toast["action"]): void {
  showToast(message, tone, action);
}

function showToast(message: string, tone: Toast["tone"], action?: Toast["action"]) {
  const id = ++toastCounter;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone, action }] }));
  window.setTimeout(() => dismissToast(id), tone === "error" ? 7000 : action ? 6000 : 3500);
  return id;
}

/** Hint shown while the user picks a spot for a placement; it disappears as soon as the place tool ends. */
export function placeHint(message: string) {
  const id = showToast(message, "info");
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    unsub();
  };
  const unsub = useApp.subscribe((s, prev) => {
    if (done || s.tool === prev.tool || s.tool === "place") return;
    finish();
    dismissToast(id);
  });
  window.setTimeout(finish, 4000);
}

export function dismissToast(id: number) {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

export function confirmDialog(options: Omit<DialogRequest, "kind" | "resolve" | "alternateLabel">): Promise<boolean> {
  return new Promise((resolve) => {
    get().dialog?.resolve(null);
    set({ dialog: { ...options, kind: "confirm", resolve: (v) => resolve(v === true) } });
  });
}

/** Three-way question, e.g. Save / Don't save / Cancel. */
export function choiceDialog(
  options: Omit<DialogRequest, "kind" | "resolve"> & { alternateLabel: string },
): Promise<"confirm" | "alternate" | "cancel"> {
  return new Promise((resolve) => {
    get().dialog?.resolve(null);
    set({
      dialog: {
        ...options,
        kind: "confirm",
        resolve: (v) => resolve(v === true ? "confirm" : v === "alternate" ? "alternate" : "cancel"),
      },
    });
  });
}

export function promptDialog(options: Omit<DialogRequest, "kind" | "resolve">): Promise<string | null> {
  return new Promise((resolve) => {
    get().dialog?.resolve(null);
    set({
      dialog: { ...options, kind: "prompt", resolve: (v) => resolve(typeof v === "string" ? v : null) },
    });
  });
}

export function closeDialog(value: string | boolean | null) {
  const dialog = get().dialog;
  set({ dialog: null });
  dialog?.resolve(value);
}

// ---------------------------------------------------------------- settings

export async function loadSettings() {
  const raw = await backend.getSettings().catch(() => ({}) as Record<string, string>);
  const settings: Settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
    if (raw[key] === undefined) continue;
    try {
      const value = JSON.parse(raw[key]);
      const def = DEFAULT_SETTINGS[key];
      if (typeof value !== typeof def) continue;
      if (Array.isArray(def) !== Array.isArray(value)) continue;
      // Objects are merged with defaults so new fields get sensible values.
      const merged = def && typeof def === "object" && !Array.isArray(def) ? { ...def, ...value } : value;
      (settings as unknown as Record<string, unknown>)[key] = merged;
    } catch {
      /* ignore malformed values and keep the default */
    }
  }
  set({ settings });
}

export function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  set((s) => ({ settings: { ...s.settings, [key]: value } }));
  backend.setSetting(key, JSON.stringify(value)).catch((e) => toast(errorMessage(e), "error"));
}

export function resetSettings() {
  const keep = { profile: get().settings.profile, defaultCanvasId: get().settings.defaultCanvasId };
  set({ settings: { ...DEFAULT_SETTINGS, ...keep } });
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (key in keep) continue;
    backend.setSetting(key, JSON.stringify(value)).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- library

export async function refreshRecents() {
  try {
    const recents = await backend.listDocuments(get().settings.recentLimit);
    set({ recents });
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

export async function refreshCanvases() {
  try {
    set({ canvases: await backend.listCanvases() });
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

export async function setDocumentFlags(path: string, flags: { pinned?: boolean; favourite?: boolean }) {
  set((s) => ({ recents: s.recents.map((d) => (d.path === path ? { ...d, ...flags } : d)) }));
  try {
    await backend.setDocumentFlags(path, flags);
  } catch (e) {
    toast(errorMessage(e), "error");
    refreshRecents();
  }
}

export async function forgetDocument(path: string) {
  const ok = await confirmDialog({
    title: "Remove from library?",
    message:
      "VEYRA forgets this document, including its reading position, bookmarks and annotations. The file itself is not touched.",
    confirmLabel: "Remove",
    danger: true,
  });
  if (!ok) return;
  set((s) => ({ recents: s.recents.filter((d) => d.path !== path) }));
  await backend.forgetDocument(path).catch((e) => toast(errorMessage(e), "error"));
}

export async function clearHistory() {
  try {
    await backend.clearHistory();
    set((s) => ({ closed: [], tabs: s.tabs.map((t) => ({ ...t, view: undefined })) }));
    await refreshRecents();
    toast("Reading history cleared.", "success");
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

// ---------------------------------------------------------------- dirty documents

export function setDirty(path: string, dirty: boolean) {
  set((s) => {
    const has = s.dirty.includes(path);
    if (dirty === has) return {};
    return { dirty: dirty ? [...s.dirty, path] : s.dirty.filter((p) => p !== path) };
  });
}

export const isDirty = (path: string) => get().dirty.includes(path);

// ---------------------------------------------------------------- tabs

const SUPPORTED = new Set(["pdf"]);
const PLANNED: Record<string, string> = {
  epub: "e-books",
  mobi: "e-books",
  azw3: "e-books",
  docx: "Word documents",
  doc: "Word documents",
  odt: "Word documents",
  rtf: "Word documents",
  xlsx: "spreadsheets",
  xls: "spreadsheets",
  ods: "spreadsheets",
  csv: "spreadsheets",
  pptx: "presentations",
  ppt: "presentations",
  odp: "presentations",
  txt: "text files",
  md: "Markdown files",
};

export const focusedTabId = (): string | null => {
  const { split, focusedPane, activeId } = get();
  return split && focusedPane === "secondary" ? split.secondaryId : activeId;
};

export async function openPaths(paths: string[]) {
  let lastId: string | null = null;
  const rejected: string[] = [];
  for (const raw of paths) {
    if (raw.startsWith("veyra://")) {
      const target = parseLink(raw);
      if (target) await openLink(target);
      else toast("That VEYRA link is damaged.", "error");
      continue;
    }
    const path = raw;
    const ext = extension(path);
    if (!SUPPORTED.has(ext)) {
      rejected.push(PLANNED[ext] ? `${baseName(path)} (${PLANNED[ext]} arrive in a later version)` : baseName(path));
      continue;
    }
    const existing = get().tabs.find((t) => t.kind === "pdf" && t.path.toLowerCase() === path.toLowerCase());
    if (existing) {
      lastId = existing.id;
      continue;
    }
    const info = await backend.fileInfo(path).catch(() => null);
    if (!info?.exists) {
      toast(`“${baseName(path)}” could not be found. It may have been moved or deleted.`, "error");
      continue;
    }
    const tab: Tab = { id: uid("t"), kind: "pdf", path, title: stripExtension(baseName(path)), pinned: false, groupId: null };
    set((s) => ({ tabs: [...s.tabs, tab] }));
    lastId = tab.id;
  }
  if (rejected.length) toast(`This version of VEYRA opens PDF files. Not opened: ${rejected.join(", ")}`, "info");
  if (lastId) activateTab(lastId);
  persistSession();
}

/** Opens (or switches to) a document and shows the linked page, area or text. */
export async function openLink(target: LinkTarget) {
  const tab = get().tabs.find((t) => t.kind === "pdf" && t.path.toLowerCase() === target.file.toLowerCase());
  if (tab) {
    activateTab(tab.id);
    const reader = readerRegistry.get(tab.id);
    if (reader) {
      requestAnimationFrame(() => reader.reveal(target));
      return;
    }
  }
  set((s) => ({ pendingReveal: { ...s.pendingReveal, [target.file.toLowerCase()]: target } }));
  if (!tab) await openPaths([target.file]);
}

export function takePendingReveal(path: string): LinkTarget | undefined {
  const key = path.toLowerCase();
  const target = get().pendingReveal[key];
  if (target) {
    set((s) => {
      const next = { ...s.pendingReveal };
      delete next[key];
      return { pendingReveal: next };
    });
  }
  return target;
}

export function openCanvasTab(id: string, name: string) {
  const existing = get().tabs.find((t) => t.kind === "canvas" && t.canvasId === id);
  if (existing) {
    activateTab(existing.id);
    return;
  }
  const tab: Tab = { id: uid("t"), kind: "canvas", path: "", canvasId: id, title: name, pinned: false, groupId: null };
  set((s) => ({ tabs: [...s.tabs, tab] }));
  activateTab(tab.id);
}

function touchMounted(ids: Array<string | null | undefined>) {
  set((s) => {
    const keep = ids.filter((x): x is string => !!x);
    return { mounted: [...keep, ...s.mounted.filter((m) => !keep.includes(m))].slice(0, MAX_MOUNTED) };
  });
}

/** Shows a tab in the focused pane (or focuses the pane already showing it). */
export function activateTab(id: string | null) {
  const { split, focusedPane, activeId } = get();
  if (id && split) {
    if (id === split.secondaryId) set({ focusedPane: "secondary" });
    else if (id === activeId) set({ focusedPane: "primary" });
    else if (focusedPane === "secondary") set({ split: { ...split, secondaryId: id } });
    else set({ activeId: id });
  } else {
    set({ activeId: id, focusedPane: "primary" });
  }
  // Expanding a collapsed group when one of its tabs is shown.
  const tab = id ? get().tabs.find((t) => t.id === id) : null;
  if (tab?.groupId) set((s) => ({ groups: s.groups.map((g) => (g.id === tab.groupId ? { ...g, collapsed: false } : g)) }));
  touchMounted([get().activeId, get().split?.secondaryId]);
  set({ paletteOpen: false, selectedTabs: [] });
  persistSession();
}

export function goHome() {
  set({ activeId: null, split: null, focusedPane: "primary", focusMode: false });
  persistSession();
}

async function confirmClose(tab: Tab): Promise<boolean> {
  if (tab.kind !== "pdf" || !isDirty(tab.path)) return true;
  if (get().tabs.filter((t) => t.path === tab.path).length > 1) return true;
  activateTab(tab.id);
  const choice = await choiceDialog({
    title: `Save changes to “${tab.title}”?`,
    message: "Your page or form changes will be lost if you don't save them. Annotations are kept either way.",
    confirmLabel: "Save",
    alternateLabel: "Don't save",
  });
  if (choice === "cancel") return false;
  if (choice === "alternate") {
    setDirty(tab.path, false);
    return true;
  }
  const reader = readerRegistry.get(tab.id);
  return reader ? reader.save() : false;
}

export async function closeTab(id: string, force = false) {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab) return;
  if (!force && !(await confirmClose(tab))) return;
  const { tabs, activeId, split } = get();
  const index = tabs.findIndex((t) => t.id === id);
  const remaining = tabs.filter((t) => t.id !== id);
  let nextActive = activeId;
  let nextSplit = split;
  if (split && split.secondaryId === id) {
    nextSplit = null;
  } else if (split && activeId === id) {
    nextActive = split.secondaryId;
    nextSplit = null;
  } else if (activeId === id) {
    nextActive = remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
  }
  set((s) => ({
    tabs: remaining,
    split: nextSplit,
    focusedPane: nextSplit ? s.focusedPane : "primary",
    mounted: s.mounted.filter((m) => m !== id),
    groups: s.groups.filter((g) => remaining.some((t) => t.groupId === g.id)),
    closed:
      tab.kind === "pdf"
        ? [{ path: tab.path, title: tab.title }, ...s.closed.filter((c) => c.path !== tab.path)].slice(0, 20)
        : s.closed,
  }));
  if (tab.kind === "pdf" && !remaining.some((t) => t.path === tab.path)) setDirty(tab.path, false);
  if (nextActive !== activeId || nextSplit !== split) activateTab(nextActive);
  if (!get().activeId) set({ focusMode: false, presentation: false });
  persistSession();
}

export async function closeOtherTabs(id: string) {
  for (const tab of [...get().tabs]) {
    if (tab.id !== id && !tab.pinned) await closeTab(tab.id);
  }
  activateTab(id);
}

export async function closeAllTabs() {
  for (const tab of [...get().tabs]) {
    if (!tab.pinned) await closeTab(tab.id);
  }
}

export function reopenClosedTab() {
  const [last, ...rest] = get().closed;
  if (!last) return;
  set({ closed: rest });
  openPaths([last.path]);
}

export function duplicateTab(id: string): string | undefined {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab) return undefined;
  const copy: Tab = { ...tab, id: uid("t"), pinned: false };
  set((s) => {
    const i = s.tabs.findIndex((t) => t.id === id);
    const tabs = [...s.tabs];
    tabs.splice(i + 1, 0, copy);
    return { tabs };
  });
  return copy.id;
}

export function togglePinTab(id: string) {
  set((s) => {
    const tabs = s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned, groupId: null } : t));
    tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    return { tabs, groups: s.groups.filter((g) => tabs.some((t) => t.groupId === g.id)) };
  });
  persistSession();
}

export function moveTab(id: string, toIndex: number) {
  set((s) => {
    const from = s.tabs.findIndex((t) => t.id === id);
    if (from < 0) return {};
    const tabs = [...s.tabs];
    const [tab] = tabs.splice(from, 1);
    const pinnedCount = tabs.filter((t) => t.pinned).length;
    const bounded = tab.pinned
      ? Math.min(Math.max(toIndex, 0), pinnedCount)
      : Math.min(Math.max(toIndex, pinnedCount), tabs.length);
    // A tab dropped between two tabs of a group joins it; dropped outside its group, it leaves.
    const before = tabs[bounded - 1];
    const after = tabs[bounded];
    let groupId = tab.groupId;
    if (!tab.pinned && before?.groupId && before.groupId === after?.groupId) groupId = before.groupId;
    else if (groupId && before?.groupId !== groupId && after?.groupId !== groupId) groupId = null;
    tabs.splice(bounded, 0, { ...tab, groupId });
    return { tabs, groups: s.groups.filter((g) => tabs.some((t) => t.groupId === g.id)) };
  });
  persistSession();
}

export function visibleTabOrder(): Tab[] {
  const { tabs, groups } = get();
  return tabs.filter((t) => !t.groupId || !groups.find((g) => g.id === t.groupId)?.collapsed);
}

export function cycleTab(direction: 1 | -1) {
  const tabs = visibleTabOrder();
  if (!tabs.length) return;
  const current = focusedTabId();
  const i = tabs.findIndex((t) => t.id === current);
  if (i < 0) {
    activateTab(direction === 1 ? tabs[0].id : tabs[tabs.length - 1].id);
    return;
  }
  activateTab(tabs[(i + direction + tabs.length) % tabs.length].id);
}

export function setTabView(id: string, view: ViewState) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, view } : t)) }));
  persistSession();
}

export function setTabTitle(id: string, title: string) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id && t.title !== title ? { ...t, title } : t)) }));
}

/** Points every tab of a document at its new path (after Save As). */
export function retargetTabs(oldPath: string, newPath: string) {
  set((s) => ({
    tabs: s.tabs.map((t) =>
      t.kind === "pdf" && t.path === oldPath ? { ...t, path: newPath, title: stripExtension(baseName(newPath)) } : t,
    ),
  }));
  persistSession();
}

export function toggleTabSelection(id: string) {
  set((s) => ({
    selectedTabs: s.selectedTabs.includes(id) ? s.selectedTabs.filter((x) => x !== id) : [...s.selectedTabs, id],
  }));
}

// ---------------------------------------------------------------- tab groups

export function createGroup(tabIds: string[], name?: string): string | undefined {
  const ids = tabIds.filter((id) => get().tabs.some((t) => t.id === id && !t.pinned));
  if (!ids.length) return undefined;
  const used = new Set(get().groups.map((g) => g.color));
  const color = GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[get().groups.length % GROUP_COLORS.length];
  const group: TabGroup = { id: uid("g"), name: name ?? `Group ${get().groups.length + 1}`, color, collapsed: false };
  set((s) => {
    const firstIndex = s.tabs.findIndex((t) => ids.includes(t.id));
    const members = s.tabs.filter((t) => ids.includes(t.id)).map((t) => ({ ...t, groupId: group.id }));
    const before = s.tabs.slice(0, firstIndex).filter((t) => !ids.includes(t.id));
    const after = s.tabs.slice(firstIndex).filter((t) => !ids.includes(t.id));
    const tabs = [...before, ...members, ...after];
    return {
      tabs,
      groups: [...s.groups.filter((g) => tabs.some((t) => t.groupId === g.id)), group],
      selectedTabs: [],
    };
  });
  persistSession();
  return group.id;
}

export function updateGroup(id: string, patch: Partial<TabGroup>) {
  set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
  persistSession();
}

export function ungroup(id: string) {
  set((s) => ({
    groups: s.groups.filter((g) => g.id !== id),
    tabs: s.tabs.map((t) => (t.groupId === id ? { ...t, groupId: null } : t)),
  }));
  persistSession();
}

export function removeFromGroup(tabId: string) {
  set((s) => {
    const tabs = s.tabs.map((t) => (t.id === tabId ? { ...t, groupId: null } : t));
    return { tabs, groups: s.groups.filter((g) => tabs.some((t) => t.groupId === g.id)) };
  });
  persistSession();
}

export function addToGroup(tabId: string, groupId: string) {
  set((s) => {
    const tab = s.tabs.find((t) => t.id === tabId);
    if (!tab || tab.pinned) return {};
    const rest = s.tabs.filter((t) => t.id !== tabId);
    const lastIndex = rest.map((t) => t.groupId).lastIndexOf(groupId);
    rest.splice(lastIndex + 1, 0, { ...tab, groupId });
    return { tabs: rest, groups: s.groups.filter((g) => rest.some((t) => t.groupId === g.id)) };
  });
  persistSession();
}

export async function closeGroup(id: string) {
  for (const tab of get().tabs.filter((t) => t.groupId === id)) await closeTab(tab.id);
}

/** Shows the first two tabs of a group side by side. */
export function openGroupSplit(id: string) {
  const members = get().tabs.filter((t) => t.groupId === id);
  updateGroup(id, { collapsed: false });
  if (members.length >= 2) {
    set({
      activeId: members[0].id,
      split: { orientation: "row", secondaryId: members[1].id, ratio: 0.5 },
      focusedPane: "primary",
    });
    touchMounted([members[0].id, members[1].id]);
    persistSession();
  } else if (members[0]) activateTab(members[0].id);
}

// ---------------------------------------------------------------- split view

/** Opens `tabId` (or a copy of the focused tab) next to the main pane. */
export function splitWith(tabId: string | null, orientation: "row" | "column" = "row") {
  const primary = get().activeId;
  if (!primary) return;
  let secondary: string | null | undefined = tabId;
  if (!secondary || secondary === primary) {
    const candidate = get().tabs.find((t) => t.id !== primary);
    secondary = tabId === primary || !candidate ? duplicateTab(primary) : candidate.id;
  }
  if (!secondary) return;
  set({ split: { orientation, secondaryId: secondary, ratio: 0.5 }, focusedPane: "secondary" });
  touchMounted([primary, secondary]);
  persistSession();
}

export function closeSplit() {
  const { split, focusedPane } = get();
  if (!split) return;
  if (focusedPane === "secondary") set({ activeId: split.secondaryId });
  set({ split: null, focusedPane: "primary" });
  persistSession();
}

export function setSplit(patch: Partial<SplitState>) {
  set((s) => (s.split ? { split: { ...s.split, ...patch } } : {}));
  persistSession();
}

export function swapPanes() {
  const { split, activeId } = get();
  if (!split || !activeId) return;
  set({ activeId: split.secondaryId, split: { ...split, secondaryId: activeId } });
  persistSession();
}

export function focusPane(pane: "primary" | "secondary") {
  if (get().focusedPane !== pane) set({ focusedPane: pane });
}

// ---------------------------------------------------------------- tools & drawer

export function setTool(tool: ToolId) {
  set({ tool });
}

export function toggleDrawer(open?: boolean) {
  set((s) => ({ drawerOpen: open ?? !s.drawerOpen }));
  persistSession();
}

// ---------------------------------------------------------------- session

interface SavedSession {
  tabs: Array<Pick<Tab, "kind" | "path" | "canvasId" | "title" | "pinned" | "groupId" | "view">>;
  groups: TabGroup[];
  activeIndex: number;
  split: { orientation: "row" | "column"; secondaryIndex: number; ratio: number } | null;
  drawerOpen: boolean;
  drawerCanvasId: string | null;
}

let sessionTimer: number | undefined;
export function persistSession() {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(() => {
    const { tabs, groups, activeId, split, ready, drawerOpen, drawerCanvasId } = get();
    if (!ready) return;
    const session: SavedSession = {
      tabs: tabs.map(({ kind, path, canvasId, title, pinned, groupId, view }) => ({
        kind,
        path,
        canvasId,
        title,
        pinned,
        groupId,
        view,
      })),
      groups,
      activeIndex: tabs.findIndex((t) => t.id === activeId),
      split: split
        ? {
            orientation: split.orientation,
            secondaryIndex: tabs.findIndex((t) => t.id === split.secondaryId),
            ratio: split.ratio,
          }
        : null,
      drawerOpen,
      drawerCanvasId,
    };
    backend.saveSession(JSON.stringify(session)).catch(() => undefined);
  }, 600);
}

export async function restoreSession() {
  const raw = await backend.loadSession().catch(() => null);
  if (!raw) return;
  try {
    const session = JSON.parse(raw) as Partial<SavedSession> & { activePath?: string };
    set({ drawerOpen: !!session.drawerOpen, drawerCanvasId: session.drawerCanvasId ?? null });
    if (!get().settings.restoreSession) return;
    const slots: Array<Tab | null> = [];
    for (const saved of session.tabs ?? []) {
      const kind = saved.kind ?? "pdf";
      if (kind === "pdf") {
        const info = await backend.fileInfo(saved.path).catch(() => null);
        if (!info?.exists || extension(saved.path) !== "pdf") {
          slots.push(null);
          continue;
        }
      } else if (!saved.canvasId || !get().canvases.some((c) => c.id === saved.canvasId)) {
        slots.push(null);
        continue;
      }
      slots.push({
        id: uid("t"),
        kind,
        path: saved.path ?? "",
        canvasId: saved.canvasId,
        title: saved.title,
        pinned: !!saved.pinned,
        groupId: saved.groupId ?? null,
        view: saved.view,
      });
    }
    const live = slots.filter((t): t is Tab => !!t);
    const groups = (session.groups ?? []).filter((g) => live.some((t) => t.groupId === g.id));
    set({ tabs: live, groups });
    const active =
      session.activeIndex !== undefined ? slots[session.activeIndex] : live.find((t) => t.path === session.activePath);
    if (active) activateTab(active.id);
    const secondary = session.split ? slots[session.split.secondaryIndex] : null;
    if (active && secondary && secondary.id !== active.id && session.split) {
      set({ split: { orientation: session.split.orientation, secondaryId: secondary.id, ratio: session.split.ratio } });
      touchMounted([active.id, secondary.id]);
    }
  } catch {
    /* a damaged session is simply ignored */
  }
}
