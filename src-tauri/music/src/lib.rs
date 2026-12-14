//! VEYRA's music module: search (YouTube, Audius, internet radio), playlist import (YouTube and
//! Spotify links), synced lyrics (LRCLIB), local music files and a loopback server that hosts the
//! YouTube player page and streams local files to the app's audio element.
//!
//! Nothing here runs until the user opens the music player; the rest of VEYRA stays offline.

pub mod audius;
pub mod local;
pub mod lyrics;
pub mod model;
pub mod radio;
pub mod server;
pub mod spotify;
pub mod text;
pub mod youtube;

pub use model::{Imported, LyricLine, Lyrics, Track};

use std::time::Duration;

/// Shared HTTP client (rustls, gzip, timeouts).
#[derive(Clone)]
pub struct Http {
    pub client: reqwest::Client,
}

pub const BROWSER_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
pub const APP_UA: &str = "VEYRA/0.3 (https://github.com/anibro25/veyra)";

impl Http {
    pub fn new() -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .user_agent(BROWSER_UA)
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(8))
            .gzip(true)
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self { client })
    }

    pub(crate) async fn get_json(&self, url: &str, app_ua: bool) -> Result<serde_json::Value, String> {
        let mut req = self.client.get(url);
        if app_ua {
            req = req.header(reqwest::header::USER_AGENT, APP_UA);
        }
        let res = req.send().await.map_err(net_err)?;
        if !res.status().is_success() {
            return Err(format!("{} answered {}", host(url), res.status().as_u16()));
        }
        res.json().await.map_err(|e| format!("Unexpected answer from {}: {e}", host(url)))
    }

    pub(crate) async fn get_text(&self, url: &str) -> Result<String, String> {
        let res = self
            .client
            .get(url)
            .header(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
            .send()
            .await
            .map_err(net_err)?;
        if !res.status().is_success() {
            return Err(format!("{} answered {}", host(url), res.status().as_u16()));
        }
        res.text().await.map_err(net_err)
    }

    pub(crate) async fn post_json(&self, url: &str, body: &serde_json::Value) -> Result<serde_json::Value, String> {
        let res = self
            .client
            .post(url)
            .header(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
            .json(body)
            .send()
            .await
            .map_err(net_err)?;
        if !res.status().is_success() {
            return Err(format!("{} answered {}", host(url), res.status().as_u16()));
        }
        res.json().await.map_err(|e| format!("Unexpected answer from {}: {e}", host(url)))
    }
}

fn host(url: &str) -> &str {
    url.split("://").nth(1).and_then(|r| r.split('/').next()).unwrap_or(url)
}

fn net_err(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "The music service took too long to answer.".into()
    } else if e.is_connect() {
        "Can't reach the internet. Music needs a connection (your documents don't).".into()
    } else {
        e.to_string()
    }
}

/// Every JSON object anywhere under `v` that has the key `key`, as `(object, value-at-key)`.
pub(crate) fn find_all<'a>(v: &'a serde_json::Value, key: &str, out: &mut Vec<&'a serde_json::Value>) {
    match v {
        serde_json::Value::Object(map) => {
            for (k, child) in map {
                if k == key {
                    out.push(child);
                } else {
                    find_all(child, key, out);
                }
            }
        }
        serde_json::Value::Array(items) => {
            for item in items {
                find_all(item, key, out);
            }
        }
        _ => {}
    }
}

/// Text of a YouTube "runs"/"simpleText" object.
pub(crate) fn yt_text(v: &serde_json::Value) -> String {
    if let Some(s) = v.get("simpleText").and_then(|s| s.as_str()) {
        return s.to_string();
    }
    if let Some(runs) = v.get("runs").and_then(|r| r.as_array()) {
        return runs.iter().filter_map(|r| r.get("text").and_then(|t| t.as_str())).collect();
    }
    if let Some(s) = v.get("content").and_then(|s| s.as_str()) {
        return s.to_string();
    }
    v.as_str().unwrap_or_default().to_string()
}
