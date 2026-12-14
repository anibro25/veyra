import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  FileDown,
  FilePlus2,
  FileWarning,
  Info,
  LayoutGrid,
  LayoutPanelLeft,
  Link2,
  ListTree,
  PenTool,
  RotateCcw,
  RotateCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { backend, errorMessage, type FileInfo } from "../../lib/backend";
import {
  loadPdf,
  PasswordRequired,
  pdfjs,
  readDocInfo,
  renderCoverDataUrl,
  renderRegion,
  type DocInfo,
  type PDFDocumentProxy,
} from "../../lib/pdf";
import { readerRegistry, type ReaderApi, type ReaderMode } from "../../lib/readers";
import { openExternalLink, revealInExplorer, setFullscreen, toggleFullscreen } from "../../lib/actions";
import { buildLink, formatLink, type LinkTarget, type Rect } from "../../lib/links";
import { baseName, dirName, stripExtension } from "../../lib/format";
import type { BookmarkRow, LayoutMode, PageTone, SectionId, SignatureRow, Tab, ViewState } from "../../lib/types";
import {
  closeTab,
  confirmDialog,
  focusPane,
  isDirty,
  openPaths,
  placeHint,
  promptDialog,
  refreshRecents,
  retargetTabs,
  setDirty,
  setTabTitle,
  setTabView,
  setTool,
  takePendingReveal,
  toast,
  updateSetting,
  useApp,
} from "../../store/app";
import { acquireAnnotations, releaseAnnotations, type AnnotationDoc } from "../../lib/annotations/store";
import {
  bbox,
  describe,
  isMarkup,
  newId,
  rotateOnPage,
  translate,
  unionRects,
  type Annotation,
  type ImageAnnotation,
  type MarkupAnnotation,
  type TextAnnotation,
} from "../../lib/annotations/model";
import { exportJson, exportMarkdown, flattenToPdf } from "../../lib/annotations/export";
import {
  blobToDataUrl,
  clipboardImage,
  clipMatches,
  getAnnotationClip,
  setAnnotationClip,
  writeClipboard,
  writeClipboardImage,
} from "../../lib/annotations/clipboard";
import { annotationsSvg, canvasToBlob, svgToCanvas } from "../../lib/annotations/render";
import { styleFor } from "../../lib/annotations/tools";
import { isTypingTarget } from "../../lib/keys";
import {
  currentBytes,
  reloadSession,
  rememberPassword,
  resetSession,
  restoreWorkingBytes,
  session,
  setWorkingBytes,
  subscribeSession,
} from "../../lib/docs";
import {
  applyPagePlan,
  extractPages,
  imagesToPdf,
  insertFromPdf,
  normalizeImage,
  removeMetadata,
  TEMPLATE_LABELS,
  type PagePlanItem,
  type Template,
} from "../../lib/pdfops";
import { applyRedactions } from "../../lib/redact";
import { autoFillForm, formFieldCount } from "../../lib/forms";
import { sendToCanvas } from "../../lib/canvas";
import { IconButton, MenuPopup, cx, type MenuEntry } from "../ui/controls";
import { Thumbnails } from "./Thumbnails";
import { Outline } from "./Outline";
import { Bookmarks } from "./Bookmarks";
import { FindBar, type FindOptions, type FindStatus } from "./FindBar";
import { InfoPanel } from "./InfoPanel";
import { ReaderContext, type NoteEditorState, type Placement, type ReaderContextValue, type SnipResult } from "./context";
import { PageOverlays } from "./Overlays";
import { AnnotationSelectionBar, NotePopover, SnipBar, TextSelectionBar, annotationsPng, createMarkupFromSelection } from "./FloatingBars";
import { AnnotationsPanel, SidebarHost, type SectionDef } from "./Sidebar";
import { AnnotateBar, ConvertBar, FillBar, MainToolbar, ProtectBar, stampImage } from "./ReaderToolbar";
import { OrganizeView, type PageOps } from "./Organize";
import { SignatureDialog, IMAGE_EXTS, Modal } from "../ToolDialogs";
import { Button, Segmented } from "../ui/controls";
import { pageGeometry } from "./geometry";

interface Location {
  pageNumber: number;
  scale: number | string;
  top: number;
  left: number;
  rotation: number;
}

interface PageEditStep {
  bytes: Uint8Array | null;
  anns: Annotation[];
  bookmarks: BookmarkRow[];
  dirty: boolean;
}

type PageMap = Map<number, Array<{ page: number; rotate: number }>>;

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

const confirmedSaves = new Set<string>();

export function PdfReader({ tab, visible, focused }: { tab: Tab; visible: boolean; focused: boolean }) {
  const settings = useApp((s) => s.settings);
  const presentation = useApp((s) => s.presentation && focused);
  const focusMode = useApp((s) => s.focusMode && focused);
  const modalOpen = useApp((s) => s.paletteOpen || s.settingsOpen || s.dialog !== null || s.toolDialog !== null);
  const dirty = useApp((s) => s.dirty.includes(tab.path));
  const path = tab.path;

  const sessionVersion = useSyncExternalStore(
    useCallback((fn: () => void) => subscribeSession(path, fn), [path]),
    () => session(path).version,
  );

  const [status, setStatus] = useState<{ kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string }>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [docInfo, setDocInfo] = useState<DocInfo | null>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [formFields, setFormFields] = useState(0);
  const [page, setPage] = useState(1);
  const [pagesCount, setPagesCount] = useState(0);
  const [scale, setScale] = useState(1);
  const [preset, setPreset] = useState<string | null>(null);
  const [layout, setLayoutState] = useState<LayoutMode>(settings.defaultLayout);
  const [rotation, setRotation] = useState(0);
  const [leftOpen, setLeftOpen] = useState(settings.showSidebar);
  const [rightOpen, setRightOpen] = useState(false);
  const [mode, setModeState] = useState<ReaderMode>("read");
  const [bookmarks, setBookmarks] = useState<BookmarkRow[]>([]);
  const [findOpen, setFindOpen] = useState(false);
  const [findFocus, setFindFocus] = useState(0);
  const [findOptions, setFindOptions] = useState<FindOptions>({ query: "", caseSensitive: false, entireWord: false, highlightAll: true });
  const [findStatus, setFindStatus] = useState<FindStatus>({ current: 0, total: 0, pending: false, notFound: false, wrapped: null });
  const [historyDepth, setHistoryDepth] = useState({ back: 0, forward: 0 });
  const [pageInput, setPageInput] = useState("1");
  const [selection, setSelection] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteEditor, setNoteEditor] = useState<NoteEditorState | null>(null);
  const [snip, setSnip] = useState<SnipResult | null>(null);
  const [flash, setFlash] = useState<{ page: number; rect: Rect; key: number } | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [pageMenu, setPageMenu] = useState<{ page: number; x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [sigDialog, setSigDialog] = useState(false);
  const [imagesDialog, setImagesDialog] = useState(false);
  const [ann, setAnn] = useState<AnnotationDoc | null>(null);
  const [ready, setReady] = useState<{ viewer: PDFViewer; link: PDFLinkService; bus: EventBus } | null>(null);
  const [editSteps, setEditSteps] = useState<PageEditStep[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const viewerElRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const linkRef = useRef<PDFLinkService | null>(null);
  const busRef = useRef<EventBus | null>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const initialView = useRef<ViewState | null>(tab.view ?? null);
  const locationRef = useRef<Location | null>(null);
  const layoutRef = useRef(layout);
  const pageRef = useRef(page);
  const viewStateRef = useRef<ViewState | null>(tab.view ?? null);
  const saveTimer = useRef<number | undefined>(undefined);
  const history = useRef<{ back: string[]; forward: string[] }>({ back: [], forward: [] });
  const beforePresentation = useRef<{ layout: LayoutMode; scale: string } | null>(null);
  const settingsRef = useRef(settings);
  const firstLoad = useRef(true);
  const passwordRef = useRef<string | undefined>(undefined);
  const pointer = useRef<{ page: number; x: number; y: number } | null>(null);
  const selectionRef = useRef(selection);
  settingsRef.current = settings;
  layoutRef.current = layout;
  pageRef.current = page;
  selectionRef.current = selection;

  // ------------------------------------------------------------ annotation layer
  useEffect(() => {
    const doc = acquireAnnotations(path);
    setAnn(doc);
    return () => {
      releaseAnnotations(path);
      setAnn(null);
    };
  }, [path]);
  const annSnapshot = useSyncExternalStore(
    useCallback((fn: () => void) => (ann ? ann.subscribe(fn) : () => undefined), [ann]),
    () => (ann ? ann.getSnapshot() : null),
  );
  useEffect(() => {
    // Drop selections of annotations that no longer exist.
    if (!ann) return;
    setSelection((sel) => {
      const next = sel.filter((id) => ann.get(id));
      return next.length === sel.length ? sel : next;
    });
  }, [annSnapshot, ann]);

  // ------------------------------------------------------------ load document
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    if (!firstLoad.current && viewStateRef.current) initialView.current = viewStateRef.current;
    setStatus({ kind: "loading" });
    setDoc(null);

    (async () => {
      let password = passwordRef.current ?? session(path).password;
      for (;;) {
        try {
          loaded = await loadPdf(path, password, session(path).bytes);
          break;
        } catch (e) {
          if (cancelled) return;
          if (e instanceof PasswordRequired) {
            const entered = await promptDialog({
              title: e.incorrect ? "Incorrect password" : "Password required",
              message: e.incorrect ? "That password did not work. Try again." : `“${tab.title}” is protected. Enter its password to open it.`,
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
      passwordRef.current = password;
      rememberPassword(path, password);
      const pdf: PDFDocumentProxy = loaded;
      const info = await readDocInfo(pdf);
      if (cancelled) return;
      setDocInfo(info);
      formFieldCount(pdf).then((n) => !cancelled && setFormFields(n));
      backend.fileInfo(path).then((f) => !cancelled && setFileInfo(f)).catch(() => undefined);

      if (firstLoad.current) {
        firstLoad.current = false;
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
          } else refreshRecents();
        } catch (e) {
          toast(`Reading position will not be saved: ${errorMessage(e)}`, "error");
        }
      }
      if (cancelled) return;
      docRef.current = pdf;
      // Form edits mark the document as changed.
      (pdf.annotationStorage as unknown as { onSetModified: (() => void) | null }).onSetModified = () => setDirty(path, true);
      setDoc(pdf);
      setStatus({ kind: "ready" });
    })();

    return () => {
      cancelled = true;
      loaded?.loadingTask.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, reloadKey, sessionVersion]);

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

  // ------------------------------------------------------------ reveal links
  const reveal = useCallback(async (t: Omit<LinkTarget, "file">) => {
    const viewer = viewerRef.current;
    const pdf = docRef.current;
    if (!viewer || !pdf) return;
    const pageNumber = Math.min(Math.max(1, t.page), viewer.pagesCount);
    pushHistory();
    if (t.rect) {
      const vp = (await pdf.getPage(pageNumber)).getViewport({ scale: 1 });
      const [px, py] = vp.convertToPdfPoint(Math.max(0, t.rect.x - 24), Math.max(0, t.rect.y - 56));
      viewer.scrollPageIntoView({ pageNumber, destArray: [null, { name: "XYZ" }, px, py, null], allowNegativeOffset: true });
      setFlash({ page: pageNumber, rect: t.rect, key: Date.now() });
      window.setTimeout(() => setFlash((f) => (f && Date.now() - f.key >= 2500 ? null : f)), 2700);
    } else {
      viewer.currentPageNumber = pageNumber;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      // 16 megapixels per page canvas; deeper zoom is drawn by PDF.js's detail canvas for the
      // visible area only, which keeps memory flat on large scanned pages.
      maxCanvasPixels: 2 ** 24,
      annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
    });
    linkService.setViewer(viewer);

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
      const pending = takePendingReveal(path);
      if (pending) requestAnimationFrame(() => void reveal(pending));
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
    eventBus.on("updatefindcontrolstate", (e: { state: number; previous?: boolean; matchesCount: { current: number; total: number } }) => {
      setFindStatus({
        current: e.matchesCount?.current ?? 0,
        total: e.matchesCount?.total ?? 0,
        pending: e.state === FindState.PENDING,
        notFound: e.state === FindState.NOT_FOUND,
        wrapped: e.state === FindState.WRAPPED ? (e.previous ? "top" : "bottom") : null,
      });
    });

    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
    viewerRef.current = viewer;
    linkRef.current = linkService;
    busRef.current = eventBus;
    setReady({ viewer, link: linkService, bus: eventBus });

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const origin = [e.clientX, e.clientY];
      if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) viewer.updateScale({ scaleFactor: Math.exp(-e.deltaY / 100), origin, drawingDelay: 400 });
      else viewer.updateScale({ steps: e.deltaY < 0 ? 1 : -1, origin, drawingDelay: 400 });
    };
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
      if (useApp.getState().presentation && e.button === 0 && !window.getSelection()?.toString()) viewer.nextPage();
    };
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
      setReady(null);
      viewerEl.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // ------------------------------------------------------------ view actions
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
  const openFind = useCallback(
    (query?: string) => {
      setFindOpen(true);
      setFindFocus((n) => n + 1);
      const selected = query ?? window.getSelection()?.toString().trim();
      if (selected && selected.length < 120 && !selected.includes("\n")) {
        setFindOptions((o) => {
          const next = { ...o, query: selected };
          runFind(next, "");
          return next;
        });
      }
    },
    [runFind],
  );
  const closeFind = useCallback(() => {
    setFindOpen(false);
    busRef.current?.dispatch("findbarclose", { source: null });
    containerRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!ready) return;
    const handler = (e: { query: string }) => openFind(e.query);
    ready.bus.on("veyra:find", handler);
    return () => ready.bus.off("veyra:find", handler);
  }, [ready, openFind]);

  const rotateView = useCallback((delta: 90 | -90) => {
    const viewer = viewerRef.current;
    if (viewer) viewer.pagesRotation = (viewer.pagesRotation + delta + 360) % 360;
  }, []);

  // ------------------------------------------------------------ links
  const linkFor = useCallback((t: Omit<LinkTarget, "file">) => buildLink({ ...t, file: path }), [path]);
  const copyLink = useCallback(
    (t: Omit<LinkTarget, "file">) => {
      const text = formatLink({ ...t, file: path }, settingsRef.current.linkFormat, `${tab.title}, p. ${t.page}`);
      writeClipboard(text).then(() => toast("Link copied — paste it into notes, Obsidian or a canvas", "success"));
    },
    [path, tab.title],
  );

  // ------------------------------------------------------------ bookmarks
  const addBookmark = useCallback(async () => {
    const pageNumber = viewerRef.current?.currentPageNumber ?? pageRef.current;
    const label = await promptDialog({ title: "Add bookmark", message: `Bookmark page ${pageNumber}.`, defaultValue: `Page ${pageNumber}`, confirmLabel: "Add bookmark" });
    if (label === null) return;
    try {
      const row = await backend.addBookmark(path, pageNumber, label.trim() || `Page ${pageNumber}`);
      setBookmarks((b) => [...b, row].sort((a, c) => a.page - c.page || a.created - c.created));
      toast(`Bookmarked page ${pageNumber}`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }, [path]);
  const renameBookmark = async (b: BookmarkRow) => {
    const label = await promptDialog({ title: "Rename bookmark", defaultValue: b.label, confirmLabel: "Rename" });
    if (label === null || !label.trim()) return;
    await backend.renameBookmark(b.id, label.trim()).catch((e) => toast(errorMessage(e), "error"));
    setBookmarks((list) => list.map((x) => (x.id === b.id ? { ...x, label: label.trim() } : x)));
  };
  const deleteBookmark = async (b: BookmarkRow) => {
    await backend.deleteBookmark(b.id).catch((e) => toast(errorMessage(e), "error"));
    setBookmarks((list) => list.filter((x) => x.id !== b.id));
  };

  // ------------------------------------------------------------ clipboard
  const copyAnnotations = useCallback(
    async (anns: Annotation[], cut: boolean) => {
      if (!anns.length || !ann) return;
      const first = anns[0];
      const lines = anns.map((a) => {
        const link = buildLink({ file: path, page: a.page, rect: bbox(a) });
        return `${describe(a)} — [${tab.title}, p. ${a.page}](${link})`;
      });
      const text = lines.join("\n");
      setAnnotationClip({ items: anns, text, sourcePath: path, sourcePage: first.page });
      try {
        const { blob } = await annotationsPng(anns);
        await writeClipboard(text, blob);
      } catch {
        await writeClipboard(text);
      }
      if (cut) {
        ann.commit({ remove: anns.map((a) => a.id) });
        setSelection([]);
      }
      toast(`${cut ? "Cut" : "Copied"} ${anns.length} item${anns.length === 1 ? "" : "s"}`, "success");
    },
    [ann, path, tab.title],
  );

  /** Where pasted content goes: under the pointer, or the middle of the visible page. */
  const pasteLocation = (): { page: number; x: number; y: number } => {
    const viewer = viewerRef.current!;
    const p = pointer.current;
    if (p && p.page >= 1 && p.page <= viewer.pagesCount) return p;
    const current = viewer.currentPageNumber;
    const g = pageGeometry(viewer, current);
    const c = containerRef.current!.getBoundingClientRect();
    if (g) {
      const [x, y] = g.toBase(c.left + c.width / 2, c.top + c.height / 2);
      return { page: current, x: Math.min(Math.max(40, x), g.w - 40), y: Math.min(Math.max(40, y), g.h - 40) };
    }
    return { page: current, x: 100, y: 100 };
  };

  useEffect(() => {
    if (!focused || !ann) return;
    const onCopy = (e: ClipboardEvent) => {
      if (isTypingTarget(document.activeElement) || window.getSelection()?.toString()) return;
      const sel = selectionRef.current.map((id) => ann.get(id)).filter((a): a is Annotation => !!a);
      if (!sel.length) return;
      e.preventDefault();
      void copyAnnotations(sel, e.type === "cut");
    };
    const onPaste = async (e: ClipboardEvent) => {
      if (isTypingTarget(document.activeElement) || !viewerRef.current) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const clip = getAnnotationClip();
      const loc = pasteLocation();
      const now = Date.now();
      if (clip && clipMatches(text)) {
        e.preventDefault();
        const items = clip.items.filter((a) => !isMarkup(a));
        if (!items.length) {
          toast("Highlights stay with their text, so they can't be pasted elsewhere.", "info");
          return;
        }
        const box = unionRects(items.map(bbox));
        const samePlace = clip.sourcePath === path && clip.sourcePage === loc.page && !pointer.current;
        const dx = samePlace ? 14 : loc.x - box.x - box.w / 2;
        const dy = samePlace ? 14 : loc.y - box.y - box.h / 2;
        const pasted = items.map((a) => ({ ...translate({ ...a, page: loc.page }, dx, dy), id: newId(), created: now, updated: now }));
        ann.commit({ add: pasted });
        setSelection(pasted.map((a) => a.id));
        return;
      }
      const file = clipboardImage(e.clipboardData);
      if (file) {
        e.preventDefault();
        const { src, width, height } = await blobToDataUrl(file);
        const w = Math.min(260, width * 0.75);
        const h = w * (height / width);
        const a: ImageAnnotation = { id: newId(), type: "image", page: loc.page, x: loc.x - w / 2, y: loc.y - h / 2, w, h, src, color: "#000000", opacity: 1, created: now, updated: now };
        ann.commit({ add: [a] });
        setSelection([a.id]);
        toast("Image pasted onto the page", "success");
        return;
      }
      const m = modeRef.current;
      if (text.trim() && (m === "annotate" || m === "fill")) {
        e.preventDefault();
        const fs = styleFor("text").width;
        const a: TextAnnotation = { id: newId(), type: "text", page: loc.page, x: loc.x, y: loc.y, w: 240, h: fs * 1.5 * Math.min(12, text.split("\n").length) + 6, text: text.trim(), fontSize: fs, color: styleFor("text").color, opacity: 1, created: now, updated: now };
        ann.commit({ add: [a] });
        setSelection([a.id]);
      }
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, ann, copyAnnotations, path]);

  // ------------------------------------------------------------ modes
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const setMode = useCallback((m: ReaderMode) => {
    if (m !== modeRef.current) setTool("select");
    setModeState(m);
    setSnip(null);
    setPlacement(null);
    if (m === "fill") backend.listSignatures().then(setSignatures).catch(() => undefined);
    if (m === "protect" || m === "fill") setLeftOpen((o) => o);
  }, []);

  // ------------------------------------------------------------ saving
  const save = useCallback(async (): Promise<boolean> => {
    const pdf = docRef.current;
    if (!isDirty(path)) {
      toast("No unsaved changes. Annotations are saved automatically.", "info");
      return true;
    }
    if (!confirmedSaves.has(path.toLowerCase())) {
      const ok = await confirmDialog({
        title: "Save changes to the original file?",
        message: settingsRef.current.backupOnSave
          ? "VEYRA keeps a backup of the current version in its backups folder first."
          : "The current version of the file will be replaced.",
        detail: path,
        confirmLabel: "Save",
      });
      if (!ok) return false;
      confirmedSaves.add(path.toLowerCase());
    }
    try {
      setBusy(true);
      const bytes = await currentBytes(path, pdf);
      await backend.writeFile(path, bytes, settingsRef.current.backupOnSave);
      pdf?.annotationStorage.resetModified();
      session(path).bytes = null;
      useApp.setState((s) => ({ dirty: s.dirty.filter((p) => p !== path) }));
      setEditSteps([]);
      backend.fileInfo(path).then(setFileInfo).catch(() => undefined);
      toast("Saved", "success");
      return true;
    } catch (e) {
      toast(errorMessage(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  }, [path]);

  const saveAs = useCallback(async (): Promise<boolean> => {
    const pdf = docRef.current;
    const dest = await saveDialog({
      title: "Save a copy",
      defaultPath: `${dirName(path)}${path.includes("\\") ? "\\" : "/"}${stripExtension(baseName(path))} (copy).pdf`,
      filters: [{ name: "PDF document", extensions: ["pdf"] }],
    });
    if (!dest) return false;
    try {
      setBusy(true);
      await ann?.flush();
      const bytes = await currentBytes(path, pdf);
      await backend.writeFile(dest, bytes, true);
      await backend.recordOpen(dest, "pdf", docInfo?.title ?? null, pdf?.numPages ?? null);
      await backend.copyDocumentLayer(path, dest);
      resetSession(path);
      pdf?.annotationStorage.resetModified();
      setEditSteps([]);
      firstLoad.current = true;
      retargetTabs(path, dest);
      toast(`Saved as “${baseName(dest)}”`, "success");
      return true;
    } catch (e) {
      toast(errorMessage(e), "error");
      return false;
    } finally {
      setBusy(false);
    }
  }, [path, ann, docInfo]);

  const writeNewFile = async (title: string, suggested: string, bytes: Uint8Array, ext = "pdf") => {
    const dest = await saveDialog({
      title,
      defaultPath: `${dirName(path)}${path.includes("\\") ? "\\" : "/"}${suggested}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (!dest) return null;
    await backend.writeFile(dest, bytes, true);
    return dest;
  };

  const stem = stripExtension(baseName(path));

  // ------------------------------------------------------------ page edits
  const applyEdit = useCallback(
    async (build: (bytes: Uint8Array) => Promise<Uint8Array>, map: PageMap) => {
      const pdf = docRef.current;
      if (!pdf || !ann || busy) return;
      setBusy(true);
      try {
        const before = await currentBytes(path, pdf);
        const step: PageEditStep = { bytes: session(path).bytes, anns: ann.getSnapshot(), bookmarks, dirty: isDirty(path) };
        const out = await build(before.slice());
        const sizes = new Map<number, { w: number; h: number }>();
        for (const [old, targets] of map) {
          if (targets.some((t) => t.rotate)) {
            const vp = (await pdf.getPage(old)).getViewport({ scale: 1 });
            sizes.set(old, { w: vp.width, h: vp.height });
          }
        }
        const copies: Annotation[] = [];
        ann.remap((a) => {
          const targets = map.get(a.page);
          if (!targets?.length) return null;
          const convert = (t: { page: number; rotate: number }) => {
            if (t.page === a.page && !t.rotate) return a;
            let next: Annotation = { ...a, page: t.page };
            if (t.rotate) {
              const size = sizes.get(a.page)!;
              next = rotateOnPage(next, t.rotate, size.w, size.h);
            }
            return next;
          };
          targets.slice(1).forEach((t) => copies.push({ ...convert(t), id: newId() }));
          return convert(targets[0]);
        });
        if (copies.length) ann.commit({ add: copies }, false);
        const nextBookmarks: BookmarkRow[] = [];
        for (const b of bookmarks) {
          const t = map.get(b.page);
          if (!t?.length) await backend.deleteBookmark(b.id).catch(() => undefined);
          else {
            if (t[0].page !== b.page) await backend.moveBookmark(b.id, t[0].page).catch(() => undefined);
            nextBookmarks.push({ ...b, page: t[0].page });
          }
        }
        setBookmarks(nextBookmarks.sort((a, c) => a.page - c.page));
        setEditSteps((s) => [...s.slice(-9), step]);
        setSelection([]);
        setWorkingBytes(path, out);
      } catch (e) {
        toast(errorMessage(e), "error");
      } finally {
        setBusy(false);
      }
    },
    [path, ann, busy, bookmarks],
  );

  const applyPlan = (plan: PagePlanItem[]) => {
    const map: PageMap = new Map();
    plan.forEach((item, j) => {
      if (!("src" in item)) return;
      const list = map.get(item.src + 1) ?? [];
      list.push({ page: j + 1, rotate: item.rotate ?? 0 });
      map.set(item.src + 1, list);
    });
    return applyEdit((bytes) => applyPagePlan(bytes, plan), map);
  };

  const undoPageEdit = async () => {
    const step = editSteps[editSteps.length - 1];
    if (!step || !ann) return false;
    setEditSteps((s) => s.slice(0, -1));
    ann.replaceAll(step.anns);
    for (const b of bookmarks) await backend.deleteBookmark(b.id).catch(() => undefined);
    const restored: BookmarkRow[] = [];
    for (const b of step.bookmarks) {
      const row = await backend.addBookmark(path, b.page, b.label).catch(() => null);
      if (row) restored.push(row);
    }
    setBookmarks(restored);
    restoreWorkingBytes(path, step.bytes, step.dirty);
    toast("Page change undone", "info");
    return true;
  };

  const count = pagesCount;
  const all = () => Array.from({ length: count }, (_, i) => i);
  const pageOps: PageOps = {
    rotate: (pages, delta) => applyPlan(all().map((i) => ({ src: i, rotate: pages.includes(i + 1) ? delta : 0 }))),
    remove: async (pages) => {
      if (pages.length >= count) return toast("A PDF needs at least one page.", "error");
      const annotated = (ann?.getSnapshot() ?? []).filter((a) => pages.includes(a.page)).length;
      const ok = await confirmDialog({
        title: `Delete ${pages.length} page${pages.length === 1 ? "" : "s"}?`,
        message: `${annotated ? `${annotated} annotation${annotated === 1 ? "" : "s"} on ${pages.length === 1 ? "it" : "them"} will be removed too. ` : ""}You can undo this until you save.`,
        confirmLabel: "Delete",
        danger: true,
      });
      if (ok) await applyPlan(all().filter((i) => !pages.includes(i + 1)).map((i) => ({ src: i })));
    },
    duplicate: (pages) => applyPlan(all().flatMap((i) => (pages.includes(i + 1) ? [{ src: i }, { src: i }] : [{ src: i }]))),
    move: (order) => applyPlan(order.map((p) => ({ src: p - 1 }))),
    insertTemplate: async (after, template: Template) => {
      const pdf = docRef.current;
      if (!pdf) return;
      const vp = (await pdf.getPage(Math.max(1, Math.min(after || 1, count)))).getViewport({ scale: 1 });
      const plan: PagePlanItem[] = [];
      all().forEach((i) => {
        if (after === 0 && i === 0) plan.push({ template, size: [vp.width, vp.height] });
        plan.push({ src: i });
        if (i + 1 === after) plan.push({ template, size: [vp.width, vp.height] });
      });
      await applyPlan(plan);
      toast(`${TEMPLATE_LABELS[template]} page added`, "success");
    },
    insertFile: async (after) => {
      const picked = await openDialog({ multiple: true, filters: [{ name: "PDF or images", extensions: ["pdf", ...IMAGE_EXTS] }] });
      if (!picked) return;
      const files = Array.isArray(picked) ? picked : [picked];
      try {
        const parts: Uint8Array[] = [];
        const images = [];
        for (const f of files) {
          const bytes = new Uint8Array(await backend.readFile(f));
          if (f.toLowerCase().endsWith(".pdf")) parts.push(bytes);
          else images.push(await normalizeImage(bytes, baseName(f)));
        }
        if (images.length) parts.push(await imagesToPdf(images, "a4", 18));
        let added = 0;
        const counts: number[] = [];
        for (const p of parts) {
          const d = await pdfjs.getDocument({ data: p.slice() }).promise;
          counts.push(d.numPages);
          added += d.numPages;
          await d.loadingTask.destroy();
        }
        const map: PageMap = new Map();
        for (let i = 1; i <= count; i++) map.set(i, [{ page: i <= after ? i : i + added, rotate: 0 }]);
        await applyEdit(async (bytes) => {
          let out = bytes;
          let at = after;
          for (let k = 0; k < parts.length; k++) {
            out = await insertFromPdf(out, parts[k], at);
            at += counts[k];
          }
          return out;
        }, map);
        toast(`Inserted ${added} page${added === 1 ? "" : "s"}`, "success");
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    },
    extract: async (pages) => {
      try {
        const bytes = await currentBytes(path, docRef.current);
        const out = await extractPages(bytes, [...pages].sort((a, b) => a - b).map((p) => p - 1));
        const dest = await writeNewFile("Save extracted pages", `${stem} (pages ${pages.length === 1 ? pages[0] : `${Math.min(...pages)}-${Math.max(...pages)}`}).pdf`, out);
        if (dest) toast(`Extracted ${pages.length} page${pages.length === 1 ? "" : "s"}`, "success", { label: "Open", run: () => openPaths([dest]) });
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    },
    copyImage: async (pageNumber) => {
      try {
        const pdf = docRef.current!;
        const canvas = await renderRegion(pdf, pageNumber, null, 2);
        const anns = (ann?.onPage(pageNumber) ?? []).filter((a) => a.type !== "redact");
        if (anns.length) {
          const vp = (await pdf.getPage(pageNumber)).getViewport({ scale: 1 });
          const layer = await svgToCanvas(annotationsSvg(anns, { x: 0, y: 0, w: vp.width, h: vp.height }, 2), canvas.width, canvas.height);
          canvas.getContext("2d")!.drawImage(layer, 0, 0);
        }
        await writeClipboardImage(await canvasToBlob(canvas), formatLink({ file: path, page: pageNumber }, settingsRef.current.linkFormat, `${tab.title}, p. ${pageNumber}`));
        canvas.width = 0;
        toast(`Page ${pageNumber} copied as image`, "success");
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    },
  };

  // ------------------------------------------------------------ exports
  const exportAnnotations = async (kind: "json" | "md" | "pdf") => {
    const list = (ann?.getSnapshot() ?? []).filter((a) => a.type !== "redact");
    if (!list.length) return toast("There are no annotations to export yet.", "info");
    try {
      await ann?.flush();
      if (kind === "pdf") {
        const bytes = await currentBytes(path, docRef.current);
        const out = await flattenToPdf(bytes, docRef.current!, list, { smoothing: settingsRef.current.smoothing, pressure: settingsRef.current.pressure });
        const dest = await writeNewFile("Save flattened PDF", `${stem} (annotated).pdf`, out);
        if (dest) toast("Flattened PDF saved", "success", { label: "Open", run: () => openPaths([dest]) });
        return;
      }
      const title = docInfo?.title ?? stem;
      const text = kind === "json" ? exportJson(path, title, list) : exportMarkdown(path, title, list, settingsRef.current.linkFormat);
      const dest = await writeNewFile(kind === "json" ? "Export annotations as JSON" : "Export annotations as Markdown", `${stem} annotations.${kind}`, new TextEncoder().encode(text), kind);
      if (dest) toast(`Exported ${list.length} annotations`, "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const exportText = async () => {
    const pdf = docRef.current;
    if (!pdf) return;
    try {
      const parts: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const content = await (await pdf.getPage(i)).getTextContent();
        let line = "";
        for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
          line += item.str ?? "";
          if (item.hasEOL) line += "\n";
        }
        parts.push(`--- Page ${i} ---\n${line.trim()}`);
      }
      const text = parts.join("\n\n");
      if (!text.replace(/--- Page \d+ ---/g, "").trim()) toast("This document has no selectable text (it may be a scan).", "info");
      const dest = await writeNewFile("Save extracted text", `${stem}.txt`, new TextEncoder().encode(text), "txt");
      if (dest) toast("Text extracted", "success");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  // ------------------------------------------------------------ fill & sign
  const placeSignature = async (s: SignatureRow) => {
    const img = new Image();
    img.src = s.data;
    await img.decode().catch(() => undefined);
    const w = 150;
    const h = img.naturalWidth ? (w * img.naturalHeight) / img.naturalWidth : 50;
    setPlacement({ kind: "image", src: s.data, w, h, signature: true, label: s.name });
    setTool("place");
    placeHint("Click where the signature should go");
  };
  const placeStamp = async (kind: "check" | "cross" | "dot" | "date") => {
    if (kind === "date") {
      const text = new Date().toLocaleDateString();
      const fs = styleFor("text").width;
      setPlacement({ kind: "text", text, w: text.length * fs * 0.6 + 8, h: fs * 1.5 + 4, fontSize: fs, label: "Date" });
    } else {
      const src = await stampImage(kind, styleFor("pen").color);
      setPlacement({ kind: "image", src, w: 16, h: 16, label: kind });
    }
    setTool("place");
  };
  const placeText = (text: string) => {
    const fs = styleFor("text").width;
    setPlacement({ kind: "text", text, w: Math.min(300, text.length * fs * 0.58 + 10), h: fs * 1.5 + 4, fontSize: fs, label: text });
    setTool("place");
    placeHint("Click where the text should go");
  };

  // ------------------------------------------------------------ protect
  const redactionMarks = (annSnapshot ?? []).filter((a): a is MarkupAnnotation => a.type === "redact");
  const applyRedactionMarks = async () => {
    const pdf = docRef.current;
    if (!pdf || !redactionMarks.length) return;
    const pages = new Set(redactionMarks.map((m) => m.page)).size;
    const ok = await confirmDialog({
      title: `Apply ${redactionMarks.length} redaction${redactionMarks.length === 1 ? "" : "s"}?`,
      message: `VEYRA creates a new, redacted copy. On the ${pages} affected page${pages === 1 ? "" : "s"}, all original text and graphics are replaced by an image with the marked areas blacked out, so nothing underneath can be recovered or copied. Form data, embedded files and document metadata are removed. Bookmark titles of the outline are kept, so check them.`,
      confirmLabel: "Create redacted copy",
      danger: true,
    });
    if (!ok) return;
    try {
      setBusy(true);
      const bytes = await currentBytes(path, pdf);
      const out = await applyRedactions(bytes, pdf, redactionMarks);
      const dest = await writeNewFile("Save redacted copy", `${stem} (redacted).pdf`, out);
      if (dest) {
        toast("Redacted copy saved", "success", { label: "Open", run: () => openPaths([dest]) });
        const clear = await confirmDialog({ title: "Remove the redaction marks from this document?", message: "The original file was not changed.", confirmLabel: "Remove marks" });
        if (clear) ann?.commit({ remove: redactionMarks.map((m) => m.id) });
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const stripMeta = async () => {
    const ok = await confirmDialog({
      title: "Remove hidden metadata?",
      message: "Creates a copy without title, author, subject, keywords, creator software and XMP metadata. The page content is unchanged.",
      confirmLabel: "Create clean copy",
    });
    if (!ok) return;
    try {
      const out = await removeMetadata(await currentBytes(path, docRef.current));
      const dest = await writeNewFile("Save clean copy", `${stem} (clean).pdf`, out);
      if (dest) toast("Clean copy saved", "success", { label: "Open", run: () => openPaths([dest]) });
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  // ------------------------------------------------------------ reader API
  const toggleSidebar = useCallback((section?: SectionId) => {
    if (!section) {
      setLeftOpen((o) => !o);
      return;
    }
    const panels = settingsRef.current.panels;
    const side = panels.right.includes(section) ? "right" : "left";
    if (side === "left") setLeftOpen(true);
    else setRightOpen(true);
    if (panels.collapsed.includes(section)) updateSetting("panels", { ...panels, collapsed: panels.collapsed.filter((c) => c !== section) });
  }, []);

  const undo = () => {
    if (modeRef.current === "organize" && editSteps.length) void undoPageEdit();
    else if (!ann?.undo() && editSteps.length) void undoPageEdit();
  };
  const redo = () => ann?.redo();

  const deleteSelection = () => {
    if (!ann || !selectionRef.current.length) return;
    ann.commit({ remove: selectionRef.current });
    setSelection([]);
  };

  const api = useMemo<ReaderApi>(
    () => ({
      kind: "pdf",
      path: () => path,
      pagesCount: () => viewerRef.current?.pagesCount ?? 0,
      currentPage: () => viewerRef.current?.currentPageNumber ?? 1,
      goToPage,
      nextPage: () => viewerRef.current?.nextPage(),
      previousPage: () => viewerRef.current?.previousPage(),
      zoomIn: () => viewerRef.current?.increaseScale(),
      zoomOut: () => viewerRef.current?.decreaseScale(),
      setZoom,
      setLayout,
      rotate: rotateView,
      openFind: () => openFind(),
      findAgain: (previous) => {
        setFindOptions((o) => {
          if (o.query) runFind(o, "again", previous);
          else openFind();
          return o;
        });
      },
      toggleSidebar,
      toggleRightPanel: () => setRightOpen((o) => !o),
      addBookmark,
      back: () => travel("back"),
      forward: () => travel("forward"),
      startPresentation: () => useApp.setState({ presentation: true }),
      setPageTone: (tone: PageTone) => updateSetting("pageTone", tone),
      focusPageInput: () => {
        pageInputRef.current?.focus();
        pageInputRef.current?.select();
      },
      setMode,
      undo: () => undoRef.current(),
      redo: () => redoRef.current(),
      hasSelection: () => selectionRef.current.length > 0,
      deleteSelection: () => deleteRef.current(),
      duplicateSelection: () => {
        const a = annRef.current;
        if (!a) return;
        const sel = selectionRef.current.map((id) => a.get(id)).filter((x): x is Annotation => !!x && !isMarkup(x));
        if (!sel.length) return;
        const copies = sel.map((x) => ({ ...translate(x, 12, 12), id: newId(), created: Date.now(), updated: Date.now() }));
        a.commit({ add: copies });
        setSelection(copies.map((c) => c.id));
      },
      selectAllOnPage: () => {
        const a = annRef.current;
        if (a) setSelection(a.onPage(viewerRef.current?.currentPageNumber ?? 1).map((x) => x.id));
      },
      save,
      saveAs,
      reveal: (t) => void reveal(t),
      copyPageLink: () => copyLink({ page: viewerRef.current?.currentPageNumber ?? 1 }),
      scrollElement: () => containerRef.current,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path, goToPage, setZoom, setLayout, rotateView, openFind, runFind, toggleSidebar, addBookmark, setMode, save, saveAs, reveal, copyLink],
  );
  const undoRef = useRef(undo);
  const redoRef = useRef(redo);
  const deleteRef = useRef(deleteSelection);
  const annRef = useRef(ann);
  undoRef.current = undo;
  redoRef.current = redo;
  deleteRef.current = deleteSelection;
  annRef.current = ann;
  useEffect(() => readerRegistry.register(tab.id, api), [tab.id, api]);

  // ------------------------------------------------------------ presentation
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

  // ------------------------------------------------------------ contextual keys
  useEffect(() => {
    if (!focused || !visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || !viewerRef.current || e.defaultPrevented) return;
      const viewer = viewerRef.current;
      const typing = isTypingTarget(e.target);
      const key = e.key;
      const pageMode = presentation || layoutRef.current === "single";
      const handled = (() => {
        if (key === "Escape") {
          if (placement) return setPlacement(null), setTool("select"), true;
          if (snip) return setSnip(null), true;
          if (noteEditor) return setNoteEditor(null), true;
          if (editingId) return false;
          if (selectionRef.current.length) return setSelection([]), true;
          if (useApp.getState().tool !== "select") return setTool("select"), true;
          if (presentation) return useApp.setState({ presentation: false }), true;
          if (findOpen) return closeFind(), true;
          if (useApp.getState().focusMode) return useApp.setState({ focusMode: false }), true;
          return false;
        }
        if (typing || e.ctrlKey || e.metaKey || e.altKey) return false;
        if ((key === "Delete" || key === "Backspace") && selectionRef.current.length) return deleteSelection(), true;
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
  }, [focused, visible, modalOpen, presentation, findOpen, placement, snip, noteEditor, editingId]);

  useEffect(() => {
    if (visible) requestAnimationFrame(() => viewerRef.current?.update());
  }, [visible]);

  // Leaving a drawing tool or mode clears transient state.
  const tool = useApp((s) => s.tool);
  useEffect(() => {
    if (tool !== "place") setPlacement(null);
    if (tool !== "snip") setSnip(null);
  }, [tool]);

  // ------------------------------------------------------------ render
  const chromeHidden = presentation || focusMode;
  const progress = pagesCount ? page / pagesCount : 0;

  const ctxValue: ReaderContextValue | null =
    doc && ready && ann && containerRef.current && mainRef.current
      ? {
          tabId: tab.id,
          path,
          title: tab.title,
          doc,
          viewer: ready.viewer,
          link: ready.link,
          bus: ready.bus,
          container: containerRef.current,
          main: mainRef.current,
          ann,
          rotation,
          focused,
          selection,
          setSelection,
          editingId,
          setEditingId,
          noteEditor,
          setNoteEditor,
          snip,
          setSnip,
          flash,
          placement,
          setPlacement,
          pointer,
          selectionVersion,
          bumpSelectionVersion: () => setSelectionVersion((v) => v + 1),
          copyAnnotations,
          linkFor,
          copyLink,
        }
      : null;

  const pageMenuItems = (pageNumber: number): MenuEntry[] => {
    const pages = selectedPages.length ? selectedPages : [pageNumber];
    const label = pages.length > 1 ? `${pages.length} pages` : `page ${pageNumber}`;
    return [
      { heading: label[0].toUpperCase() + label.slice(1) },
      { label: "Rotate right", icon: <RotateCw size={15} />, onSelect: () => pageOps.rotate(pages, 90) },
      { label: "Rotate left", icon: <RotateCcw size={15} />, onSelect: () => pageOps.rotate(pages, -90) },
      { label: "Duplicate", icon: <CopyPlus size={15} />, onSelect: () => pageOps.duplicate(pages) },
      { label: "Extract to new PDF…", icon: <FileDown size={15} />, onSelect: () => pageOps.extract(pages) },
      { label: "Delete", icon: <Trash2 size={15} />, danger: true, disabled: pages.length >= pagesCount, onSelect: () => pageOps.remove(pages) },
      "divider",
      { heading: "Insert page after" },
      ...(Object.keys(TEMPLATE_LABELS) as Template[]).map((t) => ({ label: TEMPLATE_LABELS[t], icon: <FilePlus2 size={15} />, onSelect: () => pageOps.insertTemplate(Math.max(...pages), t) })),
      "divider",
      { label: "Copy page as image", icon: <Copy size={15} />, onSelect: () => pageOps.copyImage(pageNumber) },
      { label: "Copy link to page", icon: <Link2 size={15} />, onSelect: () => copyLink({ page: pageNumber }) },
      {
        label: "Send page to canvas",
        icon: <Send size={15} />,
        onSelect: async () => {
          const vp = (await doc!.getPage(pageNumber)).getViewport({ scale: 1 });
          sendToCanvas({ kind: "page", w: 240, h: (240 * vp.height) / vp.width + 30, ref: { file: path, page: pageNumber }, title: `${tab.title}, p. ${pageNumber}` });
        },
      },
      { label: "Organize pages…", icon: <LayoutGrid size={15} />, onSelect: () => setMode("organize") },
    ];
  };

  const sections: Record<SectionId, SectionDef> | null = doc
    ? {
        thumbnails: {
          id: "thumbnails",
          title: "Pages",
          icon: <LayoutPanelLeft size={14} />,
          grow: 2,
          node: (
            <Thumbnails
              doc={doc}
              currentPage={page}
              rotation={rotation}
              onSelect={goToPage}
              selected={selectedPages}
              onSelectPages={setSelectedPages}
              onContext={(p, x, y) => setPageMenu({ page: p, x, y })}
            />
          ),
        },
        outline: {
          id: "outline",
          title: "Outline",
          icon: <ListTree size={14} />,
          node: <Outline doc={doc} onNavigate={(dest) => linkRef.current?.goToDestination(dest as string)} onExternal={openExternalLink} />,
        },
        bookmarks: {
          id: "bookmarks",
          title: "Bookmarks",
          icon: <Bookmark size={14} />,
          node: <Bookmarks bookmarks={bookmarks} currentPage={page} onSelect={goToPage} onAdd={addBookmark} onRename={renameBookmark} onDelete={deleteBookmark} />,
        },
        annotations: {
          id: "annotations",
          title: "Annotations",
          icon: <PenTool size={14} />,
          grow: 1.5,
          node: ctxValue ? (
            <AnnotationsPanel
              onGo={(a) => {
                void reveal({ page: a.page, rect: bbox(a) });
                setSelection([a.id]);
              }}
              onExport={exportAnnotations}
            />
          ) : null,
        },
        info: {
          id: "info",
          title: "Document information",
          icon: <Info size={14} />,
          node: <InfoPanel path={path} info={docInfo} file={fileInfo} pagesCount={pagesCount} currentPage={page} formFields={formFields} />,
        },
      }
    : null;

  const reader = (
    <div className={cx("flex h-full min-h-0 flex-col", presentation && "veyra-presentation")} data-page-tone={settings.pageTone}>
      {!chromeHidden && (
        <>
          <MainToolbar
            mode={mode}
            onMode={(m) => setMode(m === mode && m !== "read" ? "read" : m)}
            page={page}
            pagesCount={pagesCount}
            pageInput={pageInput}
            onPageInput={setPageInput}
            onPageSubmit={() => {
              const n = parseInt(pageInput, 10);
              if (Number.isFinite(n)) goToPage(n);
              else setPageInput(String(page));
              containerRef.current?.focus({ preventScroll: true });
            }}
            pageInputRef={pageInputRef}
            scale={scale}
            preset={preset}
            layout={layout}
            leftOpen={leftOpen}
            rightOpen={rightOpen}
            findOpen={findOpen}
            canBack={historyDepth.back > 0}
            canForward={historyDepth.forward > 0}
            dirty={dirty}
            progress={progress}
            actions={{
              toggleLeft: () => setLeftOpen((o) => !o),
              toggleRight: () => setRightOpen((o) => !o),
              back: () => travel("back"),
              forward: () => travel("forward"),
              prev: () => viewerRef.current?.previousPage(),
              next: () => viewerRef.current?.nextPage(),
              zoomIn: () => viewerRef.current?.increaseScale(),
              zoomOut: () => viewerRef.current?.decreaseScale(),
              setZoom,
              customZoom: async () => {
                const value = await promptDialog({ title: "Custom zoom", message: "Enter a zoom level between 10% and 1000%.", defaultValue: String(Math.round(scale * 100)), confirmLabel: "Apply" });
                if (value === null) return;
                const pct = parseFloat(value.replace("%", ""));
                if (!Number.isFinite(pct) || pct < 10 || pct > 1000) return toast("Enter a number between 10 and 1000.", "error");
                setZoom(String(pct / 100));
              },
              setLayout,
              rotate: rotateView,
              find: () => (findOpen ? closeFind() : openFind()),
              bookmark: addBookmark,
              save: () => void save(),
              saveAs: () => void saveAs(),
              present: () => useApp.setState({ presentation: true }),
              fullscreen: () => toggleFullscreen(),
              focusMode: () => useApp.setState({ focusMode: true }),
              copyPageLink: () => copyLink({ page }),
              reveal: () => revealInExplorer(path),
              close: () => closeTab(tab.id),
            }}
          />
          {mode === "annotate" && (
            <AnnotateBar canUndo={!!ann?.canUndo() || editSteps.length > 0} canRedo={!!ann?.canRedo()} onUndo={undo} onRedo={redo} onExport={exportAnnotations} />
          )}
          {mode === "fill" && (
            <FillBar
              formFields={formFields}
              signatures={signatures}
              onSignature={placeSignature}
              onNewSignature={() => setSigDialog(true)}
              onStamp={placeStamp}
              onText={placeText}
              onAutoFill={async () => {
                if (!doc || !containerRef.current) return;
                const p = settings.profile;
                if (!Object.values(p).some((v) => v.trim())) {
                  toast("Add your details in Settings → Fill & Sign first.", "info", { label: "Open", run: () => useApp.setState({ settingsOpen: true, settingsSection: "fill" }) });
                  return;
                }
                const n = await autoFillForm(doc, containerRef.current, p);
                toast(n ? `Filled ${n} field${n === 1 ? "" : "s"} from your profile` : "No empty fields matched your profile", n ? "success" : "info");
              }}
              onResetForm={async () => {
                const ok = await confirmDialog({ title: "Reset the form?", message: "Unsaved field values are cleared.", confirmLabel: "Reset", danger: true });
                if (ok) reloadSession(path);
              }}
            />
          )}
          {mode === "protect" && (
            <ProtectBar
              marks={redactionMarks.length}
              onRedactSelection={() => {
                if (!ctxValue) return;
                const made = createMarkupFromSelection(ctxValue, "redact");
                if (!made.length) toast("Select text first, or use the box tool to mark an area.", "info");
              }}
              onApply={applyRedactionMarks}
              onClearMarks={() => ann?.commit({ remove: redactionMarks.map((m) => m.id) })}
              onStripMetadata={stripMeta}
            />
          )}
          {mode === "convert" && (
            <ConvertBar
              onImages={() => setImagesDialog(true)}
              onText={exportText}
              onExport={exportAnnotations}
              onCopyPage={() => pageOps.copyImage(page)}
              onAppend={() => pageOps.insertFile(pagesCount)}
            />
          )}
        </>
      )}

      <div className="flex min-h-0 flex-1">
        {!chromeHidden && leftOpen && sections && <SidebarHost side="left" sections={sections} onClose={() => setLeftOpen(false)} />}

        <main ref={mainRef} className="relative min-w-0 flex-1" aria-label={tab.title} onPointerDownCapture={() => focusPane(paneOf(tab.id))}>
          <div
            ref={containerRef}
            className={cx("veyra-viewer-container", settings.highlightFields && "veyra-hl-fields", tool === "place" && "cursor-copy")}
            tabIndex={0}
          >
            <div ref={viewerElRef} className="pdfViewer" />
          </div>

          {ctxValue && (
            <>
              <PageOverlays />
              <TextSelectionBar />
              <AnnotationSelectionBar />
              <SnipBar />
              <NotePopover />
            </>
          )}

          {placement && (
            <div className="glass anim-pop absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-elevated py-1 pl-3 pr-1 text-[12.5px] shadow-[var(--shadow)]">
              Click on the page to place “{placement.label}”
              <IconButton size="sm" label="Cancel (Esc)" onClick={() => { setPlacement(null); setTool("select"); }}>
                <X size={14} />
              </IconButton>
            </div>
          )}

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

          {mode === "organize" && doc && (
            <OrganizeView
              doc={doc}
              ops={pageOps}
              busy={busy}
              onOpenPage={(p) => {
                setModeState("read");
                requestAnimationFrame(() => goToPage(p));
              }}
              onClose={() => setModeState("read")}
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
                  <button type="button" onClick={() => closeTab(tab.id, true)} className="h-8 rounded-md px-3 text-[13px] text-muted hover:bg-hover">
                    Close
                  </button>
                  <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="h-8 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-fg">
                    Try again
                  </button>
                </div>
              </div>
            </div>
          )}
          {busy && mode !== "organize" && (
            <div className="glass absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full border border-border bg-elevated px-3 py-1.5 text-[12px] text-muted shadow-[var(--shadow)]">
              Working…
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
                <IconButton size="sm" label="Exit (Esc)" onClick={() => useApp.setState({ presentation: false, focusMode: false })}>
                  <X size={15} />
                </IconButton>
              </div>
            </div>
          )}
        </main>

        {!chromeHidden && rightOpen && sections && <SidebarHost side="right" sections={sections} onClose={() => setRightOpen(false)} />}
      </div>

      {pageMenu && <MenuPopup point={{ x: pageMenu.x, y: pageMenu.y }} items={pageMenuItems(pageMenu.page)} onClose={() => setPageMenu(null)} />}
      {sigDialog && (
        <SignatureDialog
          onClose={() => setSigDialog(false)}
          onCreated={(s) => {
            setSignatures((list) => [s, ...list]);
            void placeSignature(s);
          }}
        />
      )}
      {imagesDialog && doc && <PagesToImagesDialog doc={doc} path={path} current={page} ann={ann} onClose={() => setImagesDialog(false)} />}
    </div>
  );

  // The provider is always rendered so the viewer's DOM is never re-created.
  return <ReaderContext.Provider value={ctxValue}>{reader}</ReaderContext.Provider>;
}

function paneOf(tabId: string): "primary" | "secondary" {
  const { split } = useApp.getState();
  return split && split.secondaryId === tabId ? "secondary" : "primary";
}

function PagesToImagesDialog({
  doc,
  path,
  current,
  ann,
  onClose,
}: {
  doc: PDFDocumentProxy;
  path: string;
  current: number;
  ann: AnnotationDoc | null;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<"png" | "jpg">("png");
  const [dpi, setDpi] = useState("150");
  const [range, setRange] = useState<"all" | "current" | "custom">("all");
  const [custom, setCustom] = useState("");
  const [withAnns, setWithAnns] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);

  const parseRange = (): number[] => {
    if (range === "current") return [current];
    if (range === "all") return Array.from({ length: doc.numPages }, (_, i) => i + 1);
    const out = new Set<number>();
    for (const part of custom.split(",")) {
      const [a, b] = part.split("-").map((x) => parseInt(x.trim(), 10));
      if (!Number.isFinite(a)) continue;
      for (let p = a; p <= (Number.isFinite(b) ? b : a); p++) if (p >= 1 && p <= doc.numPages) out.add(p);
    }
    return [...out].sort((x, y) => x - y);
  };

  const run = async () => {
    const pages = parseRange();
    if (!pages.length) return toast("Choose at least one page.", "error");
    const folder = await openDialog({ directory: true, title: "Choose a folder for the images" });
    if (!folder || Array.isArray(folder)) return;
    const sep = folder.includes("\\") ? "\\" : "/";
    const stem = stripExtension(baseName(path));
    const scale = Number(dpi) / 72;
    try {
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        setProgress(`Page ${i + 1} of ${pages.length}…`);
        const canvas = await renderRegion(doc, p, null, scale);
        if (withAnns) {
          const anns = (ann?.onPage(p) ?? []).filter((a) => a.type !== "redact");
          if (anns.length) {
            const vp = (await doc.getPage(p)).getViewport({ scale: 1 });
            const layer = await svgToCanvas(annotationsSvg(anns, { x: 0, y: 0, w: vp.width, h: vp.height }, scale), canvas.width, canvas.height);
            canvas.getContext("2d")!.drawImage(layer, 0, 0);
          }
        }
        const blob = await canvasToBlob(canvas, format === "png" ? "image/png" : "image/jpeg", 0.92);
        canvas.width = 0;
        await backend.writeFile(`${folder}${sep}${stem}-p${String(p).padStart(3, "0")}.${format}`, new Uint8Array(await blob.arrayBuffer()));
      }
      toast(`Saved ${pages.length} image${pages.length === 1 ? "" : "s"}`, "success");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setProgress(null);
    }
  };

  return (
    <Modal
      title="Export pages as images"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!!progress} onClick={run}>
            {progress ?? "Choose folder and export"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[110px_1fr] items-center gap-3 text-[13px]">
        <span className="text-muted">Format</span>
        <Segmented label="Format" value={format} onChange={setFormat} options={[{ value: "png", label: "PNG" }, { value: "jpg", label: "JPEG" }]} />
        <span className="text-muted">Resolution</span>
        <Segmented label="Resolution" value={dpi} onChange={setDpi} options={[{ value: "96", label: "96 dpi" }, { value: "150", label: "150 dpi" }, { value: "300", label: "300 dpi" }]} />
        <span className="text-muted">Pages</span>
        <Segmented label="Pages" value={range} onChange={setRange} options={[{ value: "all", label: "All" }, { value: "current", label: `Page ${current}` }, { value: "custom", label: "Custom" }]} />
        {range === "custom" && (
          <>
            <span />
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 1-3, 7, 10-12" className="h-8 rounded-md border border-border bg-surface px-2.5 text-[13px] outline-none focus:border-accent" />
          </>
        )}
        <span className="text-muted">Annotations</span>
        <label className="flex items-center gap-2 text-text">
          <input type="checkbox" checked={withAnns} onChange={(e) => setWithAnns(e.target.checked)} /> Include annotations
        </label>
      </div>
    </Modal>
  );
}
