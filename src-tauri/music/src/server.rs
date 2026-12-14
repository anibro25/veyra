//! A tiny HTTP server on 127.0.0.1, started only when music is used.
//!
//! - `/<token>/player` serves the page that hosts YouTube's official embedded player. YouTube
//!   requires embeds to come from a normal web origin, which the app's own `tauri://` page is not.
//! - `/<token>/file?p=<path>` streams a local music file (with seeking) to the app's audio element.
//!
//! Every URL carries a random token, and only files the user added are served.

use crate::text::decode;
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tiny_http::{Header, Response, StatusCode};

pub const PLAYER_HTML: &str = include_str!("player.html");

pub struct Server {
    pub port: u16,
    pub token: String,
    allowed: Arc<Mutex<HashSet<PathBuf>>>,
}

fn random_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut out = String::new();
    for i in 0..2u64 {
        let mut h = RandomState::new().build_hasher();
        h.write_u64(i);
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("valid header")
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mp3") => "audio/mpeg",
        Some("m4a") | Some("aac") => "audio/mp4",
        Some("flac") => "audio/flac",
        Some("ogg") | Some("oga") | Some("opus") => "audio/ogg",
        Some("wav") => "audio/wav",
        Some("webm") | Some("weba") => "audio/webm",
        _ => "application/octet-stream",
    }
}

/// Parses "bytes=start-end" (end optional) into an inclusive range within `len`.
pub fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    if len == 0 {
        return None;
    }
    let (start, end) = if a.is_empty() {
        let suffix: u64 = b.parse().ok()?;
        (len.saturating_sub(suffix), len - 1)
    } else {
        let start: u64 = a.parse().ok()?;
        let end: u64 = if b.is_empty() { len - 1 } else { b.parse::<u64>().ok()?.min(len - 1) };
        (start, end)
    };
    (start <= end && start < len).then_some((start, end))
}

fn serve_file(req: tiny_http::Request, path: &Path) {
    let Ok(mut file) = File::open(path) else {
        let _ = req.respond(Response::empty(StatusCode(404)));
        return;
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let range = req
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .and_then(|h| parse_range(h.value.as_str(), len));
    let mut headers = vec![
        header("Content-Type", mime(path)),
        header("Accept-Ranges", "bytes"),
        header("Cache-Control", "no-store"),
    ];
    match range {
        Some((start, end)) => {
            if file.seek(SeekFrom::Start(start)).is_err() {
                let _ = req.respond(Response::empty(StatusCode(416)));
                return;
            }
            let count = end - start + 1;
            headers.push(header("Content-Range", &format!("bytes {start}-{end}/{len}")));
            let body = file.take(count);
            let _ = req.respond(Response::new(StatusCode(206), headers, body, Some(count as usize), None));
        }
        None => {
            let _ = req.respond(Response::new(StatusCode(200), headers, file, Some(len as usize), None));
        }
    }
}

impl Server {
    pub fn start() -> Result<Self, String> {
        let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
        let port = server
            .server_addr()
            .to_ip()
            .map(|a| a.port())
            .ok_or("The music player couldn't start.")?;
        let token = random_token();
        let allowed: Arc<Mutex<HashSet<PathBuf>>> = Arc::default();
        let (tok, list) = (token.clone(), allowed.clone());
        std::thread::Builder::new()
            .name("veyra-music-server".into())
            .spawn(move || {
                for req in server.incoming_requests() {
                    let url = req.url().to_string();
                    let (path, query) = url.split_once('?').unwrap_or((url.as_str(), ""));
                    let prefix = format!("/{tok}/");
                    let Some(route) = path.strip_prefix(&prefix) else {
                        let _ = req.respond(Response::empty(StatusCode(404)));
                        continue;
                    };
                    match route {
                        "player" => {
                            let res = Response::from_string(PLAYER_HTML)
                                .with_header(header("Content-Type", "text/html; charset=utf-8"))
                                .with_header(header("Referrer-Policy", "strict-origin-when-cross-origin"))
                                .with_header(header("Cache-Control", "no-store"));
                            let _ = req.respond(res);
                        }
                        "file" => {
                            let requested = query
                                .split('&')
                                .find_map(|kv| kv.strip_prefix("p="))
                                .map(|p| PathBuf::from(decode(p)));
                            let ok = requested
                                .as_ref()
                                .is_some_and(|p| list.lock().map(|l| l.contains(p)).unwrap_or(false));
                            match requested {
                                Some(p) if ok => {
                                    // Files can be large; each one streams on its own thread.
                                    std::thread::spawn(move || serve_file(req, &p));
                                }
                                _ => {
                                    let _ = req.respond(Response::empty(StatusCode(403)));
                                }
                            }
                        }
                        _ => {
                            let _ = req.respond(Response::empty(StatusCode(404)));
                        }
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self { port, token, allowed })
    }

    fn base(&self) -> String {
        format!("http://127.0.0.1:{}/{}", self.port, self.token)
    }

    pub fn player_url(&self) -> String {
        format!("{}/player", self.base())
    }

    /// Allows `path` to be streamed and returns its URL.
    pub fn file_url(&self, path: &Path) -> String {
        if let Ok(mut l) = self.allowed.lock() {
            l.insert(path.to_path_buf());
        }
        format!("{}/file?p={}", self.base(), crate::text::encode(&path.to_string_lossy()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-", 100), Some((0, 99)));
        assert_eq!(parse_range("bytes=10-19", 100), Some((10, 19)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=95-200", 100), Some((95, 99)));
        assert_eq!(parse_range("bytes=200-", 100), None);
    }

    #[test]
    fn serves_only_allowed_files_with_seeking() {
        let server = Server::start().unwrap();
        let path = std::env::temp_dir().join(format!("veyra-serve-{}.mp3", std::process::id()));
        std::fs::write(&path, b"0123456789").unwrap();
        let other = std::env::temp_dir().join("veyra-not-allowed.mp3");
        std::fs::write(&other, b"secret").unwrap();
        let url = server.file_url(&path);
        let get = |u: &str, range: Option<&str>| {
            let rest = u.strip_prefix("http://").unwrap();
            let (hostport, p) = rest.split_once('/').unwrap();
            let mut s = std::net::TcpStream::connect(hostport).unwrap();
            let extra = range.map(|r| format!("Range: {r}\r\n")).unwrap_or_default();
            use std::io::Write;
            write!(s, "GET /{p} HTTP/1.1\r\nHost: {hostport}\r\n{extra}Connection: close\r\n\r\n").unwrap();
            s.set_read_timeout(Some(std::time::Duration::from_secs(5))).unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                match s.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => buf.extend_from_slice(&chunk[..n]),
                }
            }
            String::from_utf8_lossy(&buf).into_owned()
        };
        let full = get(&url, None);
        assert!(full.starts_with("HTTP/1.1 200"), "{full}");
        assert!(full.ends_with("0123456789"));
        let part = get(&url, Some("bytes=3-5"));
        assert!(part.starts_with("HTTP/1.1 206"), "{part}");
        assert!(part.contains("bytes 3-5/10"));
        assert!(part.ends_with("345"));
        let denied = get(&url.replace(&crate::text::encode(&path.to_string_lossy()), &crate::text::encode(&other.to_string_lossy())), None);
        assert!(denied.starts_with("HTTP/1.1 403"), "{denied}");
        let player = get(&server.player_url(), None);
        assert!(player.contains("iframe_api"));
        let wrong_token = get(&server.player_url().replace(&server.token, "nope"), None);
        assert!(wrong_token.starts_with("HTTP/1.1 404"));
        std::fs::remove_file(&path).ok();
        std::fs::remove_file(&other).ok();
    }
}
