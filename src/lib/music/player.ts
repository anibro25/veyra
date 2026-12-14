// The music player: queue, playback engines (YouTube's embedded player for videos, an <audio>
// element for Audius, radio and local files), lyrics, and the saved session.
import { create } from "zustand";
import { backend, errorMessage } from "../backend";
import { toast, updateSetting, useApp } from "../../store/app";
import { musicApi, trackKey, type Lyrics, type Track } from "./api";

export type MusicTab = "now" | "search" | "library" | "radio" | "files";
export type Repeat = "off" | "all" | "one";
export type PlayStatus = "idle" | "loading" | "playing" | "paused";

export interface LyricsState {
  key: string;
  state: "loading" | "ready" | "none" | "error";
  data: Lyrics | null;
}

interface MusicState {
  queue: Track[];
  index: number;
  status: PlayStatus;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: Repeat;
  volume: number;
  muted: boolean;
  error: string | null;
  open: boolean;
  tab: MusicTab;
  view: "lyrics" | "queue";
  lyrics: LyricsState | null;
}

export const useMusic = create<MusicState>(() => ({
  queue: [],
  index: -1,
  status: "idle",
  position: 0,
  duration: 0,
  shuffle: false,
  repeat: "off",
  volume: 70,
  muted: false,
  error: null,
  open: false,
  tab: "now",
  view: "lyrics",
  lyrics: null,
}));

const set = useMusic.setState;
const get = useMusic.getState;
const settings = () => useApp.getState().settings;

export function currentTrack(): Track | null {
  const s = get();
  return s.queue[s.index] ?? null;
}

export function openMusic(tab?: MusicTab) {
  set((s) => ({ open: true, tab: tab ?? (s.queue.length ? s.tab : settings().musicOnline ? "search" : s.tab) }));
}

export function toggleMusicPanel() {
  if (get().open) set({ open: false });
  else openMusic();
}

// ---------------------------------------------------------------- engines

type Engine = "youtube" | "audio" | null;
let engine: Engine = null;
let playToken = 0;
let failures = 0;
const retried = new Set<string>();

function requireOnline() {
  if (!settings().musicOnline) throw new Error("Turn on online music in the Music panel to play this.");
}

function effectiveVolume() {
  return Math.max(0, Math.min(100, get().volume));
}

// ---- <audio> for Audius, radio and local files

let audio: HTMLAudioElement | null = null;
let lastSavedAt = 0;

function getAudio(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = "auto";
  const mine = () => engine === "audio" && a === audio;
  a.addEventListener("timeupdate", () => {
    if (!mine()) return;
    set({ position: a.currentTime });
    persistPositionSometimes();
  });
  a.addEventListener("durationchange", () => {
    if (mine() && Number.isFinite(a.duration)) set({ duration: a.duration });
  });
  a.addEventListener("playing", () => {
    if (!mine()) return;
    failures = 0;
    set({ status: "playing", error: null });
  });
  a.addEventListener("waiting", () => mine() && set({ status: "loading" }));
  a.addEventListener("pause", () => {
    if (mine() && !a.ended) set({ status: "paused" });
  });
  a.addEventListener("ended", () => mine() && onEnded());
  a.addEventListener("error", () => {
    if (!mine() || !a.src) return;
    const t = currentTrack();
    failCurrent(t?.source === "radio" ? "This station isn't broadcasting right now." : "This song couldn't be played.");
  });
  audio = a;
  return a;
}

function stopAudio() {
  if (!audio) return;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

// ---- YouTube's embedded player, hosted on VEYRA's local player page

let ytHost: HTMLDivElement | null = null;
let ytFrame: HTMLIFrameElement | null = null;
let ytOrigin = "";
let ytReady: Promise<void> | null = null;
let ytResolve: (() => void) | null = null;
let ytReject: ((e: Error) => void) | null = null;
let currentVideo = "";

function hostElement(): HTMLDivElement {
  if (ytHost) return ytHost;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.className = "veyra-yt-host";
  document.body.appendChild(host);
  ytHost = host;
  layoutVideo();
  return host;
}

function ensureYouTube(): Promise<void> {
  if (ytReady) return ytReady;
  const promise = (async () => {
    const url = await musicApi.playerUrl();
    ytOrigin = new URL(url).origin;
    const frame = document.createElement("iframe");
    frame.title = "YouTube player";
    frame.allow = "autoplay; encrypted-media; picture-in-picture";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.src = url;
    hostElement().replaceChildren(frame);
    ytFrame = frame;
    await new Promise<void>((resolve, reject) => {
      ytResolve = resolve;
      ytReject = reject;
      window.setTimeout(() => reject(new Error("YouTube didn't load. Check your internet connection.")), 25000);
    });
  })();
  ytReady = promise;
  promise.catch(() => {
    ytReady = null;
    ytFrame?.remove();
    ytFrame = null;
  });
  return promise;
}

function post(message: Record<string, unknown>) {
  ytFrame?.contentWindow?.postMessage({ veyra: "yt", ...message }, ytOrigin || "*");
}

function stopYouTube() {
  if (ytFrame && engine === "youtube") post({ cmd: "pause" });
  currentVideo = "";
}

interface YtMessage {
  veyra: "yt";
  ev: "loaded" | "ready" | "state" | "time" | "ended" | "error";
  state?: number;
  time?: number;
  duration?: number;
  id?: string;
  code?: number | string;
}

window.addEventListener("message", (e: MessageEvent) => {
  if (!ytFrame || e.source !== ytFrame.contentWindow) return;
  const m = e.data as YtMessage;
  if (!m || m.veyra !== "yt") return;
  if (m.ev === "ready") {
    ytResolve?.();
    ytResolve = null;
    return;
  }
  if (m.ev === "error" && m.code === "network") {
    ytReject?.(new Error("YouTube couldn't be reached. Check your internet connection."));
    return;
  }
  if (engine !== "youtube") return;
  if (m.id && currentVideo && m.id !== currentVideo) return;
  switch (m.ev) {
    case "time": {
      const patch: Partial<MusicState> = { position: m.time ?? 0 };
      if (m.duration && m.duration > 0) patch.duration = m.duration;
      if (m.state === 1) patch.status = "playing";
      else if (m.state === 2 || m.state === 5) patch.status = "paused";
      else if (m.state === 3) patch.status = "loading";
      if (m.state === 1 && get().status !== "playing") failures = 0;
      set(patch);
      persistPositionSometimes();
      break;
    }
    case "ended":
      onEnded();
      break;
    case "error":
      void onYouTubeError(Number(m.code));
      break;
  }
});

// ---- video placement: hidden by default, shown over a slot in the music panel

let slot: HTMLElement | null = null;
let slotFrame = 0;

export function setVideoSlot(el: HTMLElement | null) {
  slot = el;
  layoutVideo();
}

function layoutVideo() {
  cancelAnimationFrame(slotFrame);
  const host = ytHost;
  if (!host) return;
  if (slot && slot.isConnected && engine === "youtube") {
    const r = slot.getBoundingClientRect();
    host.classList.add("is-shown");
    host.style.left = `${r.left}px`;
    host.style.top = `${r.top}px`;
    host.style.width = `${r.width}px`;
    host.style.height = `${r.height}px`;
    slotFrame = requestAnimationFrame(layoutVideo);
  } else {
    host.classList.remove("is-shown");
    host.style.removeProperty("left");
    host.style.removeProperty("top");
    host.style.removeProperty("width");
    host.style.removeProperty("height");
  }
}

// ---------------------------------------------------------------- playback

async function resolveMatch(t: Track): Promise<Track> {
  const found = await musicApi.match(t.title, t.artist, t.duration);
  return { ...found, title: t.title, artist: t.artist || found.artist, artwork: t.artwork ?? found.artwork };
}

function replaceCurrent(t: Track) {
  set((s) => {
    const queue = s.queue.slice();
    queue[s.index] = t;
    return { queue };
  });
  saveSoon();
}

async function startCurrent(autoplay = true, at = 0) {
  const token = ++playToken;
  let t = currentTrack();
  if (!t) {
    stopAll();
    return;
  }
  set({ status: autoplay ? "loading" : "paused", position: at, duration: t.duration || 0, error: null });
  updateMediaSession(t);
  try {
    if (t.source === "match") {
      requireOnline();
      t = await resolveMatch(t);
      if (token !== playToken) return;
      replaceCurrent(t);
    }
    void loadLyrics(t);
    if (t.source === "youtube") {
      requireOnline();
      stopAudio();
      engine = "youtube";
      currentVideo = t.id;
      await ensureYouTube();
      if (token !== playToken) return;
      layoutVideo();
      post({ cmd: "volume", volume: effectiveVolume(), muted: get().muted });
      post({ cmd: "load", id: t.id, start: at, volume: effectiveVolume(), autoplay });
    } else {
      if (t.source !== "local") requireOnline();
      stopYouTube();
      engine = "audio";
      layoutVideo();
      const a = getAudio();
      const src = t.source === "local" ? await musicApi.fileUrl(t.id) : t.url;
      if (token !== playToken) return;
      if (!src) throw new Error("This item has nothing to play.");
      a.src = src;
      a.volume = effectiveVolume() / 100;
      a.muted = get().muted;
      if (at > 0) a.addEventListener("loadedmetadata", () => (a.currentTime = at), { once: true });
      if (autoplay) await a.play();
    }
  } catch (e) {
    if (token !== playToken) return;
    failCurrent(errorMessage(e));
  }
}

function failCurrent(message: string) {
  failures++;
  set({ status: "paused", error: message });
  const { queue } = get();
  if (queue.length > 1 && failures < 4) {
    toast(`${message} Skipping…`, "error");
    window.setTimeout(() => next(true), 1200);
  } else {
    toast(message, "error");
  }
}

async function onYouTubeError(code: number) {
  const t = currentTrack();
  if (!t || t.source !== "youtube") return;
  const key = trackKey(t);
  // 100: removed/private; 101/150: the owner blocked embedding; 153: player configuration.
  // Another upload of the same song (often the artist's "Topic" audio) usually plays fine.
  if ([100, 101, 150, 153].includes(code) && !retried.has(key)) {
    retried.add(key);
    try {
      const alt = await musicApi.match(t.title, t.artist, t.duration);
      if (currentTrack() === t && alt.id !== t.id) {
        replaceCurrent({ ...alt, title: t.title, artist: t.artist });
        void startCurrent(true, 0);
        return;
      }
    } catch {
      /* fall through */
    }
  }
  failCurrent(code === 101 || code === 150 ? "This video can only be played on YouTube." : "This video couldn't be played.");
}

function onEnded() {
  if (get().repeat === "one") {
    seek(0);
    resume();
    return;
  }
  next(true);
}

function stopAll() {
  playToken++;
  stopAudio();
  stopYouTube();
  engine = null;
  layoutVideo();
  set({ status: "idle", position: 0, duration: 0 });
}

function playIndex(i: number, autoplay = true) {
  set({ index: i });
  void startCurrent(autoplay, 0);
  saveSoon();
}

// ---------------------------------------------------------------- public actions

export function playTracks(tracks: Track[], start = 0, shuffled = false) {
  if (!tracks.length) return;
  const queue = tracks.slice();
  const index = shuffled ? Math.floor(Math.random() * queue.length) : Math.max(0, Math.min(start, queue.length - 1));
  set({ queue, shuffle: shuffled || get().shuffle });
  playIndex(index);
}

/** Plays `track` right away, keeping the rest of the queue after it. */
export function playNow(track: Track) {
  const { queue, index } = get();
  if (!queue.length) return playTracks([track]);
  const at = index + 1;
  set({ queue: [...queue.slice(0, at), track, ...queue.slice(at)] });
  playIndex(at);
}

export function playNext(tracks: Track[]) {
  const { queue, index } = get();
  if (!queue.length) return playTracks(tracks);
  const at = index + 1;
  set({ queue: [...queue.slice(0, at), ...tracks, ...queue.slice(at)] });
  saveSoon();
  toast(tracks.length === 1 ? `“${tracks[0].title}” plays next` : `${tracks.length} songs play next`, "success");
}

export function enqueue(tracks: Track[]) {
  const { queue } = get();
  if (!queue.length) return playTracks(tracks);
  set({ queue: [...queue, ...tracks] });
  saveSoon();
  toast(tracks.length === 1 ? `Added “${tracks[0].title}” to the queue` : `Added ${tracks.length} songs to the queue`, "success");
}

export function playAt(i: number) {
  if (i >= 0 && i < get().queue.length) playIndex(i);
}

export function removeAt(i: number) {
  const { queue, index } = get();
  if (i < 0 || i >= queue.length) return;
  const rest = queue.filter((_, k) => k !== i);
  if (!rest.length) return clearQueue();
  if (i < index) set({ queue: rest, index: index - 1 });
  else if (i > index) set({ queue: rest });
  else {
    const wasPlaying = get().status === "playing" || get().status === "loading";
    set({ queue: rest, index: Math.min(i, rest.length - 1) });
    void startCurrent(wasPlaying, 0);
  }
  saveSoon();
}

export function moveItem(from: number, to: number) {
  const { queue, index } = get();
  if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
  const q = queue.slice();
  const [item] = q.splice(from, 1);
  q.splice(to, 0, item);
  let ni = index;
  if (from === index) ni = to;
  else if (from < index && to >= index) ni--;
  else if (from > index && to <= index) ni++;
  set({ queue: q, index: ni });
  saveSoon();
}

export function clearQueue() {
  stopAll();
  set({ queue: [], index: -1, lyrics: null, error: null });
  saveSoon();
}

export function pause() {
  if (engine === "youtube") post({ cmd: "pause" });
  else if (engine === "audio") audio?.pause();
  set({ status: "paused" });
  saveSoon();
}

export function resume() {
  const s = get();
  if (!currentTrack()) {
    if (s.queue.length) playIndex(0);
    return;
  }
  if (engine === null) {
    void startCurrent(true, s.position);
    return;
  }
  if (engine === "youtube") post({ cmd: "play" });
  else audio?.play().catch((e) => failCurrent(errorMessage(e)));
  set({ status: "loading" });
}

export function togglePlay() {
  const { status } = get();
  if (status === "playing" || status === "loading") pause();
  else resume();
}

export function next(auto = false) {
  const s = get();
  const len = s.queue.length;
  if (!len) return;
  let i: number;
  if (s.shuffle && len > 1) {
    do i = Math.floor(Math.random() * len);
    while (i === s.index);
    shuffleHistory.push(s.index);
  } else {
    i = s.index + 1;
  }
  if (i >= len) {
    if (s.repeat === "all" || !auto) i = 0;
    else {
      // End of the queue: stop on the last song.
      pause();
      seek(0);
      return;
    }
  }
  playIndex(i);
}

const shuffleHistory: number[] = [];

export function previous() {
  const s = get();
  if (!s.queue.length) return;
  if (s.position > 4 && currentTrack()?.source !== "radio") {
    seek(0);
    return;
  }
  let i = s.shuffle && shuffleHistory.length ? shuffleHistory.pop()! : s.index - 1;
  if (i < 0) i = s.repeat === "all" ? s.queue.length - 1 : 0;
  playIndex(Math.min(i, s.queue.length - 1));
}

export function seek(time: number) {
  const t = Math.max(0, time);
  if (engine === "youtube") post({ cmd: "seek", time: t });
  else if (engine === "audio" && audio) audio.currentTime = t;
  set({ position: t });
}

let volumeTimer = 0;
export function setVolume(v: number) {
  const volume = Math.round(Math.max(0, Math.min(100, v)));
  set({ volume, muted: volume === 0 ? get().muted : false });
  applyVolume();
  window.clearTimeout(volumeTimer);
  volumeTimer = window.setTimeout(() => updateSetting("musicVolume", volume), 400);
}

export function toggleMute() {
  set((s) => ({ muted: !s.muted }));
  applyVolume();
}

function applyVolume() {
  const { volume, muted } = get();
  if (audio) {
    audio.volume = volume / 100;
    audio.muted = muted;
  }
  if (ytFrame) post({ cmd: "volume", volume, muted });
}

export function setShuffle(on: boolean) {
  set({ shuffle: on });
  shuffleHistory.length = 0;
  saveSoon();
}

export function cycleRepeat() {
  set((s) => ({ repeat: s.repeat === "off" ? "all" : s.repeat === "all" ? "one" : "off" }));
  saveSoon();
}

// ---------------------------------------------------------------- lyrics

const lyricsCache = new Map<string, Lyrics | null>();

function lyricsKey(t: Track) {
  return `${t.title.toLowerCase()}|${t.artist.toLowerCase()}`;
}

async function loadLyrics(t: Track) {
  if (t.source === "radio") {
    set({ lyrics: null });
    return;
  }
  const key = lyricsKey(t);
  if (lyricsCache.has(key)) {
    const data = lyricsCache.get(key) ?? null;
    set({ lyrics: { key, state: data ? "ready" : "none", data } });
    return;
  }
  set({ lyrics: { key, state: "loading", data: null } });
  try {
    const data = await musicApi.lyrics(t.title, t.artist, t.duration, t.source === "local" ? t.id : null, settings().musicOnline);
    lyricsCache.set(key, data);
    if (get().lyrics?.key === key) set({ lyrics: { key, state: data ? "ready" : "none", data } });
  } catch {
    if (get().lyrics?.key === key) set({ lyrics: { key, state: "error", data: null } });
  }
}

export function retryLyrics() {
  const t = currentTrack();
  if (!t) return;
  lyricsCache.delete(lyricsKey(t));
  void loadLyrics(t);
}

// ---------------------------------------------------------------- media keys & session

function updateMediaSession(t: Track) {
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === "undefined") return;
  try {
    ms.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      artwork: t.artwork && !t.artwork.startsWith("data:") ? [{ src: t.artwork, sizes: "320x180" }] : [],
    });
  } catch {
    /* ignore */
  }
}

function setupMediaKeys() {
  const ms = navigator.mediaSession;
  if (!ms) return;
  const bind = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      /* unsupported action */
    }
  };
  bind("play", () => resume());
  bind("pause", () => pause());
  bind("nexttrack", () => next());
  bind("previoustrack", () => previous());
  bind("seekto", (d) => d.seekTime !== undefined && seek(d.seekTime));
}

const SESSION_KEY = "musicSession";
let saveTimer = 0;

function saveSoon() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveSession, 800);
}

function persistPositionSometimes() {
  const now = Date.now();
  if (now - lastSavedAt > 10000) {
    lastSavedAt = now;
    saveSoon();
  }
}

function saveSession() {
  const { queue, index, position, shuffle, repeat } = get();
  const data = { queue: queue.slice(0, 1500), index: Math.min(index, 1499), position: Math.floor(position), shuffle, repeat };
  backend.setSetting(SESSION_KEY, JSON.stringify(data)).catch(() => undefined);
}

/** Restores the last queue (paused) and wires up media keys. Called once at startup. */
export async function initMusic() {
  setupMediaKeys();
  const st = settings();
  set({ volume: st.musicVolume, view: st.musicShowLyrics ? "lyrics" : "queue" });
  if (!st.musicResume) return;
  try {
    const raw = (await backend.getSettings())[SESSION_KEY];
    if (!raw) return;
    const data = JSON.parse(raw) as { queue?: Track[]; index?: number; position?: number; shuffle?: boolean; repeat?: Repeat };
    const queue = Array.isArray(data.queue) ? data.queue.filter((t) => t && typeof t.id === "string" && typeof t.source === "string") : [];
    if (!queue.length) return;
    const index = Math.max(0, Math.min(data.index ?? 0, queue.length - 1));
    set({
      queue,
      index,
      position: data.position ?? 0,
      duration: queue[index].duration || 0,
      shuffle: !!data.shuffle,
      repeat: data.repeat === "all" || data.repeat === "one" ? data.repeat : "off",
      status: "paused",
    });
    updateMediaSession(queue[index]);
    void loadLyrics(queue[index]);
  } catch {
    /* a broken saved session is simply ignored */
  }
}

/** Saves right away (window closing). */
export function flushMusicSession() {
  window.clearTimeout(saveTimer);
  if (get().queue.length || get().index !== -1) saveSession();
}
