//! Commands invoked from the front end. All file access stays local.

use crate::db::{self, BookmarkRow, Db, DocumentRow, DOC_COLUMNS};
use crate::LaunchFiles;
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::{Manager, State};

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn modified_ms(meta: &std::fs::Metadata) -> Option<i64> {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

// ---------------------------------------------------------------- files

/// Reads a whole document from disk as raw bytes (sent as a binary IPC response).
#[tauri::command]
pub async fn read_file(path: String) -> CmdResult<tauri::ipc::Response> {
    let bytes = tauri::async_runtime::spawn_blocking(move || std::fs::read(&path))
        .await
        .map_err(err)?
        .map_err(|e| format!("Could not read the file: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub exists: bool,
    pub size: u64,
    pub modified: Option<i64>,
}

#[tauri::command]
pub fn file_info(path: String) -> FileInfo {
    match std::fs::metadata(&path) {
        Ok(meta) if meta.is_file() => FileInfo {
            exists: true,
            size: meta.len(),
            modified: modified_ms(&meta),
        },
        _ => FileInfo {
            exists: false,
            size: 0,
            modified: None,
        },
    }
}

/// Lists PDF files inside a folder (optionally recursive, bounded depth and count).
#[tauri::command]
pub async fn list_pdfs_in_folder(path: String, recursive: bool) -> CmdResult<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        const MAX_FILES: usize = 5000;
        const MAX_DEPTH: usize = 8;
        let mut found = Vec::new();
        let mut stack: Vec<(PathBuf, usize)> = vec![(PathBuf::from(&path), 0)];
        while let Some((dir, depth)) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                let p = entry.path();
                let hidden = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with('.') || n.starts_with('$'))
                    .unwrap_or(true);
                if hidden {
                    continue;
                }
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_dir() {
                    if recursive && depth < MAX_DEPTH {
                        stack.push((p, depth + 1));
                    }
                } else if kind.is_file()
                    && p.extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("pdf"))
                        .unwrap_or(false)
                {
                    found.push(p.to_string_lossy().into_owned());
                    if found.len() >= MAX_FILES {
                        return found;
                    }
                }
            }
        }
        found.sort_by_key(|p| p.to_lowercase());
        found
    })
    .await
    .map_err(err)
}

/// Files passed on the command line at launch ("Open with VEYRA"). Returned once.
#[tauri::command]
pub fn take_launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    let mut files = state.0.lock().unwrap_or_else(|p| p.into_inner());
    std::mem::take(&mut *files)
}

#[tauri::command]
pub fn app_data_dir(app: tauri::AppHandle) -> CmdResult<String> {
    app.path()
        .app_data_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(err)
}

// ---------------------------------------------------------------- settings

#[tauri::command]
pub fn get_settings(db: State<'_, Db>) -> CmdResult<HashMap<String, String>> {
    let conn = db.0.lock().map_err(err)?;
    let mut stmt = conn.prepare("SELECT key, value FROM settings").map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?;
    rows.collect::<Result<HashMap<_, _>, _>>().map_err(err)
}

#[tauri::command]
pub fn set_setting(db: State<'_, Db>, key: String, value: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- documents

#[tauri::command]
pub fn record_open(
    db: State<'_, Db>,
    path: String,
    kind: String,
    title: Option<String>,
    page_count: Option<i64>,
) -> CmdResult<DocumentRow> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Could not read the file: {e}"))?;
    let name = Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    let title = title.filter(|t| !t.trim().is_empty());
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO documents (path, name, kind, title, size, modified, page_count, last_opened, open_count)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
         ON CONFLICT(path) DO UPDATE SET
            name = excluded.name,
            kind = excluded.kind,
            title = COALESCE(excluded.title, documents.title),
            size = excluded.size,
            modified = excluded.modified,
            page_count = COALESCE(excluded.page_count, documents.page_count),
            last_opened = excluded.last_opened,
            open_count = documents.open_count + 1",
        params![
            path,
            name,
            kind,
            title,
            meta.len() as i64,
            modified_ms(&meta),
            page_count,
            db::now_ms()
        ],
    )
    .map_err(err)?;
    db::get_document(&conn, &path)
        .map_err(err)?
        .ok_or_else(|| "Document was not recorded".to_string())
}

#[tauri::command]
pub fn get_document(db: State<'_, Db>, path: String) -> CmdResult<Option<DocumentRow>> {
    let conn = db.0.lock().map_err(err)?;
    db::get_document(&conn, &path).map_err(err)
}

#[tauri::command]
pub fn list_documents(db: State<'_, Db>, limit: i64) -> CmdResult<Vec<DocumentRow>> {
    let conn = db.0.lock().map_err(err)?;
    // Pinned and favourite documents are always returned, regardless of the limit.
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {DOC_COLUMNS} FROM documents
             WHERE pinned = 1 OR favourite = 1 OR id IN (
                SELECT id FROM documents ORDER BY last_opened DESC LIMIT ?1)
             ORDER BY last_opened DESC"
        ))
        .map_err(err)?;
    let rows = stmt
        .query_map(params![limit.max(1)], db::row_to_document)
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn update_view_state(
    db: State<'_, Db>,
    path: String,
    view_state: String,
    progress: f64,
) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "UPDATE documents SET view_state = ?2, progress = ?3 WHERE path = ?1",
        params![path, view_state, progress.clamp(0.0, 1.0)],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn set_document_flags(
    db: State<'_, Db>,
    path: String,
    pinned: Option<bool>,
    favourite: Option<bool>,
) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    if let Some(p) = pinned {
        conn.execute(
            "UPDATE documents SET pinned = ?2 WHERE path = ?1",
            params![path, p as i64],
        )
        .map_err(err)?;
    }
    if let Some(f) = favourite {
        conn.execute(
            "UPDATE documents SET favourite = ?2 WHERE path = ?1",
            params![path, f as i64],
        )
        .map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_thumbnail(db: State<'_, Db>, path: String, thumbnail: String) -> CmdResult<()> {
    // Thumbnails are small data URLs (a few KB); refuse anything unreasonably large.
    if thumbnail.len() > 400_000 {
        return Err("Thumbnail too large".into());
    }
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "UPDATE documents SET thumbnail = ?2 WHERE path = ?1",
        params![path, thumbnail],
    )
    .map_err(err)?;
    Ok(())
}

/// Removes a document from VEYRA's history (never touches the file itself).
#[tauri::command]
pub fn forget_document(db: State<'_, Db>, path: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("DELETE FROM documents WHERE path = ?1", params![path])
        .map_err(err)?;
    Ok(())
}

/// Clears reading history. Keeps pinned, favourite, bookmarked and annotated documents
/// (and their bookmarks and annotations) but resets every saved reading position.
#[tauri::command]
pub fn clear_history(db: State<'_, Db>) -> CmdResult<()> {
    let mut conn = db.0.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    tx.execute(
        "DELETE FROM documents WHERE pinned = 0 AND favourite = 0
         AND id NOT IN (SELECT document_id FROM bookmarks)
         AND id NOT IN (SELECT document_id FROM annotations)",
        [],
    )
    .map_err(err)?;
    tx.execute("UPDATE documents SET view_state = NULL, progress = NULL", [])
        .map_err(err)?;
    tx.execute("DELETE FROM session", []).map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- bookmarks

#[tauri::command]
pub fn list_bookmarks(db: State<'_, Db>, path: String) -> CmdResult<Vec<BookmarkRow>> {
    let conn = db.0.lock().map_err(err)?;
    let Some(doc_id) = db::document_id(&conn, &path).map_err(err)? else {
        return Ok(Vec::new());
    };
    let mut stmt = conn
        .prepare(
            "SELECT id, page, label, created FROM bookmarks
             WHERE document_id = ?1 ORDER BY page, created",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![doc_id], |r| {
            Ok(BookmarkRow {
                id: r.get(0)?,
                page: r.get(1)?,
                label: r.get(2)?,
                created: r.get(3)?,
            })
        })
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn add_bookmark(
    db: State<'_, Db>,
    path: String,
    page: i64,
    label: String,
) -> CmdResult<BookmarkRow> {
    let conn = db.0.lock().map_err(err)?;
    let doc_id = db::document_id(&conn, &path)
        .map_err(err)?
        .ok_or_else(|| "Document is not in the library yet".to_string())?;
    let created = db::now_ms();
    conn.execute(
        "INSERT INTO bookmarks (document_id, page, label, created) VALUES (?1, ?2, ?3, ?4)",
        params![doc_id, page, label, created],
    )
    .map_err(err)?;
    Ok(BookmarkRow {
        id: conn.last_insert_rowid(),
        page,
        label,
        created,
    })
}

#[tauri::command]
pub fn rename_bookmark(db: State<'_, Db>, id: i64, label: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "UPDATE bookmarks SET label = ?2 WHERE id = ?1",
        params![id, label],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn move_bookmark(db: State<'_, Db>, id: i64, page: i64) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("UPDATE bookmarks SET page = ?2 WHERE id = ?1", params![id, page])
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_bookmark(db: State<'_, Db>, id: i64) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])
        .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- session & backup

#[tauri::command]
pub fn save_session(db: State<'_, Db>, state: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute(
        "INSERT INTO session (id, state, saved) VALUES (1, ?1, ?2)
         ON CONFLICT(id) DO UPDATE SET state = excluded.state, saved = excluded.saved",
        params![state, db::now_ms()],
    )
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn load_session(db: State<'_, Db>) -> CmdResult<Option<String>> {
    let conn = db.0.lock().map_err(err)?;
    use rusqlite::OptionalExtension;
    conn.query_row("SELECT state FROM session WHERE id = 1", [], |r| r.get(0))
        .optional()
        .map_err(err)
}

/// Writes a consistent copy of the library database to `dest`.
#[tauri::command]
pub fn backup_database(db: State<'_, Db>, dest: String) -> CmdResult<()> {
    if Path::new(&dest).exists() {
        std::fs::remove_file(&dest).map_err(|e| format!("Could not replace the file: {e}"))?;
    }
    let conn = db.0.lock().map_err(err)?;
    conn.execute("VACUUM INTO ?1", params![dest]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------- Windows integration

/// Applies the Windows 11 Mica backdrop. Returns false where unsupported.
#[tauri::command]
pub fn apply_mica(window: tauri::WebviewWindow, dark: bool) -> bool {
    #[cfg(windows)]
    {
        window_vibrancy::apply_mica(&window, Some(dark)).is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = (window, dark);
        false
    }
}

#[tauri::command]
pub fn open_with_status() -> bool {
    #[cfg(windows)]
    {
        crate::win::open_with_registered()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Adds or removes VEYRA from the "Open with" list for PDF files (current user only).
/// This never changes the user's default PDF application.
#[tauri::command]
pub fn set_open_with(enable: bool) -> CmdResult<()> {
    #[cfg(windows)]
    {
        crate::win::set_open_with(enable).map_err(err)
    }
    #[cfg(not(windows))]
    {
        let _ = enable;
        Err("Only available on Windows".into())
    }
}

#[tauri::command]
pub fn link_protocol_status() -> bool {
    #[cfg(windows)]
    {
        crate::win::link_protocol_registered()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Lets other apps open veyra:// links in VEYRA (current user only).
#[tauri::command]
pub fn set_link_protocol(enable: bool) -> CmdResult<()> {
    #[cfg(windows)]
    {
        crate::win::set_link_protocol(enable).map_err(err)
    }
    #[cfg(not(windows))]
    {
        let _ = enable;
        Err("Registering veyra:// links is currently available on Windows".into())
    }
}
