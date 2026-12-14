import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AudioLines,
  FolderOpen,
  FolderPlus,
  Globe,
  Headphones,
  Library,
  Link2,
  ListEnd,
  ListMusic,
  ListPlus,
  LoaderCircle,
  MicVocal,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Save,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Video,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { errorMessage } from "../../lib/backend";
import { confirmDialog, promptDialog, toast, updateSetting, useApp } from "../../store/app";
import { uid } from "../../lib/types";
import { formatTime, isMusicLink, musicApi, type Imported, type Track } from "../../lib/music/api";
import {
  clearQueue,
  cycleRepeat,
  enqueue,
  moveItem,
  next,
  playAt,
  playNext,
  playNow,
  playTracks,
  previous,
  removeAt,
  retryLyrics,
  seek,
  setShuffle,
  setVideoSlot,
  setVolume,
  toggleMute,
  togglePlay,
  useMusic,
  type MusicTab,
} from "../../lib/music/player";
import { useMusicUi } from "../../lib/music/ui";
import { Button, IconButton, cx } from "../ui/controls";

const ui = useMusicUi.setState;

export function MusicPanel() {
  const open = useMusic((s) => s.open);
  if (!open) return null;
  return <Panel />;
}

const TABS: Array<{ id: MusicTab; label: string; icon: ReactNode }> = [
  { id: "now", label: "Playing", icon: <AudioLines size={14} /> },
  { id: "search", label: "Search", icon: <Search size={14} /> },
  { id: "library", label: "Playlists", icon: <Library size={14} /> },
  { id: "radio", label: "Radio", icon: <Radio size={14} /> },
  { id: "files", label: "My music", icon: <FolderOpen size={14} /> },
];

function Panel() {
  const tab = useMusic((s) => s.tab);
  const online = useApp((s) => s.settings.musicOnline);
  const needsOnline = tab === "search" || tab === "library" || tab === "radio";
  return (
    <section
      role="dialog"
      aria-label="Music"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          useMusic.setState({ open: false });
        }
      }}
      className="anim-pop fixed right-2 z-[65] flex w-[min(400px,calc(100vw-16px))] flex-col overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
      style={{ top: "calc(var(--tab-h) + 16px)", height: "min(660px, calc(100vh - var(--tab-h) - 28px))" }}
    >
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2">
        <Headphones size={16} className="ml-1 text-accent" />
        <nav className="ml-1 flex min-w-0 flex-1 gap-0.5" aria-label="Music sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => useMusic.setState({ tab: t.id })}
              title={t.label}
              aria-label={t.label}
              className={cx(
                "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors",
                tab === t.id ? "bg-hover font-medium text-text" : "text-muted hover:bg-hover hover:text-text",
              )}
            >
              {t.icon}
              {tab === t.id && <span>{t.label}</span>}
            </button>
          ))}
        </nav>
        <IconButton label="Close music (Esc)" size="sm" onClick={() => useMusic.setState({ open: false })}>
          <X size={15} />
        </IconButton>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        {needsOnline && !online ? (
          <OnlineGate />
        ) : tab === "now" ? (
          <NowPlaying />
        ) : tab === "search" ? (
          <SearchTab />
        ) : tab === "library" ? (
          <LibraryTab />
        ) : tab === "radio" ? (
          <RadioTab />
        ) : (
          <FilesTab />
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- shared pieces

function Spinner({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-muted">
      <LoaderCircle size={15} className="animate-spin" /> {label}
    </div>
  );
}

function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">{icon}</div>
      <div className="text-[13px] font-medium">{title}</div>
      {children && <div className="mt-1 text-[12px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

const localArt = new Map<string, string | null>();

function useArtwork(track: Track | null): string | null {
  const [art, setArt] = useState<string | null>(() => (track ? track.artwork ?? localArt.get(track.id) ?? null : null));
  useEffect(() => {
    if (!track) return setArt(null);
    if (track.artwork) return setArt(track.artwork);
    if (track.source !== "local") return setArt(null);
    if (localArt.has(track.id)) return setArt(localArt.get(track.id) ?? null);
    let alive = true;
    musicApi
      .artwork(track.id)
      .then((a) => {
        localArt.set(track.id, a);
        if (alive) setArt(a);
      })
      .catch(() => localArt.set(track.id, null));
    return () => {
      alive = false;
    };
  }, [track]);
  return art;
}

function Artwork({ track, size, className }: { track: Track | null; size: number; className?: string }) {
  const art = useArtwork(track);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [art]);
  const Icon = track?.source === "radio" ? Radio : Music;
  return (
    <div
      className={cx("flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-2 text-subtle", className)}
      style={{ width: size, height: size }}
    >
      {art && !broken ? (
        <img src={art} alt="" draggable={false} onError={() => setBroken(true)} className="h-full w-full object-cover" />
      ) : (
        <Icon size={Math.max(12, size * 0.42)} />
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<Track["source"], string> = {
  youtube: "YouTube",
  audius: "Audius",
  radio: "Radio",
  local: "On this computer",
  match: "Spotify",
};

function subtitle(t: Track) {
  const parts = [t.artist];
  if (t.duration > 0) parts.push(formatTime(t.duration));
  return parts.filter(Boolean).join(" · ");
}

function TrackRow({
  track,
  active,
  playing,
  onPlay,
  actions = true,
  extra,
}: {
  track: Track;
  active?: boolean;
  playing?: boolean;
  onPlay: () => void;
  actions?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(e) => {
        if (e.key === "Enter") onPlay();
      }}
      title={`${track.title}${track.artist ? ` — ${track.artist}` : ""}`}
      className={cx(
        "group flex h-[52px] cursor-pointer items-center gap-2.5 rounded-lg px-2 outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent/50",
        active && "bg-accent/10",
      )}
    >
      <div className="relative">
        <Artwork track={track} size={38} />
        {active && (
          <div className="absolute inset-0 flex items-center justify-center rounded-md bg-black/45">
            {playing ? <span className="veyra-eq" aria-hidden><i /><i /><i /></span> : <Pause size={14} className="text-white" />}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cx("truncate text-[13px]", active ? "font-medium text-accent" : "text-text")}>{track.title}</div>
        <div className="truncate text-[11.5px] text-muted">{subtitle(track)}</div>
      </div>
      {extra}
      {actions && (
        <div className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <IconButton
            label="Play next"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              playNext([track]);
            }}
          >
            <ListEnd size={14} />
          </IconButton>
          <IconButton
            label="Add to queue"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              enqueue([track]);
            }}
          >
            <ListPlus size={14} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

function ListActions({ tracks, name }: { tracks: Track[]; name: string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button variant="primary" icon={<Play size={14} />} onClick={() => playTracks(tracks)}>
        Play all
      </Button>
      <Button icon={<Shuffle size={14} />} onClick={() => playTracks(tracks, 0, true)}>
        Shuffle
      </Button>
      <Button variant="ghost" icon={<ListPlus size={14} />} onClick={() => enqueue(tracks)}>
        Queue
      </Button>
      <Button variant="ghost" icon={<Save size={14} />} onClick={() => void savePlaylist(name, tracks)}>
        Save
      </Button>
    </div>
  );
}

async function refreshPlaylists() {
  try {
    ui({ playlists: await musicApi.playlists() });
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

async function savePlaylist(name: string, tracks: Track[]) {
  const chosen = await promptDialog({ title: "Save playlist", placeholder: "Playlist name", defaultValue: name, confirmLabel: "Save" });
  if (!chosen?.trim()) return;
  try {
    await musicApi.savePlaylist(uid(), chosen.trim(), JSON.stringify({ tracks }));
    toast(`Saved “${chosen.trim()}”`, "success");
    await refreshPlaylists();
  } catch (e) {
    toast(errorMessage(e), "error");
  }
}

function OnlineGate() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-7 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/15 text-accent">
        <Headphones size={26} />
      </div>
      <h3 className="font-display text-[16px] font-semibold">Music while you read</h3>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        Search YouTube and Audius, play YouTube or Spotify playlists you paste in, tune in to internet radio and follow along with live lyrics — without leaving VEYRA.
      </p>
      <ul className="mt-4 space-y-1.5 text-left text-[12px] text-muted">
        <li className="flex gap-2"><Globe size={14} className="mt-0.5 shrink-0 text-accent" /> Uses the internet only for music. Your documents never leave this computer.</li>
        <li className="flex gap-2"><Link2 size={14} className="mt-0.5 shrink-0 text-accent" /> Spotify links play the full songs through matching YouTube uploads.</li>
        <li className="flex gap-2"><MicVocal size={14} className="mt-0.5 shrink-0 text-accent" /> Lyrics come from LRCLIB, a free lyrics library.</li>
      </ul>
      <div className="mt-6 flex flex-col gap-2">
        <Button variant="primary" onClick={() => updateSetting("musicOnline", true)}>
          Turn on online music
        </Button>
        <Button variant="ghost" onClick={() => useMusic.setState({ tab: "files" })}>
          Only play music files from this computer
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- now playing

function NowPlaying() {
  const track = useMusic((s) => s.queue[s.index] ?? null);
  const status = useMusic((s) => s.status);
  const view = useMusic((s) => s.view);
  const showVideo = useApp((s) => s.settings.musicShowVideo) && track?.source === "youtube";
  const slotRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    setVideoSlot(showVideo ? slotRef.current : null);
    return () => setVideoSlot(null);
  }, [showVideo, track]);

  if (!track) {
    return (
      <Empty icon={<Music size={20} />} title="Nothing playing">
        Search for a song, paste a playlist link, pick a radio station or add your own music.
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="primary" icon={<Search size={14} />} onClick={() => useMusic.setState({ tab: "search" })}>
            Find music
          </Button>
          <Button icon={<FolderOpen size={14} />} onClick={() => useMusic.setState({ tab: "files" })}>
            My music
          </Button>
        </div>
      </Empty>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-4 pt-3">
        {showVideo ? (
          <div ref={slotRef} className="aspect-video w-full overflow-hidden rounded-lg bg-black" />
        ) : null}
        <div className={cx("flex items-center gap-3", showVideo && "mt-3")}>
          {!showVideo && <Artwork track={track} size={64} className="rounded-lg shadow-sm" />}
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 text-[14px] font-semibold leading-snug">{track.title}</div>
            <div className="mt-0.5 truncate text-[12px] text-muted">
              {track.artist || SOURCE_LABEL[track.source]}
              {track.artist && <span className="text-subtle"> · {SOURCE_LABEL[track.source]}</span>}
            </div>
          </div>
          {status === "loading" && <LoaderCircle size={16} className="shrink-0 animate-spin text-muted" />}
        </div>
        <SeekBar />
        <Controls />
      </div>
      <div className="mt-2 flex shrink-0 items-center gap-1 border-y border-border px-3 py-1.5">
        <button
          type="button"
          onClick={() => useMusic.setState({ view: "lyrics" })}
          className={cx("inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px]", view === "lyrics" ? "bg-hover font-medium" : "text-muted hover:text-text")}
        >
          <MicVocal size={13} /> Lyrics
        </button>
        <button
          type="button"
          onClick={() => useMusic.setState({ view: "queue" })}
          className={cx("inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px]", view === "queue" ? "bg-hover font-medium" : "text-muted hover:text-text")}
        >
          <ListMusic size={13} /> Up next
        </button>
        <div className="flex-1" />
        {track.source === "youtube" && (
          <IconButton
            label={showVideo ? "Hide video" : "Show video"}
            size="sm"
            active={showVideo}
            onClick={() => updateSetting("musicShowVideo", !showVideo)}
          >
            <Video size={14} />
          </IconButton>
        )}
        <Volume />
      </div>
      {view === "lyrics" ? <LyricsView /> : <QueueView />}
    </div>
  );
}

function SeekBar() {
  const position = useMusic((s) => s.position);
  const duration = useMusic((s) => s.duration);
  const live = useMusic((s) => s.queue[s.index]?.source === "radio");
  const [drag, setDrag] = useState<number | null>(null);
  if (live) {
    return (
      <div className="mt-3 flex items-center gap-2 text-[11px] text-muted">
        <span className="rounded bg-danger/90 px-1.5 py-px text-[10px] font-semibold tracking-wide text-white">LIVE</span>
        {formatTime(position)}
      </div>
    );
  }
  const value = drag ?? position;
  const max = Math.max(duration, value, 1);
  return (
    <div className="mt-3">
      <input
        type="range"
        aria-label="Seek"
        min={0}
        max={max}
        step={0.5}
        value={value}
        disabled={duration <= 0}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => {
          if (drag !== null) seek(drag);
          setDrag(null);
        }}
        onKeyUp={() => {
          if (drag !== null) seek(drag);
          setDrag(null);
        }}
        className="veyra-range w-full"
        style={{ ["--fill" as string]: `${(value / max) * 100}%` }}
      />
      <div className="flex justify-between text-[11px] tabular-nums text-subtle">
        <span>{formatTime(value)}</span>
        <span>{duration > 0 ? formatTime(duration) : "–:––"}</span>
      </div>
    </div>
  );
}

function Controls() {
  const status = useMusic((s) => s.status);
  const shuffle = useMusic((s) => s.shuffle);
  const repeat = useMusic((s) => s.repeat);
  const playing = status === "playing" || status === "loading";
  return (
    <div className="mt-1 flex items-center justify-center gap-2">
      <IconButton label={shuffle ? "Shuffle on" : "Shuffle off"} active={shuffle} onClick={() => setShuffle(!shuffle)}>
        <Shuffle size={16} />
      </IconButton>
      <IconButton label="Previous (Ctrl+Alt+←)" onClick={previous}>
        <SkipBack size={18} />
      </IconButton>
      <button
        type="button"
        aria-label={playing ? "Pause (Ctrl+Alt+Space)" : "Play (Ctrl+Alt+Space)"}
        title={playing ? "Pause (Ctrl+Alt+Space)" : "Play (Ctrl+Alt+Space)"}
        onClick={togglePlay}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-accent-fg shadow-md transition hover:brightness-110 active:scale-95"
      >
        {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
      </button>
      <IconButton label="Next (Ctrl+Alt+→)" onClick={() => next()}>
        <SkipForward size={18} />
      </IconButton>
      <IconButton
        label={repeat === "off" ? "Repeat off" : repeat === "all" ? "Repeat queue" : "Repeat this song"}
        active={repeat !== "off"}
        onClick={cycleRepeat}
      >
        {repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
      </IconButton>
    </div>
  );
}

function Volume() {
  const volume = useMusic((s) => s.volume);
  const muted = useMusic((s) => s.muted);
  const Icon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;
  return (
    <div className="flex items-center gap-1">
      <IconButton label={muted ? "Unmute" : "Mute"} size="sm" onClick={toggleMute}>
        <Icon size={15} />
      </IconButton>
      <input
        type="range"
        aria-label="Volume"
        min={0}
        max={100}
        value={muted ? 0 : volume}
        onChange={(e) => setVolume(Number(e.target.value))}
        className="veyra-range w-[84px]"
        style={{ ["--fill" as string]: `${muted ? 0 : volume}%` }}
      />
    </div>
  );
}

function LyricsView() {
  const lyrics = useMusic((s) => s.lyrics);
  const position = useMusic((s) => s.position);
  const size = useApp((s) => s.settings.musicLyricsSize);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const userScrolledAt = useRef(0);
  const synced = lyrics?.data?.synced ?? [];
  let active = -1;
  for (let i = 0; i < synced.length; i++) {
    if (synced[i].time <= position + 0.25) active = i;
    else break;
  }

  useEffect(() => {
    const box = scrollRef.current;
    if (!box || active < 0 || Date.now() - userScrolledAt.current < 4000) return;
    const line = box.querySelector<HTMLElement>(`[data-line="${active}"]`);
    if (!line) return;
    const top = line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2;
    box.scrollTo({ top, behavior: useApp.getState().settings.reduceMotion ? "auto" : "smooth" });
  }, [active, lyrics?.key]);

  if (!lyrics) return <Empty icon={<Radio size={18} />} title="No lyrics for radio" />;
  if (lyrics.state === "loading") return <Spinner label="Finding lyrics…" />;
  if (lyrics.state === "none" || lyrics.state === "error") {
    return (
      <Empty icon={<MicVocal size={18} />} title={lyrics.state === "none" ? "No lyrics found for this song" : "Lyrics couldn't be loaded"}>
        <button type="button" onClick={retryLyrics} className="mt-2 inline-flex items-center gap-1 text-accent hover:underline">
          <RefreshCw size={12} /> Try again
        </button>
      </Empty>
    );
  }
  const data = lyrics.data!;
  if (data.instrumental && !synced.length && !data.plain) return <Empty icon={<Music size={18} />} title="Instrumental" />;

  return (
    <div
      ref={scrollRef}
      onWheel={() => (userScrolledAt.current = Date.now())}
      onPointerDown={() => (userScrolledAt.current = Date.now())}
      className="veyra-lyrics relative min-h-0 flex-1 overflow-y-auto px-5 py-6"
      style={{ fontSize: size }}
    >
      {synced.length ? (
        <>
          {synced.map((line, i) => (
            <button
              key={i}
              type="button"
              data-line={i}
              onClick={() => seek(line.time)}
              className={cx(
                "block w-full rounded-md px-1 py-1 text-left font-semibold leading-snug transition-[color,opacity,transform] duration-300",
                i === active ? "text-text" : i < active ? "text-muted opacity-40 hover:opacity-80" : "text-muted opacity-60 hover:opacity-100",
                i === active && "origin-left scale-[1.03]",
                !line.text && "h-4",
              )}
            >
              {line.text || "♪"}
            </button>
          ))}
          <div className="h-[40%]" />
        </>
      ) : (
        <p className="whitespace-pre-wrap leading-relaxed text-text/90">{data.plain}</p>
      )}
      <div className="mt-6 text-[10.5px] font-normal text-subtle">Lyrics: {data.source}</div>
    </div>
  );
}

function QueueView() {
  const queue = useMusic((s) => s.queue);
  const index = useMusic((s) => s.index);
  const status = useMusic((s) => s.status);
  const dragFrom = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-q="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-4 py-2 text-[11.5px] text-muted">
        <span className="flex-1">{queue.length} {queue.length === 1 ? "song" : "songs"} · drag to reorder</span>
        <button type="button" className="hover:text-text" onClick={() => void savePlaylist("My queue", queue)}>
          Save as playlist
        </button>
        <button
          type="button"
          className="hover:text-danger"
          onClick={async () => {
            if (await confirmDialog({ title: "Clear the queue?", message: "Playback stops and the queue is emptied.", confirmLabel: "Clear" })) clearQueue();
          }}
        >
          Clear
        </button>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {queue.map((t, i) => (
          <div
            key={`${t.source}:${t.id}:${i}`}
            data-q={i}
            draggable
            onDragStart={(e) => {
              dragFrom.current = i;
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragFrom.current !== null) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom.current !== null) moveItem(dragFrom.current, i);
              dragFrom.current = null;
            }}
          >
            <TrackRow
              track={t}
              active={i === index}
              playing={i === index && status === "playing"}
              onPlay={() => (i === index ? togglePlay() : playAt(i))}
              actions={false}
              extra={
                <IconButton
                  label="Remove from queue"
                  size="sm"
                  className="opacity-0 group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeAt(i);
                  }}
                >
                  <X size={14} />
                </IconButton>
              }
            />
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- search

const SUGGESTIONS = ["lofi hip hop", "study music", "piano for focus", "classical for studying", "rain sounds", "jazz for reading"];

async function runSearch(q: string) {
  const query = q.trim();
  if (!query) return;
  if (isMusicLink(query)) {
    await importLink(query, "search");
    return;
  }
  const source = useMusicUi.getState().source;
  ui({ searching: true, searchError: null, imported: null });
  try {
    const results = await musicApi.search(source, query);
    ui({ results });
  } catch (e) {
    ui({ searchError: errorMessage(e), results: null });
  } finally {
    ui({ searching: false });
  }
}

async function importLink(link: string, where: "search" | "library") {
  ui({ importing: true, searchError: null });
  try {
    const imported = await musicApi.importLink(link);
    ui({ imported });
    if (where === "search") ui({ results: null });
  } catch (e) {
    toast(errorMessage(e), "error");
  } finally {
    ui({ importing: false });
  }
}

function ImportedList({ imported }: { imported: Imported }) {
  return (
    <div className="px-2">
      <div className="mb-2 flex items-start gap-3 px-2 pt-1">
        <Artwork track={imported.tracks[0] ?? null} size={52} className="rounded-lg" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold">{imported.name}</div>
          <div className="text-[11.5px] text-muted">
            {imported.tracks.length} {imported.tracks.length === 1 ? "song" : "songs"}
            {imported.tracks[0]?.source === "match" && " · plays through YouTube"}
          </div>
        </div>
        <IconButton label="Close" size="sm" onClick={() => ui({ imported: null })}>
          <X size={14} />
        </IconButton>
      </div>
      <div className="mb-2 px-2">
        <ListActions tracks={imported.tracks} name={imported.name} />
      </div>
      {imported.tracks.map((t, i) => (
        <TrackRow key={`${t.id}:${i}`} track={t} onPlay={() => playTracks(imported.tracks, i)} />
      ))}
    </div>
  );
}

function SearchTab() {
  const { query, source, results, searching, searchError, imported, importing, trending } = useMusicUi();
  const current = useMusic((s) => s.queue[s.index] ?? null);
  const status = useMusic((s) => s.status);
  const defaultSource = useApp((s) => s.settings.musicSource);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!results && !imported) ui({ source: defaultSource });
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (source !== "audius" || trending) return;
    musicApi
      .trending(null)
      .then((t) => ui({ trending: t }))
      .catch(() => ui({ trending: [] }));
  }, [source, trending]);

  const list = results ?? (source === "audius" && !query.trim() ? trending : null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 px-3 pb-2 pt-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 focus-within:border-accent"
        >
          {isMusicLink(query) ? <Link2 size={15} className="shrink-0 text-accent" /> : <Search size={15} className="shrink-0 text-muted" />}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => ui({ query: e.target.value })}
            placeholder="Songs, artists — or paste a YouTube / Spotify link"
            aria-label="Search music"
            className="h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => ui({ query: "", results: null, searchError: null })} className="text-subtle hover:text-text">
              <X size={14} />
            </button>
          )}
        </form>
        <div className="flex items-center gap-1.5">
          {(["youtube", "audius"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                ui({ source: s, results: null });
                if (query.trim() && !isMusicLink(query)) {
                  useMusicUi.setState({ source: s });
                  void runSearch(query);
                }
              }}
              className={cx(
                "h-6 rounded-full border px-2.5 text-[11.5px] transition-colors",
                source === s ? "border-accent bg-accent/15 font-medium text-accent" : "border-border text-muted hover:text-text",
              )}
            >
              {s === "youtube" ? "YouTube" : "Audius · free music"}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {searching || importing ? (
          <Spinner label={importing ? "Reading the playlist…" : "Searching…"} />
        ) : searchError ? (
          <Empty icon={<Globe size={18} />} title="Search didn't work">
            {searchError}
          </Empty>
        ) : imported ? (
          <ImportedList imported={imported} />
        ) : list ? (
          list.length ? (
            <div className="px-2">
              {!results && <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-subtle">Trending on Audius</div>}
              {list.map((t, i) => (
                <TrackRow
                  key={`${t.id}:${i}`}
                  track={t}
                  active={current?.source === t.source && current.id === t.id}
                  playing={status === "playing"}
                  onPlay={() => (useMusic.getState().queue.length ? playNow(t) : playTracks(list, i))}
                />
              ))}
            </div>
          ) : (
            <Empty icon={<Search size={18} />} title="No results" />
          )
        ) : (
          <div className="px-4 py-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">Try</div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    ui({ query: s });
                    void runSearch(s);
                  }}
                  className="h-7 rounded-full border border-border px-3 text-[12px] text-muted hover:border-accent hover:text-text"
                >
                  {s}
                </button>
              ))}
            </div>
            <p className="mt-5 text-[11.5px] leading-relaxed text-subtle">
              Tip: paste a YouTube video or playlist link, or a Spotify playlist, album or song link, and press Enter.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- playlists

function LibraryTab() {
  const { playlists, openPlaylist, imported, importing } = useMusicUi();
  const queue = useMusic((s) => s.queue);
  const [link, setLink] = useState("");
  useEffect(() => {
    if (!playlists) void refreshPlaylists();
  }, [playlists]);

  const open = playlists?.find((p) => p.id === openPlaylist) ?? null;
  const openTracks = useMemo<Track[]>(() => {
    if (!open) return [];
    try {
      return (JSON.parse(open.data) as { tracks: Track[] }).tracks ?? [];
    } catch {
      return [];
    }
  }, [open]);

  if (open) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-start gap-3 px-4 pb-2 pt-3">
          <Artwork track={openTracks[0] ?? null} size={52} className="rounded-lg" />
          <div className="min-w-0 flex-1">
            <button type="button" className="text-[11.5px] text-accent hover:underline" onClick={() => ui({ openPlaylist: null })}>
              ← Playlists
            </button>
            <div className="truncate text-[14px] font-semibold">{open.name}</div>
            <div className="text-[11.5px] text-muted">{openTracks.length} songs</div>
          </div>
          <IconButton
            label="Rename playlist"
            size="sm"
            onClick={async () => {
              const name = await promptDialog({ title: "Rename playlist", placeholder: "Playlist name", defaultValue: open.name, confirmLabel: "Rename" });
              if (!name?.trim()) return;
              await musicApi.savePlaylist(open.id, name.trim(), open.data);
              void refreshPlaylists();
            }}
          >
            <ListMusic size={14} />
          </IconButton>
          <IconButton
            label="Delete playlist"
            size="sm"
            onClick={async () => {
              if (!(await confirmDialog({ title: `Delete “${open.name}”?`, message: "The songs themselves aren't affected.", confirmLabel: "Delete", danger: true }))) return;
              await musicApi.deletePlaylist(open.id);
              ui({ openPlaylist: null });
              void refreshPlaylists();
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </div>
        <div className="flex shrink-0 gap-1.5 px-4 pb-2">
          <Button variant="primary" icon={<Play size={14} />} onClick={() => playTracks(openTracks)}>
            Play
          </Button>
          <Button icon={<Shuffle size={14} />} onClick={() => playTracks(openTracks, 0, true)}>
            Shuffle
          </Button>
          <Button variant="ghost" icon={<ListPlus size={14} />} onClick={() => enqueue(openTracks)}>
            Queue
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {openTracks.map((t, i) => (
            <TrackRow key={`${t.id}:${i}`} track={t} onPlay={() => playTracks(openTracks, i)} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        className="shrink-0 px-3 pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) void importLink(link.trim(), "library");
        }}
      >
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-subtle">Play a link</label>
        <div className="flex gap-1.5">
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="YouTube or Spotify playlist, album or song link"
            aria-label="Playlist link"
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 text-[12.5px] outline-none placeholder:text-subtle focus:border-accent"
          />
          <Button variant="primary" type="submit" disabled={!link.trim() || importing}>
            {importing ? <LoaderCircle size={14} className="animate-spin" /> : "Open"}
          </Button>
        </div>
      </form>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2 pt-3">
        {imported ? (
          <ImportedList imported={imported} />
        ) : (
          <>
            <div className="flex items-center px-4 pb-1">
              <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-subtle">Saved playlists</span>
              {queue.length > 0 && (
                <button type="button" className="inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline" onClick={() => void savePlaylist("My queue", queue)}>
                  <Plus size={12} /> Save current queue
                </button>
              )}
            </div>
            {!playlists ? (
              <Spinner label="Loading…" />
            ) : playlists.length === 0 ? (
              <Empty icon={<Library size={18} />} title="No saved playlists yet">
                Open a playlist link above, or save your queue, to keep it here.
              </Empty>
            ) : (
              <div className="px-2">
                {playlists.map((p) => {
                  let count = 0;
                  let first: Track | null = null;
                  try {
                    const tracks = (JSON.parse(p.data) as { tracks: Track[] }).tracks ?? [];
                    count = tracks.length;
                    first = tracks[0] ?? null;
                  } catch {
                    /* ignore */
                  }
                  return (
                    <div key={p.id} className="group flex h-[52px] items-center gap-2.5 rounded-lg px-2 hover:bg-hover">
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => ui({ openPlaylist: p.id })}>
                        <Artwork track={first} size={38} />
                        <div className="min-w-0">
                          <div className="truncate text-[13px]">{p.name}</div>
                          <div className="text-[11.5px] text-muted">{count} songs</div>
                        </div>
                      </button>
                      <IconButton
                        label={`Play ${p.name}`}
                        size="sm"
                        className="opacity-0 group-hover:opacity-100"
                        onClick={() => {
                          try {
                            playTracks((JSON.parse(p.data) as { tracks: Track[] }).tracks ?? []);
                          } catch {
                            /* ignore */
                          }
                        }}
                      >
                        <Play size={14} />
                      </IconButton>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- radio

const STATIONS: Array<{ tag: string; label: string }> = [
  { tag: "lofi", label: "Lo-fi" },
  { tag: "chillout", label: "Chill" },
  { tag: "jazz", label: "Jazz" },
  { tag: "classical", label: "Classical" },
  { tag: "piano", label: "Piano" },
  { tag: "ambient", label: "Ambient" },
  { tag: "study", label: "Study" },
  { tag: "bollywood", label: "Bollywood" },
  { tag: "instrumental", label: "Instrumental" },
  { tag: "nature", label: "Nature sounds" },
];

async function loadStations(query: string, byTag: boolean) {
  ui({ radioLoading: true, radioError: null });
  try {
    ui({ stations: await musicApi.search(byTag ? "radio" : "radio-name", query) });
  } catch (e) {
    ui({ radioError: errorMessage(e), stations: null });
  } finally {
    ui({ radioLoading: false });
  }
}

function RadioTab() {
  const { radioTag, radioQuery, stations, radioLoading, radioError } = useMusicUi();
  const current = useMusic((s) => s.queue[s.index] ?? null);
  const status = useMusic((s) => s.status);
  useEffect(() => {
    if (!stations && !radioLoading && !radioError) void loadStations(radioTag, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 px-3 pt-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (radioQuery.trim()) {
              ui({ radioTag: "" });
              void loadStations(radioQuery, false);
            }
          }}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-2.5 focus-within:border-accent"
        >
          <Search size={15} className="shrink-0 text-muted" />
          <input
            value={radioQuery}
            onChange={(e) => ui({ radioQuery: e.target.value })}
            placeholder="Find a station by name"
            aria-label="Find a radio station"
            className="h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle"
          />
        </form>
        <div className="flex flex-wrap gap-1.5 pb-1">
          {STATIONS.map((s) => (
            <button
              key={s.tag}
              type="button"
              onClick={() => {
                ui({ radioTag: s.tag, radioQuery: "" });
                void loadStations(s.tag, true);
              }}
              className={cx(
                "h-6 rounded-full border px-2.5 text-[11.5px] transition-colors",
                radioTag === s.tag ? "border-accent bg-accent/15 font-medium text-accent" : "border-border text-muted hover:text-text",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {radioLoading ? (
          <Spinner label="Tuning in…" />
        ) : radioError ? (
          <Empty icon={<Radio size={18} />} title="Stations couldn't be loaded">
            {radioError}
          </Empty>
        ) : stations && stations.length === 0 ? (
          <Empty icon={<Radio size={18} />} title="No stations found" />
        ) : (
          stations?.map((t, i) => (
            <TrackRow
              key={t.id}
              track={t}
              actions={false}
              active={current?.source === "radio" && current.id === t.id}
              playing={status === "playing"}
              onPlay={() => playTracks(stations, i)}
            />
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- local files

const AUDIO_EXTS = ["mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav", "webm"];

async function scanFolders(folders: string[]) {
  ui({ localLoading: true });
  try {
    const lists = await Promise.all(folders.map((f) => musicApi.scan(f).catch(() => [] as Track[])));
    const seen = new Set<string>();
    const tracks = lists.flat().filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
    ui({ localTracks: tracks });
  } finally {
    ui({ localLoading: false });
  }
}

function FilesTab() {
  const folders = useApp((s) => s.settings.musicFolders);
  const { localTracks, localLoading, localFilter } = useMusicUi();
  const current = useMusic((s) => s.queue[s.index] ?? null);
  const status = useMusic((s) => s.status);

  useEffect(() => {
    if (!localTracks && folders.length) void scanFolders(folders);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders]);

  const filtered = useMemo(() => {
    const q = localFilter.trim().toLowerCase();
    const list = localTracks ?? [];
    return q ? list.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)) : list;
  }, [localTracks, localFilter]);

  const addFolder = async () => {
    const picked = await openDialog({ directory: true, multiple: false, title: "Add a music folder" });
    if (typeof picked !== "string") return;
    if (folders.includes(picked)) return toast("That folder is already added", "info");
    const next = [...folders, picked];
    updateSetting("musicFolders", next);
    await scanFolders(next);
  };

  const addFiles = async () => {
    const picked = await openDialog({ multiple: true, title: "Play music files", filters: [{ name: "Music", extensions: AUDIO_EXTS }] });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (!paths.length) return;
    try {
      const tracks = await musicApi.readFiles(paths);
      if (tracks.length) playTracks(tracks);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 px-3 pt-3">
        <div className="flex gap-1.5">
          <Button icon={<FolderPlus size={14} />} onClick={() => void addFolder()}>
            Add folder
          </Button>
          <Button variant="ghost" icon={<Music size={14} />} onClick={() => void addFiles()}>
            Play files…
          </Button>
          <div className="flex-1" />
          {folders.length > 0 && (
            <IconButton label="Rescan folders" size="md" onClick={() => void scanFolders(folders)}>
              <RefreshCw size={14} />
            </IconButton>
          )}
        </div>
        {folders.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {folders.map((f) => (
              <span key={f} className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface-2 py-0.5 pl-2 pr-0.5 text-[11px] text-muted" title={f}>
                <FolderOpen size={11} className="shrink-0" />
                <span className="truncate">{f.split(/[\\/]/).filter(Boolean).pop()}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f}`}
                  className="rounded p-0.5 hover:bg-hover hover:text-text"
                  onClick={() => {
                    const rest = folders.filter((x) => x !== f);
                    updateSetting("musicFolders", rest);
                    if (rest.length) void scanFolders(rest);
                    else ui({ localTracks: [] });
                  }}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {(localTracks?.length ?? 0) > 0 && (
          <div className="flex items-center gap-2">
            <input
              value={localFilter}
              onChange={(e) => ui({ localFilter: e.target.value })}
              placeholder={`Filter ${localTracks!.length} songs`}
              aria-label="Filter songs"
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 text-[12.5px] outline-none placeholder:text-subtle focus:border-accent"
            />
            <IconButton label="Play all" onClick={() => playTracks(filtered)}>
              <Play size={15} />
            </IconButton>
            <IconButton label="Shuffle all" onClick={() => playTracks(filtered, 0, true)}>
              <Shuffle size={15} />
            </IconButton>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-1">
        {localLoading ? (
          <Spinner label="Reading your music…" />
        ) : !folders.length ? (
          <Empty icon={<FolderOpen size={18} />} title="Your own music, offline">
            Add a folder with MP3, M4A, FLAC, OGG or WAV files. Lyrics are read from matching .lrc files when present.
          </Empty>
        ) : filtered.length === 0 ? (
          <Empty icon={<Music size={18} />} title={localFilter ? "No matching songs" : "No music files found in these folders"} />
        ) : (
          filtered.map((t, i) => (
            <TrackRow
              key={t.id}
              track={t}
              active={current?.source === "local" && current.id === t.id}
              playing={status === "playing"}
              onPlay={() => playTracks(filtered, i)}
            />
          ))
        )}
      </div>
    </div>
  );
}
