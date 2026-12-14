//! Audius: a free music platform whose open API streams full tracks without an account.

use crate::text::encode;
use crate::{Http, Track};
use serde_json::Value;

const HOSTS: &[&str] = &["https://api.audius.co", "https://discoveryprovider.audius.co"];
const APP: &str = "VEYRA";

fn to_track(host: &str, v: &Value) -> Option<Track> {
    let id = v.get("id")?.as_str()?;
    if v.get("is_streamable").and_then(|s| s.as_bool()) == Some(false) {
        return None;
    }
    let artwork = v
        .get("artwork")
        .and_then(|a| a.get("480x480").or_else(|| a.get("150x150")))
        .and_then(|u| u.as_str())
        .map(str::to_string);
    Some(Track {
        source: "audius".into(),
        id: id.to_string(),
        title: v.get("title").and_then(|t| t.as_str()).unwrap_or("Untitled").to_string(),
        artist: v.get("user").and_then(|u| u.get("name")).and_then(|n| n.as_str()).unwrap_or_default().to_string(),
        duration: v.get("duration").and_then(|d| d.as_f64()).unwrap_or(0.0),
        artwork,
        url: Some(format!("{host}/v1/tracks/{id}/stream?app_name={APP}")),
    })
}

async fn query(http: &Http, path: &str) -> Result<Vec<Track>, String> {
    let mut last = String::new();
    for host in HOSTS {
        match http.get_json(&format!("{host}{path}"), true).await {
            Ok(v) => {
                return Ok(v
                    .get("data")
                    .and_then(|d| d.as_array())
                    .map(|items| items.iter().filter_map(|t| to_track(host, t)).collect())
                    .unwrap_or_default())
            }
            Err(e) => last = e,
        }
    }
    Err(last)
}

pub async fn search(http: &Http, q: &str) -> Result<Vec<Track>, String> {
    query(http, &format!("/v1/tracks/search?query={}&app_name={APP}", encode(q.trim()))).await
}

/// Trending tracks, optionally for a genre such as "Lo-Fi" or "Electronic".
pub async fn trending(http: &Http, genre: Option<&str>) -> Result<Vec<Track>, String> {
    let genre = genre.map(|g| format!("&genre={}", encode(g))).unwrap_or_default();
    query(http, &format!("/v1/tracks/trending?app_name={APP}{genre}")).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "uses the network"]
    async fn live_audius() {
        let http = Http::new().unwrap();
        let r = search(&http, "lofi").await.expect("audius search");
        println!("audius: {} results, first {:?}", r.len(), r.first());
        assert!(!r.is_empty());
        let res = http.client.get(r[0].url.as_ref().unwrap()).send().await.expect("stream");
        println!("audius stream status {} type {:?}", res.status(), res.headers().get("content-type"));
        assert!(res.status().is_success());
    }
}
