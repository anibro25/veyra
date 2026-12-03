import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EventBus,
  FindState,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
  ScrollMode,
  SpreadMode,
} from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Ellipsis,
  Expand,
  FileWarning,
  Focus,
  FolderSearch,
  Info,
  ListTree,
  LayoutPanelLeft,
  Minus,
  PanelLeft,
  Plus,
  Presentation,
  RotateCcw,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import { backend, errorMessage, type FileInfo } from "../../lib/backend";
import { loadPdf, PasswordRequired, pdfjs, readDocInfo, renderCoverDataUrl, type DocInfo, type PDFDocumentProxy } from "../../lib/pdf";
import { readerRegistry, type ReaderApi } from "../../lib/readers";
import { openExternalLink, revealInExplorer, setFullscreen, toggleFullscreen } from "../../lib/actions";
import type { BookmarkRow, DocTab, LayoutMode, PageTone, ViewState } from "../../lib/types";
import {
  closeTab,
  confirmDialog,
  promptDialog,
  refreshRecents,
  setTabTitle,
  setTabView,
  toast,
  updateSetting,
  useApp,
} from "../../store/app";
import { Divider, IconButton, Menu, cx, type MenuEntry } from "../ui/controls";
import { Thumbnails } from "./Thumbnails";
import { Outline } from "./Outline";
import { Bookmarks } from "./Bookmarks";
import { FindBar, type FindOptions, type FindStatus } from "./FindBar";
import { InfoPanel } from "./InfoPanel";

type SidePanel = "thumbnails" | "outline" | "bookmarks";

interface Location {
  pageNumber: number;
  scale: number | string;
  top: number;
  left: number;
  rotation: number;
}

const LAYOUTS: Array<{ id: LayoutMode; label: string }> = [
  { id: "continuous", label: "Continuous scrolling" },
  { id: "single", label: "Single page" },
  { id: "spread", label: "Two pages" },
  { id: "cover", label: "Two pages with cover" },
  { id: "horizontal", label: "Horizontal scrolling" },
];

const ZOOM_PRESETS: Array<{ value: string; label: string }> = [
  { value: "auto", label: "Automatic" },
  { value: "page-width", label: "Fit width" },
  { value: "page-fit", label: "Fit page" },
  { value: "page-actual", label: "Actual size" },
];
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

function applyLayout(viewer: PDFViewer, layout: LayoutMode) {
  const modes: Record<LayoutMode, [number, number]> = {
    continuous: [ScrollMode.VERTICAL, SpreadMode.NONE],
    single: [ScrollMode.PAGE, SpreadMode.NONE],
    spread: [ScrollMode.VERTICAL, SpreadMode.ODD],
    cover: [ScrollMode.VERTICAL, SpreadMode.EVEN],
    horizontal: [ScrollMode.HORIZONTAL, SpreadMode.NONE],
  };
  const [scroll, spread] = modes[layout];
  viewer.spreadMode = SpreadMode.NONE; // horizontal scrolling cannot be combined with spreads
  viewer.scrollMode = scroll;
  viewer.spreadMode = spread;
}

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

export function PdfReader({ tab, active }: { tab: DocTab; active: boolean }) {
  const settings = useApp((s) => s.settings);
  const presentation = useApp((s) => s.presentation && active);
  const focusMode = useApp((s) => s.focusMode && active);
  const modalOpen = useApp((s) => s.paletteOpen || s.settingsOpen || s.dialog !== null);

  const [status, setStatus] = useState<{ kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string }>({
    kind: "loading",
  });
  const [reloadKey, setReloadKey] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [docInfo, setDocInfo] = useState<DocInfo | null>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [page, setPage] = useState(1);
  const [pagesCount, setPagesCount] = useState(0);
  const [scale, setScale] = useState(1);
  const [preset, setPreset] = useState<string | null>(null);
  const [layout, setLayoutState] = useState<LayoutMode>(settings.defaultLayout);
  const [rotation, setRotation] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(settings.showSidebar);
  const [panel, setPanel] = useState<SidePanel>("thumbnails");
  const [infoOpen, setInfoOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkRow[]>([]);
  const [findOpen, setFindOpen] = useState(false);
  const [findFocus, setFindFocus] = useState(0);
  const [findOptions, setFindOptions] = useState<FindOptions>({
    query: "",
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
  });
  const [findStatus, setFindStatus] = useState<FindStatus>({ current: 0, total: 0, pending: false, notFound: false, wrapped: null });
  const [historyDepth, setHistoryDepth] = useState({ back: 0, forward: 0 });
  const [pageInput, setPageInput] = useState("1");

  const containerRef = useRef<HTMLDivElement>(null);
  const viewerElRef = useRef<HTMLDivElement>(null);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const linkRef = useRef<PDFLinkService | null>(null);
  const busRef = useRef<EventBus | null>(null);
  const initialView = useRef<ViewState | null>(tab.view ?? null);
  const locationRef = useRef<Location | null>(null);
  const layoutRef = useRef(layout);
  const pageRef = useRef(page);
  const viewStateRef = useRef<ViewState | null>(tab.view ?? null);
  const saveTimer = useRef<number | undefined>(undefined);
  const history = useRef<{ back: string[]; forward: string[] }>({ back: [], forward: [] });
  const beforePresentation = useRef<{ layout: LayoutMode; scale: string } | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  layoutRef.current = layout;
  pageRef.current = page;

  const path = tab.path;

  // ------------------------------------------------------------ load document
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    setStatus({ kind: "loading" });
    setDoc(null);

    (async () => {
      let password: string | undefined;
      for (;;) {
        try {
          loaded = await loadPdf(path, password);
          break;
        } catch (e) {
          if (cancelled) return;
          if (e instanceof PasswordRequired) {
            const entered = await promptDialog({
              title: e.incorrect ? "Incorrect password" : "Password required",
              message: e.incorrect
                ? "That password did not work. Try again."
                : `“${tab.title}” is protected. Enter its password to open it.`,
              inputType: "password",
              confirmLabel: "Open",
            });
            if (entered === null) {
              if (!cancelled) setStatus({ kind: "error", message: "This document is password-protected." });
              return;
            }
            password = entered;
            continue;
          }
          if (!cancelled) setStatus({ kind: "error", message: errorMessage(e) });
          return;
        }
      }
      if (!loaded) return;
      if (cancelled) {
        loaded.loadingTask.destroy();
        return;
      }
      const pdf: PDFDocumentProxy = loaded;
      const info = await readDocInfo(pdf);
      if (cancelled) return;
      setDocInfo(info);
      backend.fileInfo(path).then((f) => !cancelled && setFileInfo(f)).catch(() => undefined);
      if (info.title) setTabTitle(tab.id, info.title);

      try {
        const row = await backend.recordOpen(path, "pdf", info.title, pdf.numPages);
        if (!initialView.current && row.viewState && settingsRef.current.restorePosition) {
          try {
            initialView.current = JSON.parse(row.viewState) as ViewState;
          } catch {
            initialView.current = null;
          }
        }
        backend.listBookmarks(path).then((b) => !cancelled && setBookmarks(b)).catch(() => undefined);
        if (settingsRef.current.thumbnails && !row.thumbnail) {
          renderCoverDataUrl(pdf)
            .then((url) => backend.setThumbnail(path, url))
            .then(() => refreshRecents())
            .catch(() => undefined);
        } else {
          refreshRecents();
        }
      } catch (e) {
        toast(`Reading position will not be saved: ${errorMessage(e)}`, "error");
      }
      if (cancelled) return;
      setDoc(pdf);
      setStatus({ kind: "ready" });
    })();

    return () => {
      cancelled = true;
      loaded?.loadingTask.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, reloadKey]);

  // ------------------------------------------------------------ persistence
  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const loc = locationRef.current;
    if (!loc || useApp.getState().presentation) return;
    const viewer = viewerRef.current;
    const count = viewer?.pagesCount ?? 0;
    const vs: ViewState = {
      page: loc.pageNumber,
      scale: String(loc.scale),
      top: Number.isFinite(loc.top) ? loc.top : null,
      left: Number.isFinite(loc.left) ? loc.left : null,
      rotation: loc.rotation,
      layout: layoutRef.current,
    };
    viewStateRef.current = vs;
    const progress = count > 0 ? loc.pageNumber / count : 0;
    backend.updateViewState(path, JSON.stringify(vs), progress).catch(() => undefined);
  }, [path]);

  const scheduleSave = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flushSave, 700);
  }, [flushSave]);

  useEffect(() => {
    const id = tab.id;
    return () => {
      flushSave();
      if (viewStateRef.current) setTabView(id, viewStateRef.current);
    };
  }, [tab.id, flushSave]);

  // ------------------------------------------------------------ history
  const currentHash = () => {
    const loc = locationRef.current;
    if (!loc) return null;
    return `page=${loc.pageNumber}&zoom=${loc.scale},${loc.left},${loc.top}`;
  };
  const pushHistory = () => {
    const hash = currentHash();
    if (!hash) return;
    const h = history.current;
    if (h.back[h.back.length - 1] !== hash) h.back.push(hash);
    if (h.back.length > 100) h.back.shift();
    h.forward = [];
    setHistoryDepth({ back: h.back.length, forward: 0 });
  };
  const travel = (dir: "back" | "forward") => {
    const h = history.current;
    const from = dir === "back" ? h.back : h.forward;
    const to = dir === "back" ? h.forward : h.back;
    const target = from.pop();
    const here = currentHash();
    if (!target || !linkRef.current) return;
    if (here) to.push(here);
    linkRef.current.setHash(target);
    setHistoryDepth({ back: h.back.length, forward: h.forward.length });
  };

  // ------------------------------------------------------------ viewer setup
  useEffect(() => {
    const container = containerRef.current;
    const viewerEl = viewerElRef.current;
    if (!doc || !container || !viewerEl) return;

    const eventBus = new EventBus();
    const linkService = new PDFLinkService({ eventBus });
    const findController = new PDFFindController({ eventBus, linkService, updateMatchesCountOnProgress: true });
    const viewer = new PDFViewer({
      container,
      viewer: viewerEl,
      eventBus,
      linkService,
      findController,
      removePageBorders: true,
      annotationMode: pdfjs.AnnotationMode.ENABLE,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
    });
    linkService.setViewer(viewer);

    // Record jumps (links, outline, go-to-page) so Back/Forward work like a browser.
    const goToDestination = linkService.goToDestination.bind(linkService);
    linkService.goToDestination = async (dest) => {
      pushHistory();
      await goToDestination(dest);
    };
    const goToPage = linkService.goToPage.bind(linkService);
    linkService.goToPage = (val) => {
      pushHistory();
      goToPage(val);
    };

    eventBus.on("pagesinit", () => {
      const saved = initialView.current;
      const startLayout = saved?.layout ?? settingsRef.current.defaultLayout;
      applyLayout(viewer, startLayout);
      setLayoutState(startLayout);
      if (saved?.rotation) viewer.pagesRotation = saved.rotation;
      viewer.currentScaleValue = settingsRef.current.defaultZoom;
      if (saved && saved.page >= 1 && saved.page <= viewer.pagesCount) {
        const zoom = saved.top !== null && saved.left !== null ? `${saved.scale},${saved.left},${saved.top}` : saved.scale;
        linkService.setHash(`page=${saved.page}&zoom=${zoom}`);
      }
      setPagesCount(viewer.pagesCount);
      container.focus({ preventScroll: true });
    });
    eventBus.on("pagechanging", (e: { pageNumber: number }) => {
      setPage(e.pageNumber);
      setPageInput(String(e.pageNumber));
    });
    eventBus.on("scalechanging", (e: { scale: number; presetValue?: string }) => {
      setScale(e.scale);
      setPreset(e.presetValue ?? null);
    });
    eventBus.on("rotationchanging", (e: { pagesRotation: number }) => setRotation(e.pagesRotation));
    eventBus.on("updateviewarea", (e: { location: Location }) => {
      locationRef.current = e.location;
      scheduleSave();
    });
    eventBus.on("updatefindmatchescount", (e: { matchesCount: { current: number; total: number } }) => {
      setFindStatus((s) => ({ ...s, current: e.matchesCount.current, total: e.matchesCount.total }));
    });
    eventBus.on(
      "updatefindcontrolstate",
      (e: { state: number; previous?: boolean; matchesCount: { current: number; total: number } }) => {
        setFindStatus({
          current: e.matchesCount?.current ?? 0,
          total: e.matchesCount?.total ?? 0,
          pending: e.state === FindState.PENDING,
          notFound: e.state === FindState.NOT_FOUND,
          wrapped: e.state === FindState.WRAPPED ? (e.previous ? "top" : "bottom") : null,
        });
      },
    );

    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
    viewerRef.current = viewer;
    linkRef.current = linkService;
    busRef.current = eventBus;

    // Ctrl + wheel / touchpad pinch zoom around the pointer.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const origin = [e.clientX, e.clientY];
      if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) {
        viewer.updateScale({ scaleFactor: Math.exp(-e.deltaY / 100), origin, drawingDelay: 400 });
      } else {
        viewer.updateScale({ steps: e.deltaY < 0 ? 1 : -1, origin, drawingDelay: 400 });
      }
    };
    // External links never open silently.
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (anchor) {
        const href = anchor.getAttribute("href") ?? "";
        if (href && !href.startsWith("#")) {
          e.preventDefault();
          e.stopPropagation();
          openExternalLink(anchor.href);
        }
        return;
      }
      // In presentation mode a click advances the slide.
      if (useApp.getState().presentation && e.button === 0 && !window.getSelection()?.toString()) viewer.nextPage();
    };
    // Keep "fit" zoom levels fitted when the window or sidebars change size.
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (container.clientWidth === 0) return;
        const value = viewer.currentScaleValue;
        if (value && Number.isNaN(Number(value))) viewer.currentScaleValue = value;
        else viewer.update();
      });
    });
    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("click", onClick, true);
    ro.observe(container);

    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("click", onClick, true);
      ro.disconnect();
      cancelAnimationFrame(frame);
      flushSave();
      viewer.cleanup();
      viewerRef.current = null;
      linkRef.current = null;
      busRef.current = null;
      viewerEl.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // ------------------------------------------------------------ actions
  const setLayout = useCallback(
    (next: LayoutMode) => {
      const viewer = viewerRef.current;
      if (!viewer) return;
      const current = viewer.currentPageNumber;
      applyLayout(viewer, next);
      setLayoutState(next);
      layoutRef.current = next;
      viewer.currentPageNumber = current;
      scheduleSave();
    },
    [scheduleSave],
  );

  const setZoom = useCallback((value: string) => {
    const viewer = viewerRef.current;
    if (viewer) viewer.currentScaleValue = value;
  }, []);

  const goToPage = useCallback((n: number) => {
    const link = linkRef.current;
    const viewer = viewerRef.current;
    if (!link || !viewer) return;
    const target = Math.min(Math.max(1, Math.round(n)), viewer.pagesCount);
    if (target !== viewer.currentPageNumber) link.goToPage(target);
  }, []);

  const runFind = useCallback((opts: FindOptions, type: string, findPrevious = false) => {
    busRef.current?.dispatch("find", {
      source: null,
      type,
      query: opts.query,
      caseSensitive: opts.caseSensitive,
      entireWord: opts.entireWord,
      highlightAll: opts.highlightAll,
      findPrevious,
      matchDiacritics: false,
    });
  }, []);

  const openFind = useCallback(() => {
    setFindOpen(true);
    setFindFocus((n) => n + 1);
    const selected = window.getSelection()?.toString().trim();
    if (selected && selected.length < 120 && !selected.includes("\n")) {
      setFindOptions((o) => {
        const next = { ...o, query: selected };
        runFind(next, "");
        return next;
      });
    }
  }, [runFind]);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    busRef.current?.dispatch("findbarclose", { source: null });
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const addBookmark = useCallback(async () => {
    const pageNumber = viewerRef.current?.currentPageNumber ?? pageRef.current;
    const label = await promptDialog({
      title: "Add bookmark",
      message: `Bookmark page ${pageNumber}.`,
      defaultValue: `Page ${pageNumber}`,
      confirmLabel: "Add bookmark",
    });
    if (label === null) return;
    try {
      const row = await backend.addBookmark(path, pageNumber, label.trim() || `Page ${pageNumber}`);
      setBookmarks((b) => [...b, row].sort((a, b2) => a.page - b2.page || a.created - b2.created));
      toast(`Bookmarked page ${pageNumber}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }, [path]);

  const renameBookmark = async (b: BookmarkRow) => {
    const label = await promptDialog({ title: "Rename bookmark", defaultValue: b.label, confirmLabel: "Rename" });
    if (label === null || !label.trim()) return;
    try {
      await backend.renameBookmark(b.id, label.trim());
      setBookmarks((list) => list.map((x) => (x.id === b.id ? { ...x, label: label.trim() } : x)));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const deleteBookmark = async (b: BookmarkRow) => {
    const ok = await confirmDialog({
      title: "Delete bookmark?",
      message: `“${b.label}” on page ${b.page} will be removed.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await backend.deleteBookmark(b.id);
      setBookmarks((list) => list.filter((x) => x.id !== b.id));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const rotate = useCallback((delta: 90 | -90) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.pagesRotation = (viewer.pagesRotation + delta + 360) % 360;
  }, []);

  const sidebarRef = useRef({ open: sidebarOpen, panel });
  sidebarRef.current = { open: sidebarOpen, panel };
  const toggleSidebar = useCallback((target?: SidePanel) => {
    const { open, panel: current } = sidebarRef.current;
    if (target) {
      setSidebarOpen(!(open && current === target));
      setPanel(target);
    } else {
      setSidebarOpen(!open);
    }
  }, []);

  const customZoom = async () => {
    const value = await promptDialog({
      title: "Custom zoom",
      message: "Enter a zoom level between 10% and 1000%.",
      defaultValue: String(Math.round(scale * 100)),
      confirmLabel: "Apply",
    });
    if (value === null) return;
    const pct = parseFloat(value.replace("%", ""));
    if (!Number.isFinite(pct) || pct < 10 || pct > 1000) {
      toast("Enter a number between 10 and 1000.", "error");
      return;
    }
    setZoom(String(pct / 100));
  };

  // Register an API for the command palette and global shortcuts.
  const api = useMemo<ReaderApi>(
    () => ({
      pagesCount: () => viewerRef.current?.pagesCount ?? 0,
      currentPage: () => viewerRef.current?.currentPageNumber ?? 1,
      goToPage,
      nextPage: () => viewerRef.current?.nextPage(),
      previousPage: () => viewerRef.current?.previousPage(),
      zoomIn: () => viewerRef.current?.increaseScale(),
      zoomOut: () => viewerRef.current?.decreaseScale(),
      setZoom,
      setLayout,
      rotate,
      openFind,
      toggleSidebar,
      toggleInfo: () => setInfoOpen((o) => !o),
      addBookmark,
      back: () => travel("back"),
      forward: () => travel("forward"),
      startPresentation: () => useApp.setState({ presentation: true }),
      setPageTone: (tone: PageTone) => updateSetting("pageTone", tone),
      focusPageInput: () => {
        pageInputRef.current?.focus();
        pageInputRef.current?.select();
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goToPage, setZoom, setLayout, rotate, openFind, toggleSidebar, addBookmark],
  );
  useEffect(() => readerRegistry.register(tab.id, api), [tab.id, api]);

  // ------------------------------------------------------------ presentation mode
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (presentation) {
      beforePresentation.current = { layout: layoutRef.current, scale: viewer.currentScaleValue };
      applyLayout(viewer, "single");
      setFullscreen(true);
      requestAnimationFrame(() => {
        viewer.currentScaleValue = "page-fit";
        containerRef.current?.focus({ preventScroll: true });
      });
    } else if (beforePresentation.current) {
      const prev = beforePresentation.current;
      beforePresentation.current = null;
      const current = viewer.currentPageNumber;
      setFullscreen(false);
      applyLayout(viewer, prev.layout);
      requestAnimationFrame(() => {
        viewer.currentScaleValue = prev.scale || "auto";
        viewer.currentPageNumber = current;
      });
    }
  }, [presentation]);

  // ------------------------------------------------------------ keyboard
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || !viewerRef.current) return;
      const viewer = viewerRef.current;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key;
      const typing = isTyping(e.target);
      const pageMode = presentation || layoutRef.current === "single";

      const handled = (() => {
        if (ctrl && !e.shiftKey && key.toLowerCase() === "f") return openFind(), true;
        if (key === "F3") {
          if (findOptions.query) runFind(findOptions, "again", e.shiftKey);
          else openFind();
          return true;
        }
        if (key === "Escape") {
          if (presentation) return useApp.setState({ presentation: false }), true;
          if (findOpen) return closeFind(), true;
          if (useApp.getState().focusMode) return useApp.setState({ focusMode: false }), true;
          return false;
        }
        if (key === "F5") return useApp.setState({ presentation: !presentation }), true;
        if (ctrl && e.shiftKey && key.toLowerCase() === "f") return useApp.setState({ focusMode: !useApp.getState().focusMode }), true;
        if (typing) return false;
        if (ctrl && (key === "=" || key === "+")) return viewer.increaseScale(), true;
        if (ctrl && key === "-") return viewer.decreaseScale(), true;
        if (ctrl && key === "0") return setZoom("page-fit"), true;
        if (ctrl && key === "1") return setZoom("page-actual"), true;
        if (ctrl && key === "2") return setZoom("page-width"), true;
        if (ctrl && key.toLowerCase() === "g") return api.focusPageInput(), true;
        if (ctrl && key.toLowerCase() === "b") return addBookmark(), true;
        if (ctrl && key.toLowerCase() === "d") return setInfoOpen((o) => !o), true;
        if (ctrl && key.toLowerCase() === "r") return rotate(e.shiftKey ? -90 : 90), true;
        if (key === "F4") return toggleSidebar(), true;
        if (e.altKey && key === "ArrowLeft") return travel("back"), true;
        if (e.altKey && key === "ArrowRight") return travel("forward"), true;
        if (ctrl) return false;
        if (key === "Home") return goToPage(1), true;
        if (key === "End") return goToPage(viewer.pagesCount), true;
        if (pageMode) {
          if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return viewer.nextPage(), true;
          if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return viewer.previousPage(), true;
        }
        if (layoutRef.current === "spread" || layoutRef.current === "cover") {
          if (key === "ArrowRight") return viewer.nextPage(), true;
          if (key === "ArrowLeft") return viewer.previousPage(), true;
        }
        return false;
      })();
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, modalOpen, presentation, findOpen, findOptions, api]);

  // Re-measure when this tab becomes visible again.
  useEffect(() => {
    if (active) requestAnimationFrame(() => viewerRef.current?.update());
  }, [active]);

  // ------------------------------------------------------------ render
  const zoomLabel =
    preset && ZOOM_PRESETS.find((p) => p.value === preset) ? ZOOM_PRESETS.find((p) => p.value === preset)!.label : `${Math.round(scale * 100)}%`;
  const chromeHidden = presentation || focusMode;
  const progress = pagesCount ? page / pagesCount : 0;

  const zoomItems: MenuEntry[] = [
    ...ZOOM_PRESETS.map((p) => ({ label: p.label, checked: preset === p.value, onSelect: () => setZoom(p.value) })),
    "divider",
    ...ZOOM_STEPS.map((z) => ({
      label: `${Math.round(z * 100)}%`,
      checked: !preset && Math.abs(scale - z) < 0.001,
      onSelect: () => setZoom(String(z)),
    })),
    "divider",
    { label: "Custom…", onSelect: customZoom },
  ];

  const viewItems: MenuEntry[] = [
    { heading: "Page layout" },
    ...LAYOUTS.map((l) => ({ label: l.label, checked: layout === l.id, onSelect: () => setLayout(l.id) })),
    "divider",
    { label: "Rotate clockwise", icon: <RotateCw size={15} />, shortcut: "Ctrl+R", onSelect: () => rotate(90) },
    { label: "Rotate counter-clockwise", icon: <RotateCcw size={15} />, shortcut: "Ctrl+Shift+R", onSelect: () => rotate(-90) },
    "divider",
    { heading: "Page colours" },
    { label: "Original", checked: settings.pageTone === "original", onSelect: () => updateSetting("pageTone", "original") },
    { label: "Night (inverted)", checked: settings.pageTone === "night", onSelect: () => updateSetting("pageTone", "night") },
    { label: "Sepia", checked: settings.pageTone === "sepia", onSelect: () => updateSetting("pageTone", "sepia") },
  ];

  const moreItems: MenuEntry[] = [
    { label: "Presentation", icon: <Presentation size={15} />, shortcut: "F5", onSelect: () => useApp.setState({ presentation: true }) },
    { label: "Full screen", icon: <Expand size={15} />, shortcut: "F11", onSelect: () => toggleFullscreen() },
    { label: "Focus mode", icon: <Focus size={15} />, shortcut: "Ctrl+Shift+F", onSelect: () => useApp.setState({ focusMode: true }) },
    "divider",
    { label: "Document information", icon: <Info size={15} />, shortcut: "Ctrl+D", onSelect: () => setInfoOpen(true) },
    { label: "Show in File Explorer", icon: <FolderSearch size={15} />, onSelect: () => revealInExplorer(path) },
    "divider",
    { label: "Close document", icon: <X size={15} />, shortcut: "Ctrl+W", onSelect: () => closeTab(tab.id) },
  ];

  return (
    <div
      className={cx("flex h-full min-h-0 flex-col", presentation && "veyra-presentation")}
      data-page-tone={settings.pageTone}
    >
      {!chromeHidden && (
        <div
          role="toolbar"
          aria-label="Document toolbar"
          className="relative flex shrink-0 items-center gap-0.5 border-b border-border bg-surface px-2"
          style={{ height: "var(--toolbar-h)" }}
        >
          <IconButton label="Sidebar (F4)" active={sidebarOpen} onClick={() => toggleSidebar()}>
            <PanelLeft size={17} />
          </IconButton>
          <IconButton label="Back (Alt+Left)" disabled={historyDepth.back === 0} onClick={() => travel("back")}>
            <ArrowLeft size={16} />
          </IconButton>
          <IconButton label="Forward (Alt+Right)" disabled={historyDepth.forward === 0} onClick={() => travel("forward")}>
            <ArrowRight size={16} />
          </IconButton>
          <Divider />
          <IconButton label="Previous page" disabled={page <= 1} onClick={() => viewerRef.current?.previousPage()}>
            <ChevronLeft size={17} />
          </IconButton>
          <form
            className="flex items-center gap-1.5 text-[12.5px] text-muted"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseInt(pageInput, 10);
              if (Number.isFinite(n)) goToPage(n);
              else setPageInput(String(viewerRef.current?.currentPageNumber ?? page));
              containerRef.current?.focus({ preventScroll: true });
            }}
          >
            <input
              ref={pageInputRef}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ""))}
              onBlur={() => setPageInput(String(viewerRef.current?.currentPageNumber ?? pageRef.current))}
              aria-label="Page number"
              inputMode="numeric"
              className="h-7 w-12 rounded-md border border-border bg-bg text-center text-[12.5px] text-text outline-none focus:border-accent"
            />
            <span className="whitespace-nowrap">of {pagesCount || "—"}</span>
          </form>
          <IconButton label="Next page" disabled={page >= pagesCount} onClick={() => viewerRef.current?.nextPage()}>
            <ChevronRight size={17} />
          </IconButton>
          <Divider />
          <IconButton label="Zoom out (Ctrl+-)" onClick={() => viewerRef.current?.decreaseScale()}>
            <Minus size={16} />
          </IconButton>
          <Menu
            items={zoomItems}
            trigger={(p) => (
              <button
                {...p}
                type="button"
                aria-label="Zoom level"
                className="inline-flex h-8 min-w-[92px] items-center justify-between gap-1 rounded-md px-2 text-[12.5px] text-text hover:bg-hover"
              >
                {zoomLabel}
                <ChevronDown size={13} className="text-subtle" />
              </button>
            )}
          />
          <IconButton label="Zoom in (Ctrl++)" onClick={() => viewerRef.current?.increaseScale()}>
            <Plus size={16} />
          </IconButton>
          <Divider />
          <Menu
            items={viewItems}
            trigger={(p) => (
              <IconButton label="View options" {...p}>
                {layout === "spread" || layout === "cover" ? <Columns2 size={16} /> : <LayoutPanelLeft size={16} />}
              </IconButton>
            )}
          />
          <div className="flex-1" />
          <IconButton label="Find (Ctrl+F)" active={findOpen} onClick={() => (findOpen ? closeFind() : openFind())}>
            <Search size={16} />
          </IconButton>
          <IconButton label="Bookmark this page (Ctrl+B)" onClick={addBookmark}>
            <BookmarkPlus size={16} />
          </IconButton>
          <IconButton label="Document information (Ctrl+D)" active={infoOpen} onClick={() => setInfoOpen((o) => !o)}>
            <Info size={16} />
          </IconButton>
          <Menu
            align="end"
            items={moreItems}
            trigger={(p) => (
              <IconButton label="More" {...p}>
                <Ellipsis size={17} />
              </IconButton>
            )}
          />
          <div className="absolute inset-x-0 bottom-0 h-[2px]" aria-hidden>
            <div className="h-full bg-accent/70 transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {!chromeHidden && sidebarOpen && doc && (
          <aside className="flex w-[236px] shrink-0 flex-col border-r border-border bg-surface" aria-label="Navigation">
            <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border px-1.5" role="tablist">
              {(
                [
                  ["thumbnails", "Pages", <LayoutPanelLeft key="t" size={14} />],
                  ["outline", "Outline", <ListTree key="o" size={14} />],
                  ["bookmarks", "Bookmarks", <Bookmark key="b" size={14} />],
                ] as const
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={panel === id}
                  onClick={() => setPanel(id)}
                  className={cx(
                    "flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-md px-1 text-[11.5px] transition-colors",
                    panel === id ? "bg-hover text-text" : "text-muted hover:text-text",
                  )}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1">
              {panel === "thumbnails" && <Thumbnails doc={doc} currentPage={page} rotation={rotation} onSelect={goToPage} />}
              {panel === "outline" && (
                <Outline doc={doc} onNavigate={(dest) => linkRef.current?.goToDestination(dest as string)} onExternal={openExternalLink} />
              )}
              {panel === "bookmarks" && (
                <Bookmarks
                  bookmarks={bookmarks}
                  currentPage={page}
                  onSelect={goToPage}
                  onAdd={addBookmark}
                  onRename={renameBookmark}
                  onDelete={deleteBookmark}
                />
              )}
            </div>
          </aside>
        )}

        <main className="relative min-w-0 flex-1" aria-label={tab.title}>
          <div ref={containerRef} className="veyra-viewer-container" tabIndex={0}>
            <div ref={viewerElRef} className="pdfViewer" />
          </div>

          {findOpen && !presentation && (
            <FindBar
              options={findOptions}
              status={findStatus}
              focusSignal={findFocus}
              onChange={(next) => {
                const type =
                  next.query !== findOptions.query
                    ? ""
                    : next.caseSensitive !== findOptions.caseSensitive
                      ? "casesensitivitychange"
                      : next.entireWord !== findOptions.entireWord
                        ? "entirewordchange"
                        : "highlightallchange";
                setFindOptions(next);
                runFind(next, type);
              }}
              onStep={(previous) => runFind(findOptions, "again", previous)}
              onClose={closeFind}
            />
          )}

          {status.kind === "loading" && (
            <div className="absolute inset-0 flex items-center justify-center bg-canvas">
              <div className="flex flex-col items-center gap-3 text-[12.5px] text-muted">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-border-strong border-t-accent" />
                Opening {tab.title}…
              </div>
            </div>
          )}

          {status.kind === "error" && (
            <div className="absolute inset-0 flex items-center justify-center bg-canvas p-6">
              <div className="max-w-[420px] rounded-xl border border-border bg-surface p-6 text-center">
                <FileWarning size={28} className="mx-auto text-danger" />
                <h2 className="mt-3 font-display text-[15px] font-semibold">Couldn’t open this document</h2>
                <p className="mt-2 text-[13px] text-muted">{status.message}</p>
                <div className="mt-5 flex justify-center gap-2">
                  <button type="button" onClick={() => closeTab(tab.id)} className="h-8 rounded-md px-3 text-[13px] text-muted hover:bg-hover">
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="h-8 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-fg"
                  >
                    Try again
                  </button>
                </div>
              </div>
            </div>
          )}

          {chromeHidden && doc && (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
              <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-elevated/95 py-1 pl-3 pr-1 text-[12px] text-muted opacity-40 shadow-[var(--shadow)] transition-opacity hover:opacity-100 focus-within:opacity-100">
                <span>
                  {page} / {pagesCount}
                </span>
                <IconButton size="sm" label="Previous page" onClick={() => viewerRef.current?.previousPage()}>
                  <ChevronLeft size={15} />
                </IconButton>
                <IconButton size="sm" label="Next page" onClick={() => viewerRef.current?.nextPage()}>
                  <ChevronRight size={15} />
                </IconButton>
                <IconButton
                  size="sm"
                  label="Exit (Esc)"
                  onClick={() => useApp.setState({ presentation: false, focusMode: false })}
                >
                  <X size={15} />
                </IconButton>
              </div>
            </div>
          )}
        </main>

        {!chromeHidden && infoOpen && (
          <InfoPanel
            path={path}
            info={docInfo}
            file={fileInfo}
            pagesCount={pagesCount}
            currentPage={page}
            onClose={() => setInfoOpen(false)}
          />
        )}
      </div>
    </div>
  );
}
