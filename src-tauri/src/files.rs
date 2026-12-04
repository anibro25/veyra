//! Writing documents safely, wallpapers and platform details.

use crate::db;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::Manager;

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

/// Decodes a percent-encoded UTF-8 string (paths travel in ASCII-only headers).
fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Option<String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
}

/// Copies an existing file into VEYRA's backup folder and keeps the newest 40 backups.
fn backup_existing(app: &tauri::AppHandle, path: &Path) -> std::io::Result<Option<PathBuf>> {
    if !path.is_file() {
        return Ok(None);
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?
        .join("backups");
    std::fs::create_dir_all(&dir)?;
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "document".into());
    let ext = path.extension().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "pdf".into());
    let dest = dir.join(format!("{stem}-{}.{ext}", db::now_ms()));
    std::fs::copy(path, &dest)?;

    let mut entries: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(&dir)?
        .flatten()
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    entries.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, old) in entries.into_iter().skip(40) {
        let _ = std::fs::remove_file(old);
    }
    Ok(Some(dest))
}

/// Writes raw bytes (sent as the request body) to the path in the `x-path` header.
/// The write is atomic: data goes to a temporary file first, then replaces the target.
/// With `x-backup: 1`, an existing file is copied to the backup folder before it is replaced.
#[tauri::command]
pub async fn write_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> CmdResult<Option<String>> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary data".into());
    };
    let encoded = header(&request, "x-path").ok_or("Missing file path")?;
    let path = PathBuf::from(percent_decode(&encoded).ok_or("Invalid file path")?);
    let backup = header(&request, "x-backup").as_deref() == Some("1");
    let bytes = bytes.clone();

    tauri::async_runtime::spawn_blocking(move || -> CmdResult<Option<String>> {
        let backup_path = if backup {
            backup_existing(&app, &path).map_err(|e| format!("Could not create a backup: {e}"))?
        } else {
            None
        };
        let parent = path.parent().ok_or("Invalid file path")?;
        std::fs::create_dir_all(parent).map_err(|e| format!("Could not create the folder: {e}"))?;
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let tmp = parent.join(format!(".{name}.veyra-tmp"));
        {
            let mut file = std::fs::File::create(&tmp).map_err(|e| format!("Could not write the file: {e}"))?;
            file.write_all(&bytes).map_err(|e| format!("Could not write the file: {e}"))?;
            file.sync_all().map_err(err)?;
        }
        if let Err(e) = std::fs::rename(&tmp, &path) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("Could not save the file (is it open in another program?): {e}"));
        }
        Ok(backup_path.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(err)?
}

/// Copies a picture into VEYRA's data folder so the wallpaper survives the original being moved.
#[tauri::command]
pub fn import_wallpaper(app: tauri::AppHandle, path: String) -> CmdResult<String> {
    let src = PathBuf::from(&path);
    let ext = src
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .filter(|e| ["png", "jpg", "jpeg", "webp", "gif", "bmp"].contains(&e.as_str()))
        .ok_or("Choose a PNG, JPEG, WebP, GIF or BMP image")?;
    let meta = std::fs::metadata(&src).map_err(err)?;
    if meta.len() > 40 * 1024 * 1024 {
        return Err("That image is larger than 40 MB".into());
    }
    let dir = app.path().app_data_dir().map_err(err)?.join("wallpapers");
    std::fs::create_dir_all(&dir).map_err(err)?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for e in entries.flatten() {
            let _ = std::fs::remove_file(e.path());
        }
    }
    let dest = dir.join(format!("wallpaper-{}.{ext}", db::now_ms()));
    std::fs::copy(&src, &dest).map_err(err)?;
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn platform() -> &'static str {
    std::env::consts::OS
}

#[tauri::command]
pub fn backups_dir(app: tauri::AppHandle) -> CmdResult<String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("backups").to_string_lossy().into_owned())
        .map_err(err)
}
