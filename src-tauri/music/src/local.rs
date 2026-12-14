//! Music files on this computer: folder scanning with tags (title, artist, length), cover art and
//! lyrics from a sidecar .lrc file or the file's own tags. Fully offline.

use crate::model::{Lyrics, Track};
use crate::text::parse_lrc;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::{Accessor, ItemKey};
use std::path::{Path, PathBuf};

pub const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav", "webm", "weba"];

pub fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
}

fn stem(path: &Path) -> String {
    path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

/// Track for one audio file; tags that can't be read fall back to the file name.
pub fn read_track(path: &Path) -> Track {
    let mut t = Track {
        source: "local".into(),
        id: path.to_string_lossy().into_owned(),
        title: stem(path),
        artist: String::new(),
        duration: 0.0,
        artwork: None,
        url: None,
    };
    if let Ok(file) = lofty::read_from_path(path) {
        t.duration = file.properties().duration().as_secs_f64();
        if let Some(tag) = file.primary_tag().or_else(|| file.first_tag()) {
            if let Some(title) = tag.title().filter(|s| !s.trim().is_empty()) {
                t.title = title.trim().to_string();
            }
            if let Some(artist) = tag.artist().filter(|s| !s.trim().is_empty()) {
                t.artist = artist.trim().to_string();
            }
        }
    }
    if t.artist.is_empty() {
        // "Artist - Title.mp3"
        if let Some((a, b)) = t.title.clone().split_once(" - ") {
            t.artist = a.trim().to_string();
            t.title = b.trim().to_string();
        }
    }
    t
}

/// Audio files under `dir` (up to 6 folders deep, at most `limit` files), sorted by path.
pub fn scan(dir: &Path, limit: usize) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![(dir.to_path_buf(), 0usize)];
    while let Some((d, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else { continue };
        for entry in entries.flatten() {
            let p = entry.path();
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') {
                continue;
            }
            match entry.file_type() {
                Ok(ft) if ft.is_dir() && depth < 6 => stack.push((p, depth + 1)),
                Ok(ft) if ft.is_file() && is_audio(&p) => {
                    out.push(p);
                    if out.len() >= limit {
                        out.sort();
                        return out;
                    }
                }
                _ => {}
            }
        }
    }
    out.sort();
    out
}

/// Embedded cover art as a data URL (skipped above 2 MB).
pub fn artwork(path: &Path) -> Option<String> {
    let file = lofty::read_from_path(path).ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag())?;
    let pic = tag.pictures().first()?;
    if pic.data().len() > 2 * 1024 * 1024 {
        return None;
    }
    let mime = pic.mime_type().map(|m| m.as_str().to_string()).unwrap_or_else(|| "image/jpeg".into());
    Some(format!("data:{mime};base64,{}", base64(pic.data())))
}

/// Lyrics from "song.lrc" next to "song.mp3", or from the file's lyrics tag.
pub fn lyrics(path: &Path) -> Option<Lyrics> {
    let lrc = path.with_extension("lrc");
    let text = std::fs::read_to_string(&lrc).ok().or_else(|| {
        let file = lofty::read_from_path(path).ok()?;
        let tag = file.primary_tag().or_else(|| file.first_tag())?;
        tag.get_string(&ItemKey::Lyrics).map(str::to_string)
    })?;
    let synced = parse_lrc(&text);
    let source = if lrc.exists() { "Lyrics file" } else { "Song tags" };
    if synced.len() >= 3 {
        Some(Lyrics { synced, plain: None, instrumental: false, source: source.into() })
    } else if !text.trim().is_empty() {
        Some(Lyrics { synced: Vec::new(), plain: Some(text.trim().to_string()), instrumental: false, source: source.into() })
    } else {
        None
    }
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_reference() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
    }

    #[test]
    fn scans_and_falls_back_to_file_names() {
        let dir = std::env::temp_dir().join(format!("veyra-music-test-{}", std::process::id()));
        let sub = dir.join("Album");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("Artist Name - Song Title.mp3"), b"not really audio").unwrap();
        std::fs::write(sub.join("Artist Name - Song Title.lrc"), "[00:01.00]one\n[00:02.00]two\n[00:03.00]three").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        let files = scan(&dir, 100);
        assert_eq!(files.len(), 1);
        let t = read_track(&files[0]);
        assert_eq!(t.title, "Song Title");
        assert_eq!(t.artist, "Artist Name");
        let l = lyrics(&files[0]).unwrap();
        assert_eq!(l.synced.len(), 3);
        std::fs::remove_dir_all(&dir).ok();
    }
}
