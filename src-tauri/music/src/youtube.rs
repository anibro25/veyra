//! YouTube search, playlist reading and song matching through YouTube's public web API
//! (the same requests youtube.com itself makes; no account or API key).

use crate::text::{self, clean_channel, overlap, parse_duration};
use crate::{find_all, yt_text, Http, Imported, Track};
use serde_json::{json, Value};

const API: &str = "https://www.youtube.com/youtubei/v1";

fn context() -> Value {
    json!({ "client": { "clientName": "WEB", "clientVersion": "2.20241126.01.00", "hl": "en", "gl": "US" } })
}

pub fn thumbnail(id: &str) -> String {
    format!("https://i.ytimg.com/vi/{id}/mqdefault.jpg")
}

fn track(id: &str, title: String, channel: String, duration: f64) -> Track {
    Track {
        source: "youtube".into(),
        id: id.to_string(),
        title,
        artist: clean_channel(&channel),
        duration,
        artwork: Some(thumbnail(id)),
        url: None,
    }
}

fn video_renderer(v: &Value) -> Option<Track> {
    let id = v.get("videoId")?.as_str()?;
    let title = yt_text(v.get("title")?);
    let channel = v
        .get("ownerText")
        .or_else(|| v.get("longBylineText"))
        .or_else(|| v.get("shortBylineText"))
        .map(yt_text)
        .unwrap_or_default();
    // Live streams have no length; they are skipped in search results.
    let duration = v
        .get("lengthText")
        .map(|l| parse_duration(&yt_text(l)))
        .or_else(|| v.get("lengthSeconds").and_then(|s| s.as_str()).map(|s| s.parse().unwrap_or(0.0)))
        .unwrap_or(0.0);
    (!title.is_empty()).then(|| track(id, title, channel, duration))
}

/// Video results for a search; `music_first` nudges toward songs.
pub async fn search(http: &Http, query: &str) -> Result<Vec<Track>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    // "EgIQAQ==" restricts results to videos (no channels, shorts shelves or playlists).
    let body = json!({ "context": context(), "query": q, "params": "EgIQAQ%3D%3D" });
    let res = http.post_json(&format!("{API}/search?prettyPrint=false"), &body).await?;
    let mut found = Vec::new();
    find_all(&res, "videoRenderer", &mut found);
    let mut tracks: Vec<Track> = found.into_iter().filter_map(video_renderer).filter(|t| t.duration > 0.0).collect();
    tracks.dedup_by(|a, b| a.id == b.id);
    Ok(tracks)
}

fn playlist_items(res: &Value, out: &mut Vec<Track>) {
    for key in ["playlistVideoRenderer", "playlistPanelVideoRenderer"] {
        let mut found = Vec::new();
        find_all(res, key, &mut found);
        for v in found {
            if let Some(t) = video_renderer(v) {
                if !out.iter().any(|x| x.id == t.id) {
                    out.push(t);
                }
            }
        }
    }
}

fn continuation(res: &Value) -> Option<String> {
    let mut found = Vec::new();
    find_all(res, "continuationCommand", &mut found);
    found.into_iter().find_map(|c| c.get("token").and_then(|t| t.as_str()).map(str::to_string))
}

fn playlist_name(res: &Value) -> Option<String> {
    let mut found = Vec::new();
    find_all(res, "playlistMetadataRenderer", &mut found);
    if let Some(name) = found.first().and_then(|m| m.get("title")).and_then(|t| t.as_str()) {
        return Some(name.to_string());
    }
    let mut found = Vec::new();
    find_all(res, "playlist", &mut found);
    found.iter().find_map(|p| p.get("title").map(yt_text).filter(|t| !t.is_empty()))
}

/// Up to `limit` videos of a playlist (regular playlists, albums, and mixes when a video id is known).
pub async fn playlist(http: &Http, list: &str, video: Option<&str>, limit: usize) -> Result<Imported, String> {
    let mut tracks = Vec::new();
    let mut name = None;
    if !list.starts_with("RD") {
        let mut res = http
            .post_json(&format!("{API}/browse?prettyPrint=false"), &json!({ "context": context(), "browseId": format!("VL{list}") }))
            .await?;
        name = playlist_name(&res);
        playlist_items(&res, &mut tracks);
        let mut pages = 0;
        while tracks.len() < limit && pages < 20 {
            let Some(token) = continuation(&res) else { break };
            res = http
                .post_json(&format!("{API}/browse?prettyPrint=false"), &json!({ "context": context(), "continuation": token }))
                .await?;
            let before = tracks.len();
            playlist_items(&res, &mut tracks);
            if tracks.len() == before {
                break;
            }
            pages += 1;
        }
    }
    if tracks.is_empty() {
        // Mixes and some auto-generated lists are only available as a "watch next" queue.
        let mut body = json!({ "context": context(), "playlistId": list });
        if let Some(v) = video {
            body["videoId"] = json!(v);
        }
        let res = http.post_json(&format!("{API}/next?prettyPrint=false"), &body).await?;
        if name.is_none() {
            name = playlist_name(&res);
        }
        playlist_items(&res, &mut tracks);
    }
    if tracks.is_empty() {
        return Err("That playlist is private, empty or not available in your region.".into());
    }
    tracks.truncate(limit);
    Ok(Imported { name: name.unwrap_or_else(|| "YouTube playlist".into()), tracks })
}

/// Title and channel of one video via YouTube's oEmbed endpoint.
pub async fn video(http: &Http, id: &str) -> Result<Track, String> {
    let url = format!(
        "https://www.youtube.com/oembed?format=json&url={}",
        text::encode(&format!("https://www.youtube.com/watch?v={id}"))
    );
    let v = http.get_json(&url, false).await?;
    let title = v.get("title").and_then(|t| t.as_str()).unwrap_or("YouTube video").to_string();
    let channel = v.get("author_name").and_then(|t| t.as_str()).unwrap_or_default().to_string();
    Ok(track(id, title, channel, 0.0))
}

const UNWANTED: &[&str] = &["live", "cover", "karaoke", "instrumental", "remix", "sped", "slowed", "reverb", "8d", "nightcore", "reaction", "lesson", "tutorial", "edit"];

/// Display form of a YouTube result: "Artist - Song (Official Video)" becomes "Song" by "Artist".
pub fn tidy(mut t: Track) -> Track {
    if t.source == "youtube" {
        let (title, artist) = text::clean_title(&t.title, &t.artist);
        if !title.is_empty() {
            t.title = title;
        }
        if !artist.is_empty() {
            t.artist = artist;
        }
    }
    t
}

/// Score of a search result as a match for `title` by `artist` lasting `duration` seconds.
pub fn match_score(title: &str, artist: &str, duration: f64, cand: &Track) -> f64 {
    let hay = format!("{} {}", cand.title, cand.artist);
    let mut score = overlap(title, &cand.title) * 2.0 + overlap(artist, &hay);
    let wanted = text::words(&format!("{title} {artist}"));
    let cand_words = text::words(&cand.title);
    for w in UNWANTED {
        if cand_words.iter().any(|c| c == w) && !wanted.iter().any(|q| q == w) {
            score -= 0.8;
        }
    }
    if cand.title.to_lowercase().contains("official audio") || cand.artist.to_lowercase().ends_with("topic") {
        score += 0.3;
    }
    if duration > 0.0 && cand.duration > 0.0 {
        let diff = (duration - cand.duration).abs();
        if diff <= 4.0 {
            score += 0.5;
        } else if diff > 20.0 {
            score -= 0.6;
        }
    }
    score
}

/// Best YouTube video for a song known by title and artist.
pub async fn find_match(http: &Http, title: &str, artist: &str, duration: f64) -> Result<Track, String> {
    let query = if artist.is_empty() { title.to_string() } else { format!("{artist} - {title}") };
    let results = search(http, &query).await?;
    let best = results
        .into_iter()
        .take(12)
        .map(|t| (match_score(title, artist, duration, &t), t))
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    match best {
        Some((score, mut t)) if score > 1.2 => {
            // Keep the song's own name for display and lyrics.
            t.title = title.to_string();
            if !artist.is_empty() {
                t.artist = artist.to_string();
            }
            Ok(t)
        }
        _ => Err(format!("Couldn't find \"{title}\" on YouTube.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cand(title: &str, artist: &str, duration: f64) -> Track {
        Track { source: "youtube".into(), id: "x".into(), title: title.into(), artist: artist.into(), duration, artwork: None, url: None }
    }

    #[test]
    fn prefers_the_studio_version() {
        let studio = cand("The Weeknd - Blinding Lights (Official Audio)", "The Weeknd", 201.0);
        let live = cand("The Weeknd - Blinding Lights (Live at the Grammys)", "The Weeknd", 260.0);
        let cover = cand("Blinding Lights - acoustic cover", "Some Singer", 199.0);
        let s = |c: &Track| match_score("Blinding Lights", "The Weeknd", 200.0, c);
        assert!(s(&studio) > s(&live));
        assert!(s(&studio) > s(&cover));
        assert!(s(&studio) > 1.2);
    }

    #[tokio::test]
    #[ignore = "uses the network"]
    async fn live_search_and_playlist() {
        let http = Http::new().unwrap();
        let results = search(&http, "Daft Punk Get Lucky").await.expect("search");
        println!("search: {} results, first: {:?}", results.len(), results.first());
        assert!(results.len() >= 5);
        let m = find_match(&http, "Blinding Lights", "The Weeknd", 200.0).await.expect("match");
        println!("match: {m:?}");
        let mix = playlist(&http, "RDdQw4w9WgXcQ", Some("dQw4w9WgXcQ"), 100).await.expect("mix");
        println!("mix '{}': {} tracks", mix.name, mix.tracks.len());
        assert!(mix.tracks.len() > 5);
        let mut ok = 0;
        for id in ["PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI", "PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i", "PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG", "PL15B1E77BB5708555"] {
            match playlist(&http, id, None, 300).await {
                Ok(pl) => {
                    println!("playlist {id} '{}': {} tracks, first {:?}", pl.name, pl.tracks.len(), pl.tracks.first());
                    if pl.tracks.len() > 10 { ok += 1; }
                }
                Err(e) => println!("playlist {id}: {e}"),
            }
        }
        assert!(ok > 0, "no playlist could be read");
        let v = video(&http, "dQw4w9WgXcQ").await.expect("oembed");
        println!("video: {v:?}");
    }
}
