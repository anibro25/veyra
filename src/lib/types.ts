export type ThemeChoice = "system" | "dark" | "light";
export type Density = "compact" | "comfortable" | "spacious";
export type LayoutMode = "continuous" | "single" | "spread" | "cover" | "horizontal";
export type PageTone = "original" | "night" | "sepia";
export type SectionId = "thumbnails" | "outline" | "bookmarks" | "annotations" | "info";

export interface ToolStyle {
  color: string;
  width: number;
  opacity: number;
}

export interface Profile {
  fullName: string;
  email: string;
  phone: string;
  company: string;
  address: string;
  city: string;
  postalCode: string;
  country: string;
}

export interface PanelLayout {
  left: SectionId[];
  right: SectionId[];
  collapsed: SectionId[];
}

export interface Settings {
  theme: ThemeChoice;
  accent: string;
  density: Density;
  highContrast: boolean;
  uiScale: number;
  reduceMotion: boolean;
  wallpaper: string;
  wallpaperBlur: number;
  wallpaperDim: number;
  glass: number;
  wallpaperBehindPages: boolean;
  defaultZoom: string;
  defaultLayout: LayoutMode;
  showSidebar: boolean;
  sidebarWidth: number;
  rightWidth: number;
  panels: PanelLayout;
  pageTone: PageTone;
  restorePosition: boolean;
  restoreSession: boolean;
  recentLimit: number;
  thumbnails: boolean;
  confirmExternalLinks: boolean;
  homeView: "grid" | "list";
  homeHidden: string[];
  syncScroll: boolean;
  keymap: Record<string, string[]>;
  penOnly: boolean;
  pressure: boolean;
  smoothing: number;
  penColors: string[];
  highlightColors: string[];
  toolStyles: Record<string, ToolStyle>;
  returnToSelect: boolean;
  highlightFields: boolean;
  backupOnSave: boolean;
  profile: Profile;
  linkFormat: "markdown" | "url";
  drawerHeight: number;
  defaultCanvasId: string;
  /** Online music (YouTube, Spotify links, Audius, radio, lyrics); local files work without it. */
  musicOnline: boolean;
  musicSource: "youtube" | "audius";
  musicShowLyrics: boolean;
  musicShowVideo: boolean;
  musicResume: boolean;
  musicVolume: number;
  musicFolders: string[];
  musicLyricsSize: number;
}

export const DEFAULT_PEN_COLORS = ["#1f2430", "#2f6fed", "#e5484d", "#30a46c", "#f5a524", "#8e4ec6", "#ffffff"];
export const DEFAULT_HIGHLIGHT_COLORS = ["#ffe066", "#8ce99a", "#74c0fc", "#faa2c1", "#ffc078", "#d0bfff"];

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  accent: "#5b8cff",
  density: "comfortable",
  highContrast: false,
  uiScale: 1,
  reduceMotion: false,
  wallpaper: "",
  wallpaperBlur: 0,
  wallpaperDim: 0.25,
  glass: 0.65,
  wallpaperBehindPages: true,
  defaultZoom: "auto",
  defaultLayout: "continuous",
  showSidebar: true,
  sidebarWidth: 248,
  rightWidth: 300,
  panels: { left: ["thumbnails", "bookmarks", "outline", "annotations"], right: ["info"], collapsed: ["outline"] },
  pageTone: "original",
  restorePosition: true,
  restoreSession: true,
  recentLimit: 60,
  thumbnails: true,
  confirmExternalLinks: true,
  homeView: "grid",
  homeHidden: [],
  syncScroll: true,
  keymap: {},
  penOnly: false,
  pressure: true,
  smoothing: 0.5,
  penColors: DEFAULT_PEN_COLORS,
  highlightColors: DEFAULT_HIGHLIGHT_COLORS,
  toolStyles: {},
  returnToSelect: true,
  highlightFields: true,
  backupOnSave: true,
  profile: { fullName: "", email: "", phone: "", company: "", address: "", city: "", postalCode: "", country: "" },
  linkFormat: "markdown",
  drawerHeight: 280,
  defaultCanvasId: "",
  musicOnline: false,
  musicSource: "youtube",
  musicShowLyrics: true,
  musicShowVideo: false,
  musicResume: true,
  musicVolume: 70,
  musicFolders: [],
  musicLyricsSize: 15,
};

export interface DocumentRow {
  id: number;
  path: string;
  name: string;
  kind: string;
  title: string | null;
  size: number;
  modified: number | null;
  pageCount: number | null;
  lastOpened: number;
  openCount: number;
  viewState: string | null;
  progress: number | null;
  pinned: boolean;
  favourite: boolean;
  thumbnail: string | null;
  exists: boolean;
}

export interface BookmarkRow {
  id: number;
  page: number;
  label: string;
  created: number;
}

/** Saved reading position for a document. */
export interface ViewState {
  page: number;
  scale: string;
  top: number | null;
  left: number | null;
  rotation: number;
  layout: LayoutMode;
}

export interface Tab {
  id: string;
  kind: "pdf" | "canvas";
  /** File path for PDFs; empty for canvases. */
  path: string;
  canvasId?: string;
  title: string;
  pinned: boolean;
  groupId: string | null;
  /** In-memory view state, kept when the reader is unmounted to save memory. */
  view?: ViewState;
}

export interface TabGroup {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
}

export interface SplitState {
  orientation: "row" | "column";
  secondaryId: string;
  ratio: number;
}

export interface CanvasMeta {
  id: string;
  name: string;
  created: number;
  updated: number;
}

export interface SignatureRow {
  id: string;
  name: string;
  data: string;
  created: number;
}

export interface Backlink {
  source: "document" | "canvas";
  sourceId: string;
  title: string;
  page: number | null;
  data: string;
}

export const GROUP_COLORS = ["#5b8cff", "#3fb6c9", "#45b97c", "#e3a33b", "#e36d6d", "#a57cf2", "#8a94a8"];

export function uid(prefix = ""): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}${Date.now().toString(36)}${rand}`;
}
