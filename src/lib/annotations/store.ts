// Per-document annotation layer with undo/redo and batched, debounced persistence.
// Readers showing the same file (e.g. split view) share one instance.
import { backend, errorMessage } from "../backend";
import { toast } from "../../store/app";
import type { Annotation } from "./model";

interface Change {
  id: string;
  before: Annotation | null;
  after: Annotation | null;
}

export class AnnotationDoc {
  private items = new Map<string, Annotation>();
  private snapshot: Annotation[] = [];
  private byPageCache = new Map<number, Annotation[]>();
  private undoStack: Change[][] = [];
  private redoStack: Change[][] = [];
  private listeners = new Set<() => void>();
  private upserts = new Map<string, Annotation>();
  private deletes = new Set<string>();
  private timer: number | undefined;
  loaded = false;

  constructor(public path: string) {}

  async load() {
    try {
      const rows = await backend.listAnnotations(this.path);
      for (const raw of rows) {
        try {
          const a = JSON.parse(raw) as Annotation;
          if (a && a.id && a.type) this.items.set(a.id, a);
        } catch {
          /* skip damaged rows */
        }
      }
    } catch (e) {
      toast(`Annotations could not be loaded: ${errorMessage(e)}`, "error");
    }
    this.loaded = true;
    this.emit();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getSnapshot = () => this.snapshot;

  get(id: string) {
    return this.items.get(id);
  }

  onPage(page: number): Annotation[] {
    let list = this.byPageCache.get(page);
    if (!list) {
      list = this.snapshot.filter((a) => a.page === page);
      this.byPageCache.set(page, list);
    }
    return list;
  }

  private emit() {
    this.snapshot = [...this.items.values()].sort((a, b) => a.page - b.page || a.created - b.created);
    this.byPageCache.clear();
    this.listeners.forEach((fn) => fn());
  }

  private applyChanges(changes: Change[], direction: "after" | "before") {
    for (const c of changes) {
      const value = c[direction];
      if (value) {
        this.items.set(c.id, value);
        this.upserts.set(c.id, value);
        this.deletes.delete(c.id);
      } else {
        this.items.delete(c.id);
        this.upserts.delete(c.id);
        this.deletes.add(c.id);
      }
    }
    this.emit();
    this.scheduleSave();
  }

  /** Adds, updates and removes annotations as one undoable step. */
  commit(opts: { add?: Annotation[]; update?: Annotation[]; remove?: string[] }, record = true) {
    const changes: Change[] = [];
    for (const a of opts.add ?? []) changes.push({ id: a.id, before: null, after: a });
    for (const a of opts.update ?? []) changes.push({ id: a.id, before: this.items.get(a.id) ?? null, after: a });
    for (const id of opts.remove ?? []) {
      const before = this.items.get(id);
      if (before) changes.push({ id, before, after: null });
    }
    if (!changes.length) return;
    this.applyChanges(changes, "after");
    if (record) {
      this.undoStack.push(changes);
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return false;
    this.applyChanges([...step].reverse(), "before");
    this.redoStack.push(step);
    return true;
  }

  redo() {
    const step = this.redoStack.pop();
    if (!step) return false;
    this.applyChanges(step, "after");
    this.undoStack.push(step);
    return true;
  }

  canUndo = () => this.undoStack.length > 0;
  canRedo = () => this.redoStack.length > 0;

  /** Rewrites every annotation (page moves, rotations). Clears undo history. */
  remap(fn: (a: Annotation) => Annotation | null) {
    const changes: Change[] = [];
    for (const a of this.items.values()) {
      const next = fn(a);
      if (next !== a) changes.push({ id: a.id, before: a, after: next });
    }
    this.undoStack = [];
    this.redoStack = [];
    if (changes.length) this.applyChanges(changes, "after");
  }

  /** Replaces the whole layer (used to undo page edits). Clears undo history. */
  replaceAll(list: Annotation[]) {
    const changes: Change[] = [];
    const keep = new Set(list.map((a) => a.id));
    for (const a of this.items.values()) if (!keep.has(a.id)) changes.push({ id: a.id, before: a, after: null });
    for (const a of list) if (this.items.get(a.id) !== a) changes.push({ id: a.id, before: this.items.get(a.id) ?? null, after: a });
    this.undoStack = [];
    this.redoStack = [];
    if (changes.length) this.applyChanges(changes, "after");
  }

  private scheduleSave() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 400);
  }

  async flush() {
    window.clearTimeout(this.timer);
    if (!this.upserts.size && !this.deletes.size) return;
    const upserts = [...this.upserts.values()].map((a) => ({
      id: a.id,
      page: a.page,
      kind: a.type,
      data: JSON.stringify(a),
    }));
    const deletes = [...this.deletes];
    this.upserts.clear();
    this.deletes.clear();
    try {
      await backend.saveAnnotations(this.path, upserts, deletes);
    } catch (e) {
      // Put the changes back so the next attempt includes them.
      for (const u of upserts) if (!this.upserts.has(u.id)) this.upserts.set(u.id, JSON.parse(u.data));
      for (const d of deletes) this.deletes.add(d);
      toast(`Annotations could not be saved: ${errorMessage(e)}`, "error");
    }
  }
}

const docs = new Map<string, { doc: AnnotationDoc; refs: number }>();

export function acquireAnnotations(path: string): AnnotationDoc {
  const key = path.toLowerCase();
  let entry = docs.get(key);
  if (!entry) {
    entry = { doc: new AnnotationDoc(path), refs: 0 };
    docs.set(key, entry);
    void entry.doc.load();
  }
  entry.refs++;
  return entry.doc;
}

export function releaseAnnotations(path: string) {
  const key = path.toLowerCase();
  const entry = docs.get(key);
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    void entry.doc.flush();
    docs.delete(key);
  }
}

export function peekAnnotations(path: string): AnnotationDoc | undefined {
  return docs.get(path.toLowerCase())?.doc;
}

export async function flushAllAnnotations() {
  await Promise.all([...docs.values()].map((e) => e.doc.flush()));
}
