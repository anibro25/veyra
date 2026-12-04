// In-memory working copies of documents with unsaved page or form changes.
import { backend } from "./backend";
import type { PDFDocumentProxy } from "./pdf";
import { setDirty } from "../store/app";

interface Session {
  bytes: Uint8Array | null;
  version: number;
  password?: string;
  encrypted?: boolean;
}

const sessions = new Map<string, Session>();
const listeners = new Map<string, Set<() => void>>();

const key = (path: string) => path.toLowerCase();

export function session(path: string): Session {
  let s = sessions.get(key(path));
  if (!s) {
    s = { bytes: null, version: 0 };
    sessions.set(key(path), s);
  }
  return s;
}

export function subscribeSession(path: string, fn: () => void) {
  const k = key(path);
  if (!listeners.has(k)) listeners.set(k, new Set());
  listeners.get(k)!.add(fn);
  return () => listeners.get(k)?.delete(fn);
}

function emit(path: string) {
  listeners.get(key(path))?.forEach((fn) => fn());
}

/** Replaces the working copy (after a page operation) and reloads every view of it. */
export function setWorkingBytes(path: string, bytes: Uint8Array) {
  const s = session(path);
  s.bytes = bytes;
  s.version++;
  setDirty(path, true);
  emit(path);
}

/** Drops the working copy, e.g. after saving or discarding. */
export function resetSession(path: string, reload = false) {
  const s = session(path);
  s.bytes = null;
  if (reload) {
    s.version++;
    emit(path);
  }
  setDirty(path, false);
}

export function rememberPassword(path: string, password: string | undefined) {
  const s = session(path);
  s.password = password;
  s.encrypted = !!password;
}

/** Bytes that include every unsaved change: page edits plus filled-in form values. */
export async function currentBytes(path: string, doc: PDFDocumentProxy | null): Promise<Uint8Array> {
  if (doc && doc.annotationStorage.size > 0) {
    return await doc.saveDocument();
  }
  const s = session(path);
  if (s.bytes) return s.bytes.slice();
  return new Uint8Array(await backend.readFile(path));
}

/** Reloads every view from the current working copy (e.g. to reset form fields). */
export function reloadSession(path: string) {
  const s = session(path);
  s.version++;
  if (!s.bytes) setDirty(path, false);
  emit(path);
}

/** Restores a previous working copy (undo of a page edit). `null` means the file on disk. */
export function restoreWorkingBytes(path: string, bytes: Uint8Array | null, dirty: boolean) {
  const s = session(path);
  s.bytes = bytes;
  s.version++;
  setDirty(path, dirty);
  emit(path);
}
