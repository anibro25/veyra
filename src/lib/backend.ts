// Typed wrappers around the Rust commands. Every call stays on this computer.
import { invoke } from "@tauri-apps/api/core";
import type { BookmarkRow, DocumentRow } from "./types";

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
