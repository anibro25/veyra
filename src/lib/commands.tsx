// Every action that can be run from the keyboard or the command palette.
// Shortcuts are customisable: settings.keymap overrides the defaults per command id.
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  Columns2,
  Contrast,
  Copy,
  Crop,
  DatabaseBackup,
  Eraser,
  Expand,
  FileImage,
  FilePlus2,
  FileStack,
  FileText,
  Focus,
  FolderOpen,
  Headphones,
  MicVocal,
  Pause,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Hand,
  Highlighter,
  House,
  Info,
  Lasso,
  LayoutGrid,
  Link2,
  ListTree,
  Monitor,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenLine,
  PenTool,
  Presentation,
  Redo2,
  RotateCcw,
  RotateCw,
  Rows2,
  Save,
  Search,
  Settings as SettingsIcon,
  Shapes,
  ShieldCheck,
  Square,
  StickyNote,
  Sun,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  closeSplit,
  closeTab,
  createGroup,
  cycleTab,
  focusedTabId,
  goHome,
  reopenClosedTab,
  setTool,
  splitWith,
  swapPanes,
  toggleDrawer,
  updateSetting,
  useApp,
} from "../store/app";
import { readerRegistry, type CanvasApi, type ReaderApi } from "./readers";
import { backupLibrary, openDocumentsDialog, toggleFullscreen } from "./actions";
import type { ToolId } from "./annotations/model";
import { TOOL_LABELS } from "./annotations/tools";
import { cycleRepeat, next as nextSong, openMusic, previous as previousSong, setShuffle, toggleMusicPanel, togglePlay, useMusic } from "./music/player";

export interface CommandContext {
  reader?: ReaderApi;
  canvas?: CanvasApi;
  tabId: string | null;
}

export interface Command {
  id: string;
  label: string;
  group: string;
  keys?: string[];
  icon?: ReactNode;
  keywords?: string;
  /** Runs even while typing in a text field. */
  global?: boolean;
  when?: (c: CommandContext) => boolean;
  run: (c: CommandContext) => void;
}

const hasReader = (c: CommandContext) => !!c.reader;
const hasView = (c: CommandContext) => !!c.reader || !!c.canvas;
const s = (size = 15) => size;

const tool = (id: ToolId, keys: string[], icon: ReactNode): Command => ({
  id: `tool.${id}`,
  label: `Tool: ${TOOL_LABELS[id]}`,
  group: "Tools",
  keys,
  icon,
  keywords: "annotate draw pen",
  when: hasReader,
  run: (c) => {
    c.reader?.setMode("annotate");
    setTool(id);
  },
});

export const COMMANDS: Command[] = [
  // General
  { id: "app.palette", label: "Command palette", group: "General", keys: ["Ctrl+K", "Ctrl+P"], global: true, run: () => useApp.setState((st) => ({ paletteOpen: !st.paletteOpen })) },
  { id: "app.open", label: "Open document…", group: "General", keys: ["Ctrl+O"], global: true, icon: <FolderOpen size={s()} />, run: openDocumentsDialog },
  { id: "app.home", label: "Go to library", group: "General", keys: ["Alt+Home"], global: true, icon: <House size={s()} />, keywords: "home recent", run: goHome },
  { id: "app.settings", label: "Settings", group: "General", keys: ["Ctrl+,"], global: true, icon: <SettingsIcon size={s()} />, keywords: "preferences options", run: () => useApp.setState({ settingsOpen: true }) },
  { id: "app.shortcuts", label: "Keyboard shortcuts", group: "General", icon: <SettingsIcon size={s()} />, keywords: "hotkeys keymap", run: () => useApp.setState({ settingsOpen: true, settingsSection: "keyboard" }) },
  { id: "app.fullscreen", label: "Toggle full screen", group: "General", keys: ["F11"], global: true, icon: <Expand size={s()} />, run: toggleFullscreen },
  { id: "app.drawer", label: "Toggle canvas drawer", group: "General", keys: ["Alt+C"], icon: <Shapes size={s()} />, keywords: "infinite canvas whiteboard", run: () => toggleDrawer() },
  { id: "app.merge", label: "Merge PDFs…", group: "General", icon: <FileStack size={s()} />, keywords: "combine join", run: () => useApp.setState({ toolDialog: "merge" }) },
  { id: "app.images", label: "Images to PDF…", group: "General", icon: <FileImage size={s()} />, keywords: "convert jpg png scan", run: () => useApp.setState({ toolDialog: "images" }) },
  { id: "app.backup", label: "Back up library…", group: "General", icon: <DatabaseBackup size={s()} />, keywords: "export bookmarks annotations", run: backupLibrary },

  // Music
  { id: "music.panel", label: "Music player", group: "Music", keys: ["Ctrl+Alt+M"], global: true, icon: <Headphones size={s()} />, keywords: "song spotify youtube radio lyrics", run: toggleMusicPanel },
  { id: "music.toggle", label: "Music: Play / pause", group: "Music", keys: ["Ctrl+Alt+Space"], global: true, icon: <Pause size={s()} />, run: togglePlay },
  { id: "music.next", label: "Music: Next song", group: "Music", keys: ["Ctrl+Alt+ArrowRight"], global: true, icon: <SkipForward size={s()} />, run: () => nextSong() },
  { id: "music.previous", label: "Music: Previous song", group: "Music", keys: ["Ctrl+Alt+ArrowLeft"], global: true, icon: <SkipBack size={s()} />, run: previousSong },
  { id: "music.search", label: "Music: Search songs…", group: "Music", icon: <Headphones size={s()} />, keywords: "spotify youtube playlist", run: () => openMusic("search") },
  { id: "music.lyrics", label: "Music: Show lyrics", group: "Music", icon: <MicVocal size={s()} />, run: () => { useMusic.setState({ view: "lyrics" }); openMusic("now"); } },
  { id: "music.shuffle", label: "Music: Toggle shuffle", group: "Music", icon: <Shuffle size={s()} />, run: () => setShuffle(!useMusic.getState().shuffle) },
  { id: "music.repeat", label: "Music: Change repeat", group: "Music", icon: <Repeat size={s()} />, run: cycleRepeat },

  // Tabs & layout
  { id: "tab.close", label: "Close tab", group: "Tabs", keys: ["Ctrl+W"], global: true, icon: <X size={s()} />, when: (c) => !!c.tabId, run: (c) => c.tabId && closeTab(c.tabId) },
  { id: "tab.reopen", label: "Reopen closed tab", group: "Tabs", keys: ["Ctrl+Shift+T"], global: true, run: reopenClosedTab },
  { id: "tab.next", label: "Next tab", group: "Tabs", keys: ["Ctrl+Tab", "Ctrl+PageDown"], global: true, run: () => cycleTab(1) },
  { id: "tab.prev", label: "Previous tab", group: "Tabs", keys: ["Ctrl+Shift+Tab", "Ctrl+PageUp"], global: true, run: () => cycleTab(-1) },
  { id: "tab.group", label: "Group selected tabs", group: "Tabs", keys: ["Ctrl+Shift+G"], keywords: "stack", run: () => {
      const { selectedTabs, activeId } = useApp.getState();
      createGroup(selectedTabs.length ? selectedTabs : activeId ? [activeId] : []);
    } },
  { id: "view.splitRight", label: "Split view side by side", group: "Layout", keys: ["Ctrl+\\"], icon: <Columns2 size={s()} />, keywords: "compare dual pane", when: (c) => !!c.tabId, run: (c) => splitWith(c.tabId === useApp.getState().activeId ? null : c.tabId, "row") },
  { id: "view.splitDown", label: "Split view top and bottom", group: "Layout", icon: <Rows2 size={s()} />, keywords: "compare dual pane", when: (c) => !!c.tabId, run: () => splitWith(null, "column") },
  { id: "view.closeSplit", label: "Close split view", group: "Layout", when: () => !!useApp.getState().split, run: closeSplit },
  { id: "view.swap", label: "Swap panes", group: "Layout", when: () => !!useApp.getState().split, run: swapPanes },
  { id: "view.sync", label: "Toggle synchronized scrolling", group: "Layout", keywords: "lock scroll", run: () => updateSetting("syncScroll", !useApp.getState().settings.syncScroll) },

  // Document
  { id: "doc.save", label: "Save", group: "Document", keys: ["Ctrl+S"], global: true, icon: <Save size={s()} />, when: hasReader, run: (c) => void c.reader?.save() },
  { id: "doc.saveAs", label: "Save as…", group: "Document", keys: ["Ctrl+Shift+S"], global: true, icon: <Save size={s()} />, when: hasReader, run: (c) => void c.reader?.saveAs() },
  { id: "doc.find", label: "Find in document", group: "Document", keys: ["Ctrl+F"], global: true, icon: <Search size={s()} />, when: hasReader, run: (c) => c.reader?.openFind() },
  { id: "doc.findNext", label: "Find next", group: "Document", keys: ["F3"], global: true, when: hasReader, run: (c) => c.reader?.findAgain(false) },
  { id: "doc.findPrev", label: "Find previous", group: "Document", keys: ["Shift+F3"], global: true, when: hasReader, run: (c) => c.reader?.findAgain(true) },
  { id: "doc.goto", label: "Go to page…", group: "Document", keys: ["Ctrl+G"], icon: <FileText size={s()} />, when: hasReader, run: (c) => c.reader?.focusPageInput() },
  { id: "doc.first", label: "First page", group: "Document", keys: ["Home"], when: hasReader, run: (c) => c.reader?.goToPage(1) },
  { id: "doc.last", label: "Last page", group: "Document", keys: ["End"], when: hasReader, run: (c) => c.reader && c.reader.goToPage(c.reader.pagesCount()) },
  { id: "doc.back", label: "Back", group: "Document", keys: ["Alt+ArrowLeft"], icon: <ArrowLeft size={s()} />, when: hasReader, run: (c) => c.reader?.back() },
  { id: "doc.forward", label: "Forward", group: "Document", keys: ["Alt+ArrowRight"], icon: <ArrowRight size={s()} />, when: hasReader, run: (c) => c.reader?.forward() },
  { id: "doc.bookmark", label: "Bookmark this page", group: "Document", keys: ["Ctrl+B"], icon: <BookmarkPlus size={s()} />, when: hasReader, run: (c) => c.reader?.addBookmark() },
  { id: "doc.bookmarks", label: "Show bookmarks", group: "Document", icon: <Bookmark size={s()} />, when: hasReader, run: (c) => c.reader?.toggleSidebar("bookmarks") },
  { id: "doc.outline", label: "Show outline", group: "Document", icon: <ListTree size={s()} />, keywords: "contents toc chapters", when: hasReader, run: (c) => c.reader?.toggleSidebar("outline") },
  { id: "doc.annotations", label: "Show annotations list", group: "Document", icon: <PenTool size={s()} />, when: hasReader, run: (c) => c.reader?.toggleSidebar("annotations") },
  { id: "doc.sidebar", label: "Toggle sidebar", group: "Document", keys: ["F4"], global: true, icon: <PanelLeft size={s()} />, when: hasReader, run: (c) => c.reader?.toggleSidebar() },
  { id: "doc.details", label: "Toggle details panel", group: "Document", keys: ["Ctrl+I"], icon: <PanelRight size={s()} />, keywords: "info properties metadata", when: hasReader, run: (c) => c.reader?.toggleRightPanel() },
  { id: "doc.info", label: "Document information", group: "Document", icon: <Info size={s()} />, keywords: "properties metadata", when: hasReader, run: (c) => c.reader?.toggleSidebar("info") },
  { id: "doc.link", label: "Copy link to this page", group: "Document", keys: ["Ctrl+Shift+L"], icon: <Link2 size={s()} />, keywords: "deep link obsidian", when: hasReader, run: (c) => c.reader?.copyPageLink() },
  { id: "doc.rotateCw", label: "Rotate view clockwise", group: "Document", keys: ["Ctrl+R"], icon: <RotateCw size={s()} />, when: hasReader, run: (c) => c.reader?.rotate(90) },
  { id: "doc.rotateCcw", label: "Rotate view counter-clockwise", group: "Document", keys: ["Ctrl+Shift+R"], icon: <RotateCcw size={s()} />, when: hasReader, run: (c) => c.reader?.rotate(-90) },
  { id: "doc.present", label: "Presentation", group: "Reading modes", keys: ["F5"], global: true, icon: <Presentation size={s()} />, keywords: "slideshow", when: hasReader, run: (c) => c.reader?.startPresentation() },
  { id: "doc.focus", label: "Focus mode", group: "Reading modes", keys: ["Ctrl+Shift+F"], global: true, icon: <Focus size={s()} />, keywords: "distraction free", when: hasReader, run: () => useApp.setState((st) => ({ focusMode: !st.focusMode })) },
  { id: "tone.original", label: "Page colours: Original", group: "Reading modes", when: hasReader, run: (c) => c.reader?.setPageTone("original") },
  { id: "tone.night", label: "Page colours: Night", group: "Reading modes", keywords: "dark invert", when: hasReader, run: (c) => c.reader?.setPageTone("night") },
  { id: "tone.sepia", label: "Page colours: Sepia", group: "Reading modes", keywords: "warm", when: hasReader, run: (c) => c.reader?.setPageTone("sepia") },

  // Modes
  { id: "mode.annotate", label: "Annotate mode", group: "Modes", keys: ["Ctrl+E"], icon: <PenTool size={s()} />, when: hasReader, run: (c) => c.reader?.setMode("annotate") },
  { id: "mode.fill", label: "Fill & Sign mode", group: "Modes", icon: <PenLine size={s()} />, keywords: "form signature", when: hasReader, run: (c) => c.reader?.setMode("fill") },
  { id: "mode.organize", label: "Organize pages", group: "Modes", keys: ["Ctrl+Shift+O"], icon: <LayoutGrid size={s()} />, keywords: "reorder delete rotate insert", when: hasReader, run: (c) => c.reader?.setMode("organize") },
  { id: "mode.protect", label: "Protect & redact", group: "Modes", icon: <ShieldCheck size={s()} />, keywords: "redaction metadata", when: hasReader, run: (c) => c.reader?.setMode("protect") },
  { id: "mode.convert", label: "Convert & export", group: "Modes", icon: <FilePlus2 size={s()} />, keywords: "images text export", when: hasReader, run: (c) => c.reader?.setMode("convert") },

  // Zoom
  { id: "zoom.in", label: "Zoom in", group: "Zoom", keys: ["Ctrl+=", "Ctrl++", "Ctrl+Shift+=", "Ctrl+Shift++"], global: true, icon: <ZoomIn size={s()} />, when: hasView, run: (c) => (c.reader ?? c.canvas)?.zoomIn() },
  { id: "zoom.out", label: "Zoom out", group: "Zoom", keys: ["Ctrl+-", "Ctrl+Shift+-"], global: true, icon: <ZoomOut size={s()} />, when: hasView, run: (c) => (c.reader ?? c.canvas)?.zoomOut() },
  { id: "zoom.fitPage", label: "Fit page", group: "Zoom", keys: ["Ctrl+0"], when: hasView, run: (c) => (c.reader ? c.reader.setZoom("page-fit") : c.canvas?.fitAll()) },
  { id: "zoom.actual", label: "Actual size", group: "Zoom", keys: ["Ctrl+1"], when: hasReader, run: (c) => c.reader?.setZoom("page-actual") },
  { id: "zoom.fitWidth", label: "Fit width", group: "Zoom", keys: ["Ctrl+2"], when: hasReader, run: (c) => c.reader?.setZoom("page-width") },
  { id: "layout.continuous", label: "Layout: Continuous scrolling", group: "Layout", when: hasReader, run: (c) => c.reader?.setLayout("continuous") },
  { id: "layout.single", label: "Layout: Single page", group: "Layout", when: hasReader, run: (c) => c.reader?.setLayout("single") },
  { id: "layout.spread", label: "Layout: Two pages", group: "Layout", icon: <Columns2 size={s()} />, keywords: "book spread", when: hasReader, run: (c) => c.reader?.setLayout("spread") },
  { id: "layout.cover", label: "Layout: Two pages with cover", group: "Layout", keywords: "book spread", when: hasReader, run: (c) => c.reader?.setLayout("cover") },
  { id: "layout.horizontal", label: "Layout: Horizontal scrolling", group: "Layout", when: hasReader, run: (c) => c.reader?.setLayout("horizontal") },

  // Editing
  { id: "edit.undo", label: "Undo", group: "Edit", keys: ["Ctrl+Z"], icon: <Undo2 size={s()} />, when: hasView, run: (c) => (c.reader ?? c.canvas)?.undo() },
  { id: "edit.redo", label: "Redo", group: "Edit", keys: ["Ctrl+Y", "Ctrl+Shift+Z"], icon: <Redo2 size={s()} />, when: hasView, run: (c) => (c.reader ?? c.canvas)?.redo() },
  { id: "edit.duplicate", label: "Duplicate selection", group: "Edit", keys: ["Ctrl+D"], icon: <Copy size={s()} />, when: (c) => !!(c.reader?.hasSelection() || c.canvas?.hasSelection()), run: (c) => (c.reader ?? c.canvas)?.duplicateSelection() },
  { id: "edit.selectPage", label: "Select all annotations on this page", group: "Edit", keys: ["Ctrl+Shift+A"], when: hasReader, run: (c) => c.reader?.selectAllOnPage() },

  // Tools
  tool("select", ["V"], <MousePointer2 size={s()} />),
  tool("hand", ["H"], <Hand size={s()} />),
  tool("highlight", ["I"], <Highlighter size={s()} />),
  tool("pen", ["P"], <PenLine size={s()} />),
  tool("highlighter", ["M"], <Highlighter size={s()} />),
  tool("eraser", ["E"], <Eraser size={s()} />),
  tool("lasso", ["L"], <Lasso size={s()} />),
  tool("rect", ["R"], <Square size={s()} />),
  tool("text", ["T"], <Type size={s()} />),
  tool("note", ["N"], <StickyNote size={s()} />),
  tool("snip", ["C"], <Crop size={s()} />),

  // Appearance
  { id: "theme.dark", label: "Theme: Dark", group: "Appearance", icon: <Moon size={s()} />, run: () => updateSetting("theme", "dark") },
  { id: "theme.light", label: "Theme: Light", group: "Appearance", icon: <Sun size={s()} />, run: () => updateSetting("theme", "light") },
  { id: "theme.system", label: "Theme: Match Windows", group: "Appearance", icon: <Monitor size={s()} />, keywords: "system", run: () => updateSetting("theme", "system") },
  { id: "theme.contrast", label: "Toggle high contrast", group: "Appearance", icon: <Contrast size={s()} />, keywords: "accessibility", run: () => updateSetting("highContrast", !useApp.getState().settings.highContrast) },
  { id: "ui.penOnly", label: "Toggle: draw with pen only (touch scrolls)", group: "Appearance", keywords: "stylus palm rejection", run: () => updateSetting("penOnly", !useApp.getState().settings.penOnly) },
];

export function commandContext(): CommandContext {
  const tabId = focusedTabId();
  return { tabId, reader: readerRegistry.get(tabId), canvas: readerRegistry.canvas(tabId) };
}

export function bindingsFor(cmd: Command): string[] {
  return useApp.getState().settings.keymap[cmd.id] ?? cmd.keys ?? [];
}

let index: Map<string, Command[]> | null = null;
let indexedFrom: Record<string, string[]> | null = null;

/** Commands bound to a key string, honouring custom bindings. */
export function commandsForKey(key: string): Command[] {
  const keymap = useApp.getState().settings.keymap;
  if (!index || indexedFrom !== keymap) {
    index = new Map();
    indexedFrom = keymap;
    for (const cmd of COMMANDS) {
      for (const k of keymap[cmd.id] ?? cmd.keys ?? []) {
        const list = index.get(k) ?? [];
        list.push(cmd);
        index.set(k, list);
      }
    }
  }
  return index.get(key) ?? [];
}
