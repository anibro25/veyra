// User-level actions shared by the home screen, menus and command palette.
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backend, errorMessage } from "./backend";
import { baseName } from "./format";
import { confirmDialog, openPaths, toast, useApp } from "../store/app";

export async function openDocumentsDialog() {
  const picked = await open({
    multiple: true,
    directory: false,
    title: "Open documents",
    filters: [{ name: "PDF documents", extensions: ["pdf"] }],
  });
  if (!picked) return;
  await openPaths(Array.isArray(picked) ? picked : [picked]);
}

export interface FolderListing {
  path: string;
  files: string[];
}

export async function pickFolder(): Promise<FolderListing | null> {
  const picked = await open({ directory: true, multiple: false, title: "Open folder" });
  if (!picked || Array.isArray(picked)) return null;
  return scanFolder(picked);
}

export async function scanFolder(path: string): Promise<FolderListing | null> {
  try {
    const files = await backend.listPdfsInFolder(path, true);
    if (!files.length) {
      toast(`No PDF files found in “${baseName(path)}”.`);
      return null;
    }
    return { path, files };
  } catch (e) {
    toast(errorMessage(e), "error");
    return null;
  }
}

export async function revealInExplorer(path: string) {
  try {
    await revealItemInDir(path);
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

export async function copyText(text: string, what = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast(what, "success");
  } catch {
    toast("Could not copy to the clipboard.", "error");
  }
}

/** Opens a link from a document in the default browser, after explicit confirmation. */
export async function openExternalLink(href: string) {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    toast("This link is not a valid web address.", "error");
    return;
  }
  if (!["http:", "https:", "mailto:"].includes(url.protocol)) {
    toast(`Links of type “${url.protocol}” are blocked for your safety.`, "error");
    return;
  }
  if (useApp.getState().settings.confirmExternalLinks) {
    const ok = await confirmDialog({
      title: url.protocol === "mailto:" ? "Open email app?" : "Open external link?",
      message:
        url.protocol === "mailto:"
          ? "This document wants to open your email app."
          : "This link leaves VEYRA and opens in your web browser, which will connect to the internet.",
      detail: url.href,
      confirmLabel: "Open link",
    });
    if (!ok) return;
  }
  try {
    await openUrl(url.href);
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

export async function setFullscreen(on: boolean) {
  try {
    await getCurrentWindow().setFullscreen(on);
  } catch {
    /* not fatal: the layout still adapts */
  }
}

export async function toggleFullscreen() {
  try {
    const win = getCurrentWindow();
    await win.setFullscreen(!(await win.isFullscreen()));
  } catch {
    /* ignore */
  }
}

export async function backupLibrary() {
  const stamp = new Date().toISOString().slice(0, 10);
  const dest = await save({
    title: "Back up VEYRA library",
    defaultPath: `veyra-backup-${stamp}.db`,
    filters: [{ name: "VEYRA backup", extensions: ["db"] }],
  });
  if (!dest) return;
  try {
    await backend.backupDatabase(dest);
    toast("Library backup saved.", "success");
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}
