//! Commands for the music player. Online lookups go through the `veyra-music` crate; nothing
//! here touches the network until the user opens the player and searches or presses play.

use crate::db::{now_ms, Db};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::State;
use veyra_music::{audius, local, lyrics, radio, server::Server, spotify, text, youtube, Http, Imported, Lyrics, Track};

type CmdResult<T> = Result<T, String>;

#[derive(Default)]
pub struct Music {
    http: OnceLock<Http>,
    server: Mutex<Option<Server>>,
}

impl Music {
    fn http(&self) -> CmdResult<Http> {
        if let Some(h) = self.http.get() {
            return Ok(h.clone());
        }
        let h = Http::new()?;
        Ok(self.http.get_or_init(|| h).clone())
    }

    fn with_server<T>(&self, f: impl FnOnce(&Server) -> T) -> CmdResult<T> {
        let mut guard = self.server.lock().map_err(|e| e.to_string())?;
        if guard.is_none() {
            *guard = Some(Server::start()?);
        }
        Ok(f(guard.as_ref().expect("started")))
    }
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn music_search(music: State<'_, Music>, source: String, query: String) -> CmdResult<Vec<Track>> {
    let http = music.http()?;
    match source.as_str() {
        "youtube" => youtube::search(&http, &query).await.map(|r| r.into_iter().map(youtube::tidy).collect()),
        "audius" => audius::search(&http, &query).await,
        "radio" => radio::search(&http, &query, true).await,
        "radio-name" => radio::search(&http, &query, false).await,
        other => Err(format!("Unknown music source: {other}")),
    }
}

#[tauri::command]
pub async fn music_trending(music: State<'_, Music>, genre: Option<String>) -> CmdResult<Vec<Track>> {
    audius::trending(&music.http()?, genre.as_deref()).await
}

/// Turns a shared link (YouTube video or playlist, Spotify playlist, album or song) into tracks.
#[tauri::command]
pub async fn music_import(music: State<'_, Music>, link: String) -> CmdResult<Imported> {
    let http = music.http()?;
    let link = link.trim();
    if text::spotify_ref(link).is_some() {
        return spotify::import(&http, link).await;
    }
    let tidy = |mut i: Imported| {
        i.tracks = i.tracks.into_iter().map(youtube::tidy).collect();
        i
    };
    let video = text::youtube_video_id(link);
    if let Some(list) = text::youtube_playlist_id(link) {
        match youtube::playlist(&http, &list, video.as_deref(), 1000).await {
            Ok(p) => return Ok(tidy(p)),
            Err(e) if video.is_none() => return Err(e),
            Err(_) => {}
        }
    }
    if let Some(id) = video {
        let t = youtube::tidy(youtube::video(&http, &id).await?);
        return Ok(Imported { name: t.title.clone(), tracks: vec![t] });
    }
    Err("Paste a YouTube or Spotify link (a song, playlist or album).".into())
}

#[tauri::command]
pub async fn music_match(music: State<'_, Music>, title: String, artist: String, duration: f64) -> CmdResult<Track> {
    youtube::find_match(&music.http()?, &title, &artist, duration).await
}

#[tauri::command]
pub async fn music_lyrics(
    music: State<'_, Music>,
    title: String,
    artist: String,
    duration: f64,
    path: Option<String>,
    online: bool,
) -> CmdResult<Option<Lyrics>> {
    if let Some(p) = path {
        let p = PathBuf::from(p);
        let found = tauri::async_runtime::spawn_blocking(move || local::lyrics(&p)).await.map_err(err)?;
        if found.is_some() {
            return Ok(found);
        }
    }
    if !online {
        return Ok(None);
    }
    lyrics::find(&music.http()?, &title, &artist, duration).await
}

#[tauri::command]
pub fn music_player_url(music: State<'_, Music>) -> CmdResult<String> {
    music.with_server(|s| s.player_url())
}

#[tauri::command]
pub async fn music_scan(dir: String) -> CmdResult<Vec<Track>> {
    tauri::async_runtime::spawn_blocking(move || {
        local::scan(&PathBuf::from(dir), 5000).iter().map(|p| local::read_track(p)).collect()
    })
    .await
    .map_err(err)
}

#[tauri::command]
pub async fn music_read_files(paths: Vec<String>) -> CmdResult<Vec<Track>> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .map(PathBuf::from)
            .filter(|p| p.is_file() && local::is_audio(p))
            .map(|p| local::read_track(&p))
            .collect()
    })
    .await
    .map_err(err)
}

#[tauri::command]
pub fn music_file_url(music: State<'_, Music>, path: String) -> CmdResult<String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("That music file was moved or deleted.".into());
    }
    if !local::is_audio(&p) {
        return Err("That isn't a music file VEYRA can play.".into());
    }
    music.with_server(|s| s.file_url(&p))
}

#[tauri::command]
pub async fn music_artwork(path: String) -> CmdResult<Option<String>> {
    tauri::async_runtime::spawn_blocking(move || local::artwork(&PathBuf::from(path))).await.map_err(err)
}

// ---------------------------------------------------------------- saved playlists

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistRow {
    pub id: String,
    pub name: String,
    pub data: String,
    pub updated: i64,
}

#[tauri::command]
pub fn music_playlists(db: State<'_, Db>) -> CmdResult<Vec<PlaylistRow>> {
    let conn = db.0.lock().map_err(err)?;
    let mut stmt = conn
        .prepare("SELECT id, name, data, updated FROM music_playlists ORDER BY updated DESC")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| Ok(PlaylistRow { id: r.get(0)?, name: r.get(1)?, data: r.get(2)?, updated: r.get(3)? }))
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}

#[tauri::command]
pub fn music_save_playlist(db: State<'_, Db>, id: String, name: String, data: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    let exists: Option<i64> = conn
        .query_row("SELECT 1 FROM music_playlists WHERE id = ?1", params![id], |r| r.get(0))
        .optional()
        .map_err(err)?;
    let now = now_ms();
    if exists.is_some() {
        conn.execute("UPDATE music_playlists SET name = ?2, data = ?3, updated = ?4 WHERE id = ?1", params![id, name, data, now])
    } else {
        conn.execute(
            "INSERT INTO music_playlists (id, name, data, created, updated) VALUES (?1, ?2, ?3, ?4, ?4)",
            params![id, name, data, now],
        )
    }
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn music_delete_playlist(db: State<'_, Db>, id: String) -> CmdResult<()> {
    let conn = db.0.lock().map_err(err)?;
    conn.execute("DELETE FROM music_playlists WHERE id = ?1", params![id]).map_err(err)?;
    Ok(())
}
