import { createContext, useContext } from "react";
import type { EventBus, PDFLinkService, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import type { PDFDocumentProxy } from "../../lib/pdf";
import type { AnnotationDoc } from "../../lib/annotations/store";
import type { Annotation } from "../../lib/annotations/model";
import type { Rect, LinkTarget } from "../../lib/links";

export interface SnipResult {
  page: number;
  rect: Rect;
}

export interface NoteEditorState {
  id: string;
  /** Edit the comment of a markup/shape instead of a sticky note's own text. */
  field: "text" | "note";
}

export interface Placement {
  kind: "image" | "text";
  src?: string;
  text?: string;
  w: number;
  h: number;
  signature?: boolean;
  fontSize?: number;
  label: string;
}

export interface ReaderContextValue {
  tabId: string;
  path: string;
  title: string;
  doc: PDFDocumentProxy;
  viewer: PDFViewer;
  link: PDFLinkService;
  bus: EventBus;
  container: HTMLDivElement;
  main: HTMLElement;
  ann: AnnotationDoc;
  rotation: number;
  focused: boolean;
  selection: string[];
  setSelection: (ids: string[]) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  noteEditor: NoteEditorState | null;
  setNoteEditor: (s: NoteEditorState | null) => void;
  snip: SnipResult | null;
  setSnip: (s: SnipResult | null) => void;
  flash: { page: number; rect: Rect; key: number } | null;
  placement: Placement | null;
  setPlacement: (p: Placement | null) => void;
  /** Last pointer position over a page, used as the paste location. */
  pointer: { current: { page: number; x: number; y: number } | null };
  selectionVersion: number;
  bumpSelectionVersion: () => void;
  copyAnnotations: (anns: Annotation[], cut: boolean) => Promise<void>;
  linkFor: (target: Omit<LinkTarget, "file">) => string;
  copyLink: (target: Omit<LinkTarget, "file">) => void;
}

export const ReaderContext = createContext<ReaderContextValue | null>(null);

export function useReader(): ReaderContextValue {
  const ctx = useContext(ReaderContext);
  if (!ctx) throw new Error("useReader outside a reader");
  return ctx;
}
