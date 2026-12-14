//! Pure text helpers: durations, cleaning video titles, LRC lyrics and link parsing.

use crate::model::LyricLine;

/// "3:45", "1:02:03" or "225" to seconds. Unknown formats give 0.
pub fn parse_duration(s: &str) -> f64 {
    let s = s.trim();
    if s.is_empty() {
        return 0.0;
    }
    let mut total = 0.0;
    for part in s.split(':') {
        match part.trim().parse::<f64>() {
            Ok(v) => total = total * 60.0 + v,
            Err(_) => return 0.0,
        }
    }
    total
}

const NOISE: &[&str] = &[
    "official", "video", "audio", "lyric", "lyrics", "visualizer", "visualiser", "hd", "hq", "4k",
    "mv", "m/v", "remaster", "remastered", "explicit", "clean", "color coded", "eng sub", "full song",
    "music video", "performance video", "out now", "premiere",
];

fn is_noise(segment: &str) -> bool {
    let lower = segment.to_lowercase();
    if lower.starts_with("feat") || lower.starts_with("ft.") || lower.starts_with("ft ") {
        return true;
    }
    NOISE.iter().any(|w| {
        lower == *w
            || lower.split(|c: char| !c.is_alphanumeric() && c != '/').any(|t| t == *w)
            || (w.contains(' ') && lower.contains(w))
    })
}

/// Removes "(Official Video)", "[4K]", "【MV】", "(feat. X)" and similar segments.
pub fn strip_noise(title: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = title.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let close = match chars[i] {
            '(' => Some(')'),
            '[' => Some(']'),
            '【' => Some('】'),
            _ => None,
        };
        if let Some(close) = close {
            if let Some(len) = chars[i + 1..].iter().position(|&c| c == close) {
                let inner: String = chars[i + 1..i + 1 + len].iter().collect();
                if is_noise(&inner) {
                    i += len + 2;
                    continue;
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    // "Song ft. Someone" without brackets.
    let lower = out.to_lowercase();
    for marker in [" ft. ", " feat. ", " ft ", " featuring "] {
        if let Some(pos) = lower.find(marker) {
            out.truncate(pos);
            break;
        }
    }
    tidy(&out)
}

fn tidy(s: &str) -> String {
    let collapsed = s.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed
        .trim_matches(|c: char| c.is_whitespace() || c == '-' || c == '|' || c == '"' || c == '“' || c == '”')
        .to_string()
}

/// Channel name as an artist: "Artist - Topic", "ArtistVEVO", "Artist Official".
pub fn clean_channel(channel: &str) -> String {
    let mut c = channel.trim().to_string();
    for suffix in [" - Topic", "VEVO", " Official", " official", " Music"] {
        if c.ends_with(suffix) && c.len() > suffix.len() {
            c.truncate(c.len() - suffix.len());
        }
    }
    tidy(&c)
}

/// Splits a video title into (song title, artist) for lyrics lookups and display.
pub fn clean_title(raw: &str, channel: &str) -> (String, String) {
    let base = raw.split(" | ").next().unwrap_or(raw);
    let base = strip_noise(base);
    for sep in [" - ", " – ", " — ", " ~ "] {
        if let Some(pos) = base.find(sep) {
            let artist = tidy(&base[..pos]);
            let title = tidy(&base[pos + sep.len()..]);
            if !artist.is_empty() && !title.is_empty() {
                return (title, artist);
            }
        }
    }
    (base, clean_channel(channel))
}

fn parse_stamp(stamp: &str) -> Option<f64> {
    // mm:ss, mm:ss.xx, mm:ss:xx (hundredths) or h:mm:ss.xx
    let parts: Vec<&str> = stamp.trim().split(':').collect();
    let nums = parts
        .iter()
        .map(|p| p.trim().replace(',', ".").parse::<f64>().ok())
        .collect::<Option<Vec<f64>>>()?;
    match nums.len() {
        2 => Some(nums[0] * 60.0 + nums[1]),
        3 if !stamp.contains('.') && parts[2].trim().len() == 2 => Some(nums[0] * 60.0 + nums[1] + nums[2] / 100.0),
        3 => Some(nums[0] * 3600.0 + nums[1] * 60.0 + nums[2]),
        _ => None,
    }
}

/// Parses LRC text into time-sorted lines. Lines with several stamps appear once per stamp.
pub fn parse_lrc(text: &str) -> Vec<LyricLine> {
    let mut offset = 0.0;
    let mut lines = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = Vec::new();
        while rest.starts_with('[') {
            let Some(end) = rest.find(']') else { break };
            let tag = &rest[1..end];
            if let Some(t) = parse_stamp(tag) {
                stamps.push(t);
            } else if let Some(v) = tag.strip_prefix("offset:") {
                offset = v.trim().parse::<f64>().unwrap_or(0.0) / 1000.0;
            }
            rest = rest[end + 1..].trim_start();
        }
        // Enhanced LRC word stamps <mm:ss.xx> are dropped from the text.
        let mut text = String::new();
        let mut skipping = false;
        for c in rest.chars() {
            match c {
                '<' => skipping = true,
                '>' if skipping => skipping = false,
                _ if !skipping => text.push(c),
                _ => {}
            }
        }
        let text = text.trim().to_string();
        for t in stamps {
            lines.push(LyricLine { time: (t - offset).max(0.0), text: text.clone() });
        }
    }
    lines.sort_by(|a, b| a.time.partial_cmp(&b.time).unwrap_or(std::cmp::Ordering::Equal));
    lines
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    let query = query.split('#').next().unwrap_or(query);
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key && !v.is_empty()).then(|| v.to_string())
    })
}

fn valid_id(id: &str, len: usize) -> bool {
    id.len() == len && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Video id from youtube.com/watch?v=, youtu.be/, /shorts/, /embed/, music.youtube.com or a bare id.
pub fn youtube_video_id(url: &str) -> Option<String> {
    let u = url.trim();
    if valid_id(u, 11) {
        return Some(u.to_string());
    }
    if !u.contains("youtu") {
        return None;
    }
    if let Some(v) = query_param(u, "v") {
        let v: String = v.chars().take(11).collect();
        return valid_id(&v, 11).then_some(v);
    }
    for marker in ["youtu.be/", "/shorts/", "/embed/", "/live/"] {
        if let Some(pos) = u.find(marker) {
            let id: String = u[pos + marker.len()..].chars().take(11).collect();
            if valid_id(&id, 11) {
                return Some(id);
            }
        }
    }
    None
}

/// Playlist id from any YouTube URL with list=.
pub fn youtube_playlist_id(url: &str) -> Option<String> {
    if !url.contains("youtu") {
        return None;
    }
    query_param(url, "list").filter(|l| l.len() >= 10 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
}

/// ("playlist" | "album" | "track" | "artist", id) from an open.spotify.com URL or spotify: URI.
pub fn spotify_ref(url: &str) -> Option<(String, String)> {
    let u = url.trim();
    let parts: Vec<&str> = if let Some(rest) = u.strip_prefix("spotify:") {
        rest.split(':').collect()
    } else if let Some(pos) = u.find("open.spotify.com/") {
        let path = &u[pos + "open.spotify.com/".len()..];
        let path = path.split(['?', '#']).next().unwrap_or(path);
        path.split('/').filter(|p| !p.is_empty() && !p.starts_with("intl-") && *p != "embed").collect()
    } else {
        return None;
    };
    if parts.len() < 2 {
        return None;
    }
    let kind = parts[0];
    let id = parts[1];
    let ok_kind = matches!(kind, "playlist" | "album" | "track" | "artist");
    let ok_id = id.len() >= 16 && id.chars().all(|c| c.is_ascii_alphanumeric());
    (ok_kind && ok_id).then(|| (kind.to_string(), id.to_string()))
}

/// Lower-case alphanumeric words, for loose comparisons.
pub fn words(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| w.to_string())
        .collect()
}

/// Share of `needle`'s words found in `hay` (0..1).
pub fn overlap(needle: &str, hay: &str) -> f64 {
    let n = words(needle);
    if n.is_empty() {
        return 0.0;
    }
    let h = words(hay);
    let hits = n.iter().filter(|w| h.contains(w)).count();
    hits as f64 / n.len() as f64
}

/// Minimal percent-encoding for query values.
pub fn encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub fn decode(s: &str) -> String {
    fn hex(b: u8) -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    }
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durations() {
        assert_eq!(parse_duration("3:45"), 225.0);
        assert_eq!(parse_duration("1:02:03"), 3723.0);
        assert_eq!(parse_duration("LIVE"), 0.0);
    }

    #[test]
    fn titles() {
        assert_eq!(
            clean_title("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO"),
            ("Blinding Lights".into(), "The Weeknd".into())
        );
        assert_eq!(
            clean_title("Blinding Lights", "The Weeknd - Topic"),
            ("Blinding Lights".into(), "The Weeknd".into())
        );
        assert_eq!(
            clean_title("Arijit Singh – Tum Hi Ho [Full Song] (feat. Someone) | Aashiqui 2", "T-Series"),
            ("Tum Hi Ho".into(), "Arijit Singh".into())
        );
        assert_eq!(clean_title("Song (Live at Wembley)", "Band"), ("Song (Live at Wembley)".into(), "Band".into()));
    }

    #[test]
    fn noise() {
        assert_eq!(strip_noise("VOGUE (feat. Tame Impala & FKA Twigs)"), "VOGUE");
        assert_eq!(strip_noise("Global Warming (feat. Sensato)"), "Global Warming");
        assert_eq!(strip_noise("Shape of You [Official Lyric Video]"), "Shape of You");
    }

    #[test]
    fn lrc() {
        let l = parse_lrc("[ar:Someone]\n[00:12.50]Hello\n[00:05.00][01:00.00]Again\n[offset:500]\n[00:20]<00:20.10>Word <00:20.50>by");
        let texts: Vec<_> = l.iter().map(|x| (x.time, x.text.as_str())).collect();
        assert_eq!(texts[0].1, "Again");
        assert!((texts[0].0 - 5.0).abs() < 1e-9);
        assert_eq!(texts[1].1, "Hello");
        assert_eq!(texts.last().unwrap().1, "Again");
        assert!(texts.iter().any(|(t, s)| *s == "Word by" && (*t - 19.5).abs() < 1e-9));
    }

    #[test]
    fn links() {
        assert_eq!(youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_video_id("https://youtu.be/dQw4w9WgXcQ?si=x").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_video_id("https://music.youtube.com/watch?v=dQw4w9WgXcQ").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_playlist_id("https://www.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG").as_deref(), Some("PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG"));
        assert_eq!(
            spotify_ref("https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc"),
            Some(("playlist".into(), "37i9dQZF1DXcBWIGoYBM5M".into()))
        );
        assert_eq!(spotify_ref("spotify:album:4aawyAB9vmqN3uQ7FjRGTy"), Some(("album".into(), "4aawyAB9vmqN3uQ7FjRGTy".into())));
        assert_eq!(spotify_ref("https://example.com"), None);
    }

    #[test]
    fn coding() {
        assert_eq!(decode(&encode("C:\\Music\\Ä b.mp3")), "C:\\Music\\Ä b.mp3");
        assert!(overlap("blinding lights", "The Weeknd - Blinding Lights (Official Audio)") > 0.99);
    }
}
