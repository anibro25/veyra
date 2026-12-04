// Typed wrappers around the Rust commands. Every call stays on this computer.
import { invoke } from "@tauri-apps/api/core";
import type { Backlink, BookmarkRow, CanvasMeta, DocumentRow, SignatureRow } from "./types";

export interface FileInfo {
  exists: boolean;
  size: number;
  modified: number | null;
}

export const backend = {
  readFile: (path: string) => invoke<ArrayBuffer>("read_file", { path }),
  fileInfo: (path: string) => invoke<FileInfo>("file_info", { path }),
  listPdfsInFolder: (path: string, recursive: boolean) =>
    invoke<string[]>("list_pdfs_in_folder", { path, recursive }),
  takeLaunchFiles: () => invoke<string[]>("take_launch_files"),
  appDataDir: () => invoke<string>("app_data_dir"),

  getSettings: () => invoke<Record<string, string>>("get_settings"),
  setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),

  recordOpen: (path: string, kind: string, title: string | null, pageCount: number | null) =>
    invoke<DocumentRow>("record_open", { path, kind, title, pageCount }),
  getDocument: (path: string) => invoke<DocumentRow | null>("get_document", { path }),
  listDocuments: (limit: number) => invoke<DocumentRow[]>("list_documents", { limit }),
  updateViewState: (path: string, viewState: string, progress: number) =>
    invoke<void>("update_view_state", { path, viewState, progress }),
  setDocumentFlags: (path: string, flags: { pinned?: boolean; favourite?: boolean }) =>
    invoke<void>("set_document_flags", {
      path,
      pinned: flags.pinned ?? null,
      favourite: flags.favourite ?? null,
    }),
  setThumbnail: (path: string, thumbnail: string) =>
    invoke<void>("set_thumbnail", { path, thumbnail }),
  forgetDocument: (path: string) => invoke<void>("forget_document", { path }),
  clearHistory: () => invoke<void>("clear_history"),

  listBookmarks: (path: string) => invoke<BookmarkRow[]>("list_bookmarks", { path }),
  addBookmark: (path: string, page: number, label: string) =>
    invoke<BookmarkRow>("add_bookmark", { path, page, label }),
  renameBookmark: (id: number, label: string) => invoke<void>("rename_bookmark", { id, label }),
  deleteBookmark: (id: number) => invoke<void>("delete_bookmark", { id }),
  moveBookmark: (id: number, page: number) => invoke<void>("move_bookmark", { id, page }),

  listAnnotations: (path: string) => invoke<string[]>("list_annotations", { path }),
  saveAnnotations: (
    path: string,
    upserts: Array<{ id: string; page: number; kind: string; data: string }>,
    deletes: string[],
  ) => invoke<void>("save_annotations", { path, upserts, deletes }),
  copyDocumentLayer: (from: string, to: string) => invoke<void>("copy_document_layer", { from, to }),
  findBacklinks: (needle: string) => invoke<Backlink[]>("find_backlinks", { needle }),

  listCanvases: () => invoke<CanvasMeta[]>("list_canvases"),
  getCanvas: (id: string) => invoke<string | null>("get_canvas", { id }),
  saveCanvas: (id: string, name: string, data: string) => invoke<void>("save_canvas", { id, name, data }),
  deleteCanvas: (id: string) => invoke<void>("delete_canvas", { id }),

  listSignatures: () => invoke<SignatureRow[]>("list_signatures"),
  addSignature: (id: string, name: string, data: string) => invoke<void>("add_signature", { id, name, data }),
  deleteSignature: (id: string) => invoke<void>("delete_signature", { id }),

  /** Writes bytes atomically. Returns the backup path when one was made. */
  writeFile: (path: string, bytes: Uint8Array, backup = false) =>
    invoke<string | null>("write_file", bytes, {
      headers: { "x-path": encodeURIComponent(path), "x-backup": backup ? "1" : "0" },
    }),
  importWallpaper: (path: string) => invoke<string>("import_wallpaper", { path }),
  platform: () => invoke<string>("platform"),
  backupsDir: () => invoke<string>("backups_dir"),
  linkProtocolStatus: () => invoke<boolean>("link_protocol_status"),
  setLinkProtocol: (enable: boolean) => invoke<void>("set_link_protocol", { enable }),

  saveSession: (state: string) => invoke<void>("save_session", { state }),
  loadSession: () => invoke<string | null>("load_session"),
  backupDatabase: (dest: string) => invoke<void>("backup_database", { dest }),

  applyMica: (dark: boolean) => invoke<boolean>("apply_mica", { dark }),
  openWithStatus: () => invoke<boolean>("open_with_status"),
  setOpenWith: (enable: boolean) => invoke<void>("set_open_with", { enable }),
};

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
