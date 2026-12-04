// Each open document reader or canvas registers an API here so app-level features
// (command palette, shortcuts, split view, links) can drive it.
import type { LayoutMode, PageTone, SectionId } from "./types";
import type { LinkTarget } from "./links";

export type ReaderMode = "read" | "annotate" | "fill" | "organize" | "protect" | "convert";

export interface ReaderApi {
  kind: "pdf";
  path: () => string;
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
  findAgain: (previous: boolean) => void;
  toggleSidebar: (section?: SectionId) => void;
  toggleRightPanel: () => void;
  addBookmark: () => void;
  back: () => void;
  forward: () => void;
  startPresentation: () => void;
  setPageTone: (tone: PageTone) => void;
  focusPageInput: () => void;
  setMode: (mode: ReaderMode) => void;
  undo: () => void;
  redo: () => void;
  hasSelection: () => boolean;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  selectAllOnPage: () => void;
  save: () => Promise<boolean>;
  saveAs: () => Promise<boolean>;
  reveal: (target: LinkTarget) => void;
  copyPageLink: () => void;
  scrollElement: () => HTMLElement | null;
}

export interface CanvasApi {
  kind: "canvas";
  zoomIn: () => void;
  zoomOut: () => void;
  fitAll: () => void;
  undo: () => void;
  redo: () => void;
  hasSelection: () => boolean;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  selectAll: () => void;
}

export type ViewApi = ReaderApi | CanvasApi;

const views = new Map<string, ViewApi>();

export const readerRegistry = {
  register(tabId: string, api: ViewApi) {
    views.set(tabId, api);
    return () => {
      if (views.get(tabId) === api) views.delete(tabId);
    };
  },
  get(tabId: string | null | undefined): ReaderApi | undefined {
    const v = tabId ? views.get(tabId) : undefined;
    return v?.kind === "pdf" ? v : undefined;
  },
  canvas(tabId: string | null | undefined): CanvasApi | undefined {
    const v = tabId ? views.get(tabId) : undefined;
    return v?.kind === "canvas" ? v : undefined;
  },
};
