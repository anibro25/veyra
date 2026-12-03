import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backend } from "./lib/backend";
import { extension } from "./lib/format";
import { openDocumentsDialog, toggleFullscreen } from "./lib/actions";
import {
  closeTab,
  confirmDialog,
  cycleTab,
  goHome,
  loadSettings,
  openPaths,
  refreshRecents,
  reopenClosedTab,
  restoreSession,
  useApp,
} from "./store/app";
import { TabStrip } from "./components/TabStrip";
import { Home } from "./components/Home";
import { PdfReader } from "./components/pdf/PdfReader";
import { CommandPalette } from "./components/CommandPalette";
import { SettingsDialog } from "./components/Settings";
import { DialogHost, DropOverlay, Toasts } from "./components/Overlays";

/** Expands dropped folders into the PDFs they contain. */
async function openDropped(paths: string[]) {
  const files: string[] = [];
  for (const p of paths) {
    if (extension(p)) {
      files.push(p);
      continue;
    }
    const inFolder = await backend.listPdfsInFolder(p, true).catch(() => [] as string[]);
    files.push(...inFolder);
  }
  if (files.length > 12) {
    const ok = await confirmDialog({
      title: `Open ${files.length} documents?`,
      message: "Each document opens in its own tab.",
      confirmLabel: "Open all",
    });
    if (!ok) return;
  }
  if (files.length) await openPaths(files);
}

function useTheme() {
  const settings = useApp((s) => s.settings);
  const resolved = useApp((s) => s.resolvedTheme);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const resolve = () =>
      useApp.setState({
        resolvedTheme: settings.theme === "system" ? (media.matches ? "dark" : "light") : settings.theme,
      });
    resolve();
    media.addEventListener("change", resolve);
    return () => media.removeEventListener("change", resolve);
  }, [settings.theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.density = settings.density;
    root.dataset.contrast = settings.highContrast ? "high" : "normal";
    root.dataset.motion = settings.reduceMotion ? "reduced" : "full";
    root.style.setProperty("--accent", settings.accent);
    root.style.setProperty("--ui-font-size", `${Math.round(14 * settings.uiScale * 10) / 10}px`);
  }, [resolved, settings.density, settings.highContrast, settings.reduceMotion, settings.accent, settings.uiScale]);

  // Windows 11 Mica backdrop (silently unavailable on Windows 10).
  useEffect(() => {
    let live = true;
    backend
      .applyMica(resolved === "dark")
      .then((ok) => live && document.documentElement.classList.toggle("mica", ok && !settings.highContrast))
      .catch(() => document.documentElement.classList.remove("mica"));
    return () => {
      live = false;
    };
  }, [resolved, settings.highContrast]);
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (ctrl && key === "k") useApp.setState({ paletteOpen: !s.paletteOpen });
      else if (s.dialog || s.paletteOpen) handled = false;
      else if (ctrl && key === "o") openDocumentsDialog();
      else if (ctrl && key === ",") useApp.setState({ settingsOpen: true });
      else if (ctrl && e.shiftKey && key === "t") reopenClosedTab();
      else if (ctrl && key === "w") s.activeId && closeTab(s.activeId);
      else if (ctrl && e.key === "Tab") cycleTab(e.shiftKey ? -1 : 1);
      else if (e.altKey && e.key === "Home") goHome();
      else if (e.key === "F11") toggleFullscreen();
      // Block browser behaviours (reload, print, view source, downloads) that make no sense here.
      // The reader still receives these keys, e.g. Ctrl+R rotates and F5 starts a presentation.
      else if ((ctrl && ["r", "p", "u", "j"].includes(key)) || e.key === "F5") {
        e.preventDefault();
        return;
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Only allow the native context menu where it is useful (text fields and selected text).
    const onContext = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea") || window.getSelection()?.toString()) return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContext);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("contextmenu", onContext);
    };
  }, []);
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const mounted = useApp((s) => s.mounted);
  const hideChrome = useApp((s) => (s.focusMode || s.presentation) && s.activeId !== null);

  useTheme();
  useGlobalShortcuts();

  // Startup: settings → previous session → library → files passed by Windows.
  useEffect(() => {
    let live = true;
    (async () => {
      await loadSettings();
      await restoreSession();
      await refreshRecents();
      if (!live) return;
      useApp.setState({ ready: true });
      const launch = await backend.takeLaunchFiles().catch(() => [] as string[]);
      if (launch.length) await openPaths(launch);
    })();
    return () => {
      live = false;
    };
  }, []);

  // Files opened from Explorer while VEYRA is already running.
  useEffect(() => {
    const un = listen<string[]>("open-files", (e) => openPaths(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Native drag-and-drop of files and folders.
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter" || p.type === "over") useApp.setState({ dropActive: true });
      else if (p.type === "leave") useApp.setState({ dropActive: false });
      else if (p.type === "drop") {
        useApp.setState({ dropActive: false });
        openDropped(p.paths);
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Window title follows the active document.
  useEffect(() => {
    const title = tabs.find((t) => t.id === activeId)?.title;
    const text = title ? `${title} — VEYRA` : "VEYRA";
    document.title = text;
    getCurrentWindow().setTitle(text).catch(() => undefined);
  }, [tabs, activeId]);

  if (!ready) {
    return <div className="h-full bg-bg" />;
  }

  return (
    <div className="flex h-full flex-col">
      {!hideChrome && <TabStrip />}
      <div className="relative min-h-0 flex-1">
        {activeId === null && <Home />}
        {tabs
          .filter((t) => mounted.includes(t.id) || t.id === activeId)
          .map((t) => (
            <div key={t.id} className="absolute inset-0" style={{ display: t.id === activeId ? "block" : "none" }}>
              <PdfReader tab={t} active={t.id === activeId} />
            </div>
          ))}
      </div>
      <CommandPalette />
      <SettingsDialog />
      <DialogHost />
      <DropOverlay />
      <Toasts />
    </div>
  );
}

