//! Internet radio from radio-browser.info, a free community directory of station streams.

use crate::text::encode;
use crate::{Http, Track};
use serde_json::Value;

fn to_track(v: &Value) -> Option<Track> {
    let url = v.get("url_resolved").and_then(|u| u.as_str()).filter(|u| !u.is_empty())?;
    let name = v.get("name").and_then(|n| n.as_str())?.trim();
    if name.is_empty() {
        return None;
    }
    let tags = v
        .get("tags")
        .and_then(|t| t.as_str())
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .take(3)
        .collect::<Vec<_>>()
        .join(" · ");
    let favicon = v
        .get("favicon")
        .and_then(|f| f.as_str())
        .filter(|f| f.starts_with("https://"))
        .map(str::to_string);
    Some(Track {
        source: "radio".into(),
        id: v.get("stationuuid").and_then(|s| s.as_str()).unwrap_or(url).to_string(),
        title: name.to_string(),
        artist: if tags.is_empty() { "Internet radio".into() } else { tags },
        duration: 0.0,
        artwork: favicon,
        url: Some(url.to_string()),
    })
}

/// Stations by tag ("lofi", "jazz", "classical") or by name, most popular first; secure streams first.
pub async fn search(http: &Http, query: &str, by_tag: bool) -> Result<Vec<Track>, String> {
    let field = if by_tag { "tag" } else { "name" };
    let url = format!(
        "https://all.api.radio-browser.info/json/stations/search?{field}={}&limit=60&hidebroken=true&order=clickcount&reverse=true",
        encode(query.trim())
    );
    let v = http.get_json(&url, true).await?;
    let mut tracks: Vec<Track> = v.as_array().map(|a| a.iter().filter_map(to_track).collect()).unwrap_or_default();
    tracks.sort_by_key(|t| !t.url.as_deref().unwrap_or_default().starts_with("https://"));
    tracks.dedup_by(|a, b| a.title.eq_ignore_ascii_case(&b.title));
    tracks.truncate(40);
    Ok(tracks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "uses the network"]
    async fn live_radio() {
        let http = Http::new().unwrap();
        let r = search(&http, "lofi", true).await.expect("radio");
        println!("radio: {} stations, first {:?}", r.len(), r.first());
        assert!(!r.is_empty());
    }
}
