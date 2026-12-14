//! Spotify links: playlists, albums and tracks are read from Spotify's public embed page (no
//! account needed). Songs are then played through YouTube matches, so whole songs play free.

use crate::text::spotify_ref;
use crate::{find_all, Http, Imported, Track};
use serde_json::Value;

fn next_data(html: &str) -> Option<Value> {
    let marker = "id=\"__NEXT_DATA__\"";
    let start = html.find(marker)?;
    let open = start + html[start..].find('>')? + 1;
    let close = open + html[open..].find("</script>")?;
    serde_json::from_str(&html[open..close]).ok()
}

fn str_of(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|k| v.get(*k).and_then(|x| x.as_str()))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn artists_of(v: &Value) -> String {
    if let Some(s) = str_of(v, &["subtitle"]) {
        // Embeds separate artists with ", " and sometimes non-breaking spaces.
        return s.replace('\u{a0}', " ");
    }
    v.get("artists")
        .and_then(|a| a.as_array())
        .map(|a| a.iter().filter_map(|x| x.get("name").and_then(|n| n.as_str())).collect::<Vec<_>>().join(", "))
        .unwrap_or_default()
}

fn duration_of(v: &Value) -> f64 {
    let ms = v
        .get("duration")
        .and_then(|d| d.as_f64().or_else(|| d.get("totalMilliseconds").and_then(|t| t.as_f64())))
        .unwrap_or(0.0);
    ms / 1000.0
}

fn as_track(v: &Value) -> Option<Track> {
    let title = str_of(v, &["title", "name"])?;
    let artist = artists_of(v);
    // Matching works on the main artist; "A, B" becomes "A".
    let main = artist.split(", ").next().unwrap_or("").to_string();
    Some(Track {
        source: "match".into(),
        id: str_of(v, &["uri", "uid"]).unwrap_or_else(|| format!("{main} - {title}")),
        title,
        artist: if main.is_empty() { artist } else { main },
        duration: duration_of(v),
        artwork: None,
        url: None,
    })
}

fn image_of(entity: &Value) -> Option<String> {
    let mut found = Vec::new();
    find_all(entity, "url", &mut found);
    found
        .into_iter()
        .filter_map(|u| u.as_str())
        .find(|u| u.starts_with("https://") && (u.contains("i.scdn.co") || u.contains("mosaic") || u.contains("image")))
        .map(str::to_string)
}

/// Reads the songs of a Spotify playlist, album or track link.
pub async fn import(http: &Http, link: &str) -> Result<Imported, String> {
    let (kind, id) = spotify_ref(link).ok_or("That isn't a Spotify playlist, album or track link.")?;
    if kind == "artist" {
        return Err("Artist pages can't be imported; share a playlist, album or song instead.".into());
    }
    let html = http.get_text(&format!("https://open.spotify.com/embed/{kind}/{id}")).await?;
    let data = next_data(&html).ok_or("Spotify changed its page; the playlist couldn't be read.")?;

    let mut lists = Vec::new();
    find_all(&data, "trackList", &mut lists);
    let cover = image_of(&data);
    if let Some(list) = lists.iter().find_map(|l| l.as_array()).filter(|l| !l.is_empty()) {
        // The entity holding the track list carries the playlist name.
        let mut entities = Vec::new();
        find_all(&data, "entity", &mut entities);
        let name = entities
            .iter()
            .find_map(|e| str_of(e, &["name", "title"]))
            .unwrap_or_else(|| if kind == "album" { "Spotify album".into() } else { "Spotify playlist".into() });
        let tracks = list
            .iter()
            .filter_map(as_track)
            .map(|mut t| {
                t.artwork = cover.clone();
                t
            })
            .collect::<Vec<_>>();
        if !tracks.is_empty() {
            return Ok(Imported { name, tracks });
        }
    }
    if kind == "track" {
        let mut entities = Vec::new();
        find_all(&data, "entity", &mut entities);
        if let Some(mut t) = entities.iter().find_map(|e| as_track(e)) {
            t.artwork = cover;
            return Ok(Imported { name: t.title.clone(), tracks: vec![t] });
        }
    }
    Err("No songs were found at that Spotify link (it may be private).".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_embed_json() {
        let html = r#"<html><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"name":"Focus","trackList":[{"uri":"spotify:track:1","title":"Song A","subtitle":"Artist One, Artist Two","duration":201000},{"uri":"spotify:track:2","title":"Song B","subtitle":"Solo","duration":180500}]}}}}}}</script></html>"#;
        let data = next_data(html).unwrap();
        let mut lists = Vec::new();
        find_all(&data, "trackList", &mut lists);
        let tracks: Vec<Track> = lists[0].as_array().unwrap().iter().filter_map(as_track).collect();
        assert_eq!(tracks.len(), 2);
        assert_eq!(tracks[0].artist, "Artist One");
        assert_eq!(tracks[0].duration, 201.0);
        assert_eq!(tracks[1].title, "Song B");
    }

    #[tokio::test]
    #[ignore = "uses the network"]
    async fn live_import() {
        let http = Http::new().unwrap();
        for link in [
            "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
            "https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy",
            "https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b",
        ] {
            match import(&http, link).await {
                Ok(i) => println!("spotify {link}: '{}' {} tracks, first {:?}", i.name, i.tracks.len(), i.tracks.first()),
                Err(e) => panic!("spotify {link}: {e}"),
            }
        }
    }
}
