import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backend } from "./lib/backend";
import { extension } from "./lib/format";
import { eventToKey, isTypingTarget } from "./lib/keys";
import { commandContext, commandsForKey } from "./lib/commands";
import { flushAllAnnotations } from "./lib/annotations/store";
import { flushMusicSession, initMusic } from "./lib/music/player";
import { MusicPanel } from "./components/music/MusicPanel";
import {
  choiceDialog,
  confirmDialog,
  loadSettings,
  openPaths,
  refreshCanvases,
  refreshRecents,
  restoreSession,
  useApp,
} from "./store/app";
import { readerRegistry } from "./lib/readers";
import { TitleBar } from "./components/TitleBar";
import { Workspace } from "./components/Workspace";
import { CommandPalette } from "./components/CommandPalette";
import { SettingsDialog } from "./components/Settings";
import { DialogHost, DropOverlay, Toasts } from "./components/Overlays";
import { GlobalToolDialogs, IMAGE_EXTS } from "./components/ToolDialogs";
import { WALLPAPER_PRESETS } from "./lib/wallpapers";

/** Expands dropped folders into the PDFs they contain. */
async function openDropped(paths: string[]) {
  const files: string[] = [];
  const images: string[] = [];
  for (const p of paths) {
    const ext = extension(p);
    if (IMAGE_EXTS.includes(ext)) images.push(p);
    else if (ext) files.push(p);
    else files.push(...(await backend.listPdfsInFolder(p, true).catch(() => [] as string[])));
  }
  if (images.length && !files.length) {
    const ok = await confirmDialog({
      title: `Convert ${images.length} image${images.length === 1 ? "" : "s"} to PDF?`,
      message: "Images can also be dropped onto a canvas or pasted onto a page.",
      confirmLabel: "Convert",
    });
    if (ok) useApp.setState({ toolDialog: "images" });
    return;
  }
  if (files.length > 12) {
    const ok = await confirmDialog({ title: `Open ${files.length} documents?`, message: "Each document opens in its own tab.", confirmLabel: "Open all" });
    if (!ok) return;
  }
  if (files.length) await openPaths(files);
}

function useAppearance() {
  const settings = useApp((s) => s.settings);
  const resolved = useApp((s) => s.resolvedTheme);
  const wallpaperUrl = useApp((s) => s.wallpaperUrl);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const resolve = () => useApp.setState({ resolvedTheme: settings.theme === "system" ? (media.matches ? "dark" : "light") : settings.theme });
    resolve();
    media.addEventListener("change", resolve);
    return () => media.removeEventListener("change", resolve);
  }, [settings.theme]);

  // Load a custom wallpaper file into memory (presets are CSS only).
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    const w = settings.wallpaper;
    if (w && !w.startsWith("preset:")) {
      backend
        .readFile(w)
        .then((buf) => {
          if (!live) return;
          url = URL.createObjectURL(new Blob([buf]));
          useApp.setState({ wallpaperUrl: url });
        })
        .catch(() => useApp.setState({ wallpaperUrl: null }));
    } else useApp.setState({ wallpaperUrl: null });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [settings.wallpaper]);

  const hasWallpaper = !!settings.wallpaper && (settings.wallpaper.startsWith("preset:") ? !!WALLPAPER_PRESETS[settings.wallpaper] : !!wallpaperUrl);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.density = settings.density;
    root.dataset.contrast = settings.highContrast ? "high" : "normal";
    root.dataset.motion = settings.reduceMotion ? "reduced" : "full";
    root.style.setProperty("--accent", settings.accent);
    root.style.setProperty("--ui-font-size", `${Math.round(14 * settings.uiScale * 10) / 10}px`);
    root.style.setProperty("--glass-opacity", String(Math.max(0.25, 1 - settings.glass * 0.75)));
    root.style.setProperty("--wall-blur", `${settings.wallpaperBlur}px`);
    root.style.setProperty("--wall-dim", String(settings.wallpaperDim));
    root.classList.toggle("has-wallpaper", hasWallpaper && !settings.highContrast);
    root.classList.toggle("wall-behind-pages", hasWallpaper && settings.wallpaperBehindPages);
  }, [resolved, settings, hasWallpaper]);

  // Windows 11 Mica backdrop when no wallpaper is used.
  useEffect(() => {
    let live = true;
    if (hasWallpaper) {
      document.documentElement.classList.remove("mica");
      return;
    }
    backend
      .applyMica(resolved === "dark")
      .then((ok) => live && document.documentElement.classList.toggle("mica", ok && !settings.highContrast))
      .catch(() => document.documentElement.classList.remove("mica"));
    return () => {
      live = false;
    };
  }, [resolved, settings.highContrast, hasWallpaper]);

  return { hasWallpaper, wallpaperUrl };
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const key = eventToKey(e);
      if (!key) return;
      const s = useApp.getState();
      const typing = isTypingTarget(e.target);
      const inCanvas = !!(e.target as HTMLElement).closest?.("[data-canvas-drop]");
      const modal = s.dialog || s.settingsOpen || s.toolDialog;
      if (modal && key !== "Ctrl+K" && key !== "Ctrl+P") return;
      if (s.paletteOpen && key !== "Ctrl+K" && key !== "Ctrl+P") return;
      const ctx = commandContext();
      const cmd = commandsForKey(key).find((c) => (c.global || (!typing && !inCanvas)) && (!c.when || c.when(ctx)));
      if (cmd) {
        e.preventDefault();
        e.stopPropagation();
        cmd.run(ctx);
        return;
      }
      // Block browser behaviours (reload, print, view source, downloads) that make no sense here.
      if ((e.ctrlKey && ["R", "P", "U", "J"].includes(key.slice(-1))) || e.key === "F5" || e.key === "F7") e.preventDefault();
    };
    const onContext = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea") || window.getSelection()?.toString()) return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("contextmenu", onContext);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("contextmenu", onContext);
    };
  }, []);
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const hideChrome = useApp((s) => (s.focusMode || s.presentation) && s.activeId !== null);
  const settings = useApp((s) => s.settings);
  const { hasWallpaper, wallpaperUrl } = useAppearance();
  useGlobalShortcuts();

  // Startup: platform → settings → canvases → previous session → library → files passed by Windows.
  useEffect(() => {
    let live = true;
    (async () => {
      const platform = await backend.platform().catch(() => "windows");
      useApp.setState({ platform });
      await loadSettings();
      void initMusic();
      await refreshCanvases();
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

  // Files and veyra:// links opened from Explorer or other apps while VEYRA is running.
  useEffect(() => {
    const un = listen<string[]>("open-files", (e) => openPaths(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Native drag and drop: onto a canvas it adds cards, elsewhere it opens documents.
  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent((event) => {
      const p = event.payload;
      if (p.type === "enter" || p.type === "over") {
        const ratio = window.devicePixelRatio || 1;
        const el = document.elementFromPoint(p.position.x / ratio, p.position.y / ratio);
        useApp.setState({ dropActive: !el?.closest("[data-canvas-drop]") });
      } else if (p.type === "leave") useApp.setState({ dropActive: false });
      else if (p.type === "drop") {
        useApp.setState({ dropActive: false });
        const ratio = window.devicePixelRatio || 1;
        const x = p.position.x / ratio;
        const y = p.position.y / ratio;
        const canvas = document.elementFromPoint(x, y)?.closest("[data-canvas-drop]");
        if (canvas) canvas.dispatchEvent(new CustomEvent("veyra:canvas-drop", { detail: { paths: p.paths, x, y } }));
        else openDropped(p.paths);
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Window title follows the focused document.
  useEffect(() => {
    const title = tabs.find((t) => t.id === activeId)?.title;
    const text = title ? `${title} — VEYRA` : "VEYRA";
    document.title = text;
    getCurrentWindow().setTitle(text).catch(() => undefined);
  }, [tabs, activeId]);

  // Save pending work before the window closes, and ask about unsaved documents.
  useEffect(() => {
    let closing = false;
    const win = getCurrentWindow();
    const un = win.onCloseRequested(async (event) => {
      if (closing) return;
      event.preventDefault();
      flushMusicSession();
      const timeout = new Promise((r) => setTimeout(r, 2000));
      await Promise.race([flushAllAnnotations(), timeout]);
      const dirty = useApp.getState().dirty;
      if (dirty.length) {
        const choice = await choiceDialog({
          title: dirty.length === 1 ? "Save changes before closing?" : `Save changes to ${dirty.length} documents?`,
          message: "Page and form changes that have not been saved will be lost. Annotations are always kept.",
          confirmLabel: "Save all",
          alternateLabel: "Don't save",
        });
        if (choice === "cancel") return;
        if (choice === "confirm") {
          for (const path of dirty) {
            const tab = useApp.getState().tabs.find((t) => t.path === path);
            const reader = tab ? readerRegistry.get(tab.id) : undefined;
            if (reader && !(await reader.save())) return;
          }
        }
      }
      closing = true;
      await win.destroy();
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  const preset = settings.wallpaper.startsWith("preset:") ? WALLPAPER_PRESETS[settings.wallpaper] : null;

  if (!ready) return <div className="h-full bg-bg" />;

  return (
    <>
      {hasWallpaper && (
        <div className="veyra-wallpaper" aria-hidden>
          <div
            className="veyra-wallpaper-image"
            style={preset ? { backgroundImage: preset.css } : wallpaperUrl ? { backgroundImage: `url("${wallpaperUrl}")` } : undefined}
          />
          <div className="veyra-wallpaper-dim" />
        </div>
      )}
      <div className="relative flex h-full flex-col">
        {!hideChrome && <TitleBar />}
        <Workspace />
        <MusicPanel />
        <CommandPalette />
        <SettingsDialog />
        <GlobalToolDialogs />
        <DialogHost />
        <DropOverlay />
        <Toasts />
      </div>
    </>
  );
}
