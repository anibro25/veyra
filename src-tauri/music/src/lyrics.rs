//! Lyrics from LRCLIB (lrclib.net), a free, open lyrics database with time-synced lines.

use crate::text::{encode, overlap, parse_lrc, strip_noise};
use crate::{Http, Lyrics};
use serde_json::Value;

fn best<'a>(items: &'a [Value], title: &str, artist: &str, duration: f64) -> Option<&'a Value> {
    items
        .iter()
        .map(|v| {
            let name = v.get("trackName").and_then(|x| x.as_str()).unwrap_or_default();
            let who = v.get("artistName").and_then(|x| x.as_str()).unwrap_or_default();
            let d = v.get("duration").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let title_match = overlap(title, name);
            if title_match < 0.5 {
                return (f64::MIN, v);
            }
            let mut score = title_match * 2.0 + overlap(artist, who);
            if v.get("syncedLyrics").and_then(|x| x.as_str()).is_some_and(|s| !s.is_empty()) {
                score += 0.6;
            }
            if duration > 0.0 && d > 0.0 {
                let diff = (duration - d).abs();
                if diff <= 3.0 {
                    score += 0.8;
                } else if diff > 15.0 {
                    score -= 1.0;
                }
            }
            (score, v)
        })
        .filter(|(score, _)| *score >= 1.4)
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, v)| v)
}

fn to_lyrics(v: &Value) -> Lyrics {
    let synced = v.get("syncedLyrics").and_then(|x| x.as_str()).map(parse_lrc).unwrap_or_default();
    let plain = v
        .get("plainLyrics")
        .and_then(|x| x.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Lyrics {
        synced,
        plain,
        instrumental: v.get("instrumental").and_then(|x| x.as_bool()).unwrap_or(false),
        source: "LRCLIB".into(),
    }
}

/// Lyrics for a song; `Ok(None)` when LRCLIB has none.
pub async fn find(http: &Http, title: &str, artist: &str, duration: f64) -> Result<Option<Lyrics>, String> {
    // "Song (feat. X)" and "Song [Official Video]" are stored as plain "Song".
    let cleaned = strip_noise(title);
    let title = if cleaned.is_empty() { title.trim() } else { cleaned.as_str() };
    if title.is_empty() {
        return Ok(None);
    }
    let base = "https://lrclib.net/api/search";
    let mut urls = Vec::new();
    if !artist.trim().is_empty() {
        urls.push(format!("{base}?track_name={}&artist_name={}", encode(title), encode(artist.trim())));
    }
    urls.push(format!("{base}?q={}", encode(&format!("{} {}", artist.trim(), title).trim().to_string())));
    for url in urls {
        let res = http.get_json(&url, true).await?;
        if let Some(items) = res.as_array() {
            if let Some(v) = best(items, title, artist, duration) {
                return Ok(Some(to_lyrics(v)));
            }
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_synced_with_matching_length() {
        let items = vec![
            json!({"trackName":"Blinding Lights","artistName":"The Weeknd","duration":260.0,"plainLyrics":"x","syncedLyrics":null}),
            json!({"trackName":"Blinding Lights","artistName":"The Weeknd","duration":200.0,"plainLyrics":"x","syncedLyrics":"[00:01.00]Yeah"}),
            json!({"trackName":"Other","artistName":"Someone","duration":200.0,"syncedLyrics":"[00:01.00]No"}),
        ];
        let v = best(&items, "Blinding Lights", "The Weeknd", 201.0).unwrap();
        let l = to_lyrics(v);
        assert_eq!(l.synced.len(), 1);
        assert_eq!(l.synced[0].text, "Yeah");
        assert!(best(&items, "Unknown Song", "Nobody", 0.0).is_none());
    }

    #[tokio::test]
    #[ignore = "uses the network"]
    async fn live_lyrics() {
        let http = Http::new().unwrap();
        let l = find(&http, "Blinding Lights", "The Weeknd", 200.0).await.expect("lrclib").expect("lyrics");
        println!("lyrics: {} synced lines, first {:?}", l.synced.len(), l.synced.first());
        assert!(l.synced.len() > 10);
        let f = find(&http, "Levitating (feat. DaBaby)", "Dua Lipa", 203.0).await.expect("lrclib").expect("feat lyrics");
        println!("feat lyrics: {} synced lines", f.synced.len());
    }
}
