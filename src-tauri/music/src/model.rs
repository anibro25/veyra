use serde::{Deserialize, Serialize};

/// One playable item. `source` decides how the app plays it:
/// - "youtube": `id` is a video id, played by the YouTube player page
/// - "audius" / "radio": `url` is a direct audio stream
/// - "local": `id` is a file path, streamed by the loopback server
/// - "match": a song known only by title and artist (e.g. from a Spotify playlist); it is
///   matched to a YouTube video right before it plays
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub source: String,
    pub id: String,
    pub title: String,
    pub artist: String,
    /// Seconds; 0 when unknown or live.
    pub duration: f64,
    pub artwork: Option<String>,
    pub url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LyricLine {
    pub time: f64,
    pub text: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    /// Time-synced lines; empty when only plain lyrics exist.
    pub synced: Vec<LyricLine>,
    pub plain: Option<String>,
    pub instrumental: bool,
    pub source: String,
}

/// A playlist, album or link turned into tracks.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub name: String,
    pub tracks: Vec<Track>,
}
