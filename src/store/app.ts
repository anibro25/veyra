import { create } from "zustand";
import { backend, errorMessage } from "../lib/backend";
import { baseName, extension, stripExtension } from "../lib/format";
import {
  DEFAULT_SETTINGS,
  type DocTab,
  type DocumentRow,
  type Settings,
  type ViewState,
} from "../lib/types";

/** How many document readers stay alive in the background (others restore on demand). */
const MAX_MOUNTED = 4;

export interface DialogRequest {
  kind: "confirm" | "prompt";
  title: string;
  message?: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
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
}

interface AppState {
  ready: boolean;
  settings: Settings;
  resolvedTheme: "dark" | "light";
  tabs: DocTab[];
  activeId: string | null;
  mounted: string[];
  recents: DocumentRow[];
  closed: Array<{ path: string; title: string }>;
  paletteOpen: boolean;
  settingsOpen: boolean;
  focusMode: boolean;
  presentation: boolean;
  dropActive: boolean;
  dialog: DialogRequest | null;
  toasts: Toast[];
}

export const useApp = create<AppState>(() => ({
  ready: false,
  settings: DEFAULT_SETTINGS,
  resolvedTheme: "dark",
  tabs: [],
  activeId: null,
  mounted: [],
  recents: [],
  closed: [],
  paletteOpen: false,
  settingsOpen: false,
  focusMode: false,
  presentation: false,
  dropActive: false,
  dialog: null,
  toasts: [],
}));

const set = useApp.setState;
const get = useApp.getState;

let tabCounter = 0;
const newTabId = () => `tab-${Date.now().toString(36)}-${++tabCounter}`;

// ---------------------------------------------------------------- feedback

let toastCounter = 0;
export function toast(message: string, tone: Toast["tone"] = "info") {
  const id = ++toastCounter;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
  window.setTimeout(() => dismissToast(id), tone === "error" ? 6500 : 3500);
}

export function dismissToast(id: number) {
  set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

export function confirmDialog(
  options: Omit<DialogRequest, "kind" | "resolve">,
): Promise<boolean> {
  return new Promise((resolve) => {
    get().dialog?.resolve(null);
    set({ dialog: { ...options, kind: "confirm", resolve: (v) => resolve(v === true) } });
  });
}

export function promptDialog(
  options: Omit<DialogRequest, "kind" | "resolve">,
): Promise<string | null> {
  return new Promise((resolve) => {
    get().dialog?.resolve(null);
    set({
      dialog: {
        ...options,
        kind: "prompt",
        resolve: (v) => resolve(typeof v === "string" ? v : null),
      },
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
      if (typeof value === typeof DEFAULT_SETTINGS[key]) {
        (settings as unknown as Record<string, unknown>)[key] = value;
      }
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
  set({ settings: { ...DEFAULT_SETTINGS } });
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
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

export async function setDocumentFlags(path: string, flags: { pinned?: boolean; favourite?: boolean }) {
  set((s) => ({
    recents: s.recents.map((d) => (d.path === path ? { ...d, ...flags } : d)),
  }));
  try {
    await backend.setDocumentFlags(path, flags);
  } catch (e) {
    toast(errorMessage(e), "error");
    refreshRecents();
  }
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

export async function forgetDocument(path: string) {
  set((s) => ({ recents: s.recents.filter((d) => d.path !== path) }));
  await backend.forgetDocument(path).catch((e) => toast(errorMessage(e), "error"));
}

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

export async function openPaths(paths: string[]) {
  let lastId: string | null = null;
  const rejected: string[] = [];
  for (const path of paths) {
    const ext = extension(path);
    if (!SUPPORTED.has(ext)) {
      rejected.push(PLANNED[ext] ? `${baseName(path)} (${PLANNED[ext]} arrive in a later version)` : baseName(path));
      continue;
    }
    const existing = get().tabs.find((t) => t.path.toLowerCase() === path.toLowerCase());
    if (existing) {
      lastId = existing.id;
      continue;
    }
    const info = await backend.fileInfo(path).catch(() => null);
    if (!info?.exists) {
      toast(`“${baseName(path)}” could not be found. It may have been moved or deleted.`, "error");
      continue;
    }
    const tab: DocTab = { id: newTabId(), path, title: stripExtension(baseName(path)), pinned: false };
    set((s) => ({ tabs: [...s.tabs, tab] }));
    lastId = tab.id;
  }
  if (rejected.length) {
    toast(`This version of VEYRA opens PDF files. Not opened: ${rejected.join(", ")}`, "info");
  }
  if (lastId) activateTab(lastId);
  persistSession();
}

export function activateTab(id: string | null) {
  set((s) => ({
    activeId: id,
    mounted: id ? [id, ...s.mounted.filter((m) => m !== id)].slice(0, MAX_MOUNTED) : s.mounted,
    paletteOpen: false,
  }));
  persistSession();
}

export function goHome() {
  set({ activeId: null, focusMode: false });
  persistSession();
}

export function closeTab(id: string) {
  const { tabs, activeId } = get();
  const index = tabs.findIndex((t) => t.id === id);
  if (index < 0) return;
  const tab = tabs[index];
  const remaining = tabs.filter((t) => t.id !== id);
  let nextActive = activeId;
  if (activeId === id) {
    nextActive = remaining[Math.min(index, remaining.length - 1)]?.id ?? null;
  }
  set((s) => ({
    tabs: remaining,
    mounted: s.mounted.filter((m) => m !== id),
    closed: [{ path: tab.path, title: tab.title }, ...s.closed.filter((c) => c.path !== tab.path)].slice(0, 20),
  }));
  if (nextActive !== activeId) activateTab(nextActive);
  if (!nextActive) set({ focusMode: false, presentation: false });
  persistSession();
}

export function closeOtherTabs(id: string) {
  for (const tab of get().tabs) {
    if (tab.id !== id && !tab.pinned) closeTab(tab.id);
  }
  activateTab(id);
}

export function closeAllTabs() {
  for (const tab of get().tabs) {
    if (!tab.pinned) closeTab(tab.id);
  }
}

export function reopenClosedTab() {
  const [last, ...rest] = get().closed;
  if (!last) return;
  set({ closed: rest });
  openPaths([last.path]);
}

export function duplicateTab(id: string) {
  const tab = get().tabs.find((t) => t.id === id);
  if (!tab) return;
  const copy: DocTab = { ...tab, id: newTabId(), pinned: false };
  set((s) => {
    const i = s.tabs.findIndex((t) => t.id === id);
    const tabs = [...s.tabs];
    tabs.splice(i + 1, 0, copy);
    return { tabs };
  });
  activateTab(copy.id);
}

export function togglePinTab(id: string) {
  set((s) => {
    const tabs = s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
    // Pinned tabs always sit at the start of the strip.
    tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    return { tabs };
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
    tabs.splice(bounded, 0, tab);
    return { tabs };
  });
  persistSession();
}

export function cycleTab(direction: 1 | -1) {
  const { tabs, activeId } = get();
  if (!tabs.length) return;
  const i = tabs.findIndex((t) => t.id === activeId);
  if (i < 0) {
    activateTab(direction === 1 ? tabs[0].id : tabs[tabs.length - 1].id);
    return;
  }
  const next = i + direction;
  if (next < 0 || next >= tabs.length) goHome();
  else activateTab(tabs[next].id);
}

export function setTabView(id: string, view: ViewState) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, view } : t)) }));
  persistSession();
}

export function setTabTitle(id: string, title: string) {
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id && t.title !== title ? { ...t, title } : t)) }));
}

// ---------------------------------------------------------------- session

interface SavedSession {
  tabs: Array<{ path: string; title: string; pinned: boolean; view?: ViewState }>;
  activePath: string | null;
}

let sessionTimer: number | undefined;
export function persistSession() {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(() => {
    const { tabs, activeId, ready } = get();
    if (!ready) return;
    const session: SavedSession = {
      tabs: tabs.map(({ path, title, pinned, view }) => ({ path, title, pinned, view })),
      activePath: tabs.find((t) => t.id === activeId)?.path ?? null,
    };
    backend.saveSession(JSON.stringify(session)).catch(() => undefined);
  }, 600);
}

export async function restoreSession() {
  if (!get().settings.restoreSession) return;
  const raw = await backend.loadSession().catch(() => null);
  if (!raw) return;
  try {
    const session = JSON.parse(raw) as SavedSession;
    const tabs: DocTab[] = [];
    for (const saved of session.tabs ?? []) {
      const info = await backend.fileInfo(saved.path).catch(() => null);
      if (!info?.exists || extension(saved.path) !== "pdf") continue;
      tabs.push({ id: newTabId(), path: saved.path, title: saved.title, pinned: !!saved.pinned, view: saved.view });
    }
    set({ tabs });
    const active = tabs.find((t) => t.path === session.activePath);
    if (active) activateTab(active.id);
  } catch {
    /* a damaged session is simply ignored */
  }
}
