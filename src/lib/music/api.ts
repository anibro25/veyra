// Typed wrappers around the Rust music commands.
import { invoke } from "@tauri-apps/api/core";

export type TrackSource = "youtube" | "audius" | "radio" | "local" | "match";

export interface Track {
  source: TrackSource;
  /** Video id, Audius id, station id, file path, or a key for songs matched at play time. */
  id: string;
  title: string;
  artist: string;
  /** Seconds; 0 when unknown or live. */
  duration: number;
  artwork: string | null;
  url: string | null;
}

export interface LyricLine {
  time: number;
  text: string;
}

export interface Lyrics {
  synced: LyricLine[];
  plain: string | null;
  instrumental: boolean;
  source: string;
}

export interface Imported {
  name: string;
  tracks: Track[];
}

export interface PlaylistRow {
  id: string;
  name: string;
  data: string;
  updated: number;
}

export const musicApi = {
  search: (source: "youtube" | "audius" | "radio" | "radio-name", query: string) =>
    invoke<Track[]>("music_search", { source, query }),
  trending: (genre: string | null) => invoke<Track[]>("music_trending", { genre }),
  importLink: (link: string) => invoke<Imported>("music_import", { link }),
  match: (title: string, artist: string, duration: number) => invoke<Track>("music_match", { title, artist, duration }),
  lyrics: (title: string, artist: string, duration: number, path: string | null, online: boolean) =>
    invoke<Lyrics | null>("music_lyrics", { title, artist, duration, path, online }),
  playerUrl: () => invoke<string>("music_player_url"),
  scan: (dir: string) => invoke<Track[]>("music_scan", { dir }),
  readFiles: (paths: string[]) => invoke<Track[]>("music_read_files", { paths }),
  fileUrl: (path: string) => invoke<string>("music_file_url", { path }),
  artwork: (path: string) => invoke<string | null>("music_artwork", { path }),
  playlists: () => invoke<PlaylistRow[]>("music_playlists"),
  savePlaylist: (id: string, name: string, data: string) => invoke<void>("music_save_playlist", { id, name, data }),
  deletePlaylist: (id: string) => invoke<void>("music_delete_playlist", { id }),
};

/** True for text that looks like a YouTube or Spotify link rather than a search. */
export function isMusicLink(text: string): boolean {
  const t = text.trim();
  return /^(https?:\/\/)?([\w-]+\.)*(youtube\.com|youtu\.be|spotify\.com)\//i.test(t) || /^spotify:/i.test(t);
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function trackKey(t: Track): string {
  return `${t.source}:${t.id}`;
}
