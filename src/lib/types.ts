export type ThemeChoice = "system" | "dark" | "light";
export type Density = "compact" | "comfortable" | "spacious";
export type LayoutMode = "continuous" | "single" | "spread" | "cover" | "horizontal";
export type PageTone = "original" | "night" | "sepia";

export interface Settings {
  theme: ThemeChoice;
  accent: string;
  density: Density;
  highContrast: boolean;
  uiScale: number;
  reduceMotion: boolean;
  defaultZoom: string;
  defaultLayout: LayoutMode;
  showSidebar: boolean;
  pageTone: PageTone;
  restorePosition: boolean;
  restoreSession: boolean;
  recentLimit: number;
  thumbnails: boolean;
  confirmExternalLinks: boolean;
  homeView: "grid" | "list";
  homeHidden: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  accent: "#5b8cff",
  density: "comfortable",
  highContrast: false,
  uiScale: 1,
  reduceMotion: false,
  defaultZoom: "auto",
  defaultLayout: "continuous",
  showSidebar: true,
  pageTone: "original",
  restorePosition: true,
  restoreSession: true,
  recentLimit: 60,
  thumbnails: true,
  confirmExternalLinks: true,
  homeView: "grid",
  homeHidden: [],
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

export interface DocTab {
  id: string;
  path: string;
  title: string;
  pinned: boolean;
  /** In-memory view state, kept when the reader is unmounted to save memory. */
  view?: ViewState;
}
