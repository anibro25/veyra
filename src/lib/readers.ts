// Each open document reader registers an API here so app-level features
// (command palette, global shortcuts) can drive the active document.
import type { LayoutMode, PageTone } from "./types";

export interface ReaderApi {
  pagesCount: () => number;
  currentPage: () => number;
  goToPage: (page: number) => void;
  nextPage: () => void;
  previousPage: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoom: (value: string) => void;
  setLayout: (layout: LayoutMode) => void;
  rotate: (delta: 90 | -90) => void;
  openFind: () => void;
  toggleSidebar: (panel?: "thumbnails" | "outline" | "bookmarks") => void;
  toggleInfo: () => void;
  addBookmark: () => void;
  back: () => void;
  forward: () => void;
  startPresentation: () => void;
  setPageTone: (tone: PageTone) => void;
  focusPageInput: () => void;
}

const readers = new Map<string, ReaderApi>();

export const readerRegistry = {
  register(tabId: string, api: ReaderApi) {
    readers.set(tabId, api);
    return () => {
      if (readers.get(tabId) === api) readers.delete(tabId);
    };
  },
  get(tabId: string | null): ReaderApi | undefined {
    return tabId ? readers.get(tabId) : undefined;
  },
};
