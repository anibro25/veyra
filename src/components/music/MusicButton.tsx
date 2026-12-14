import { Headphones, Pause, Play, SkipForward } from "lucide-react";
import { next, toggleMusicPanel, togglePlay, useMusic } from "../../lib/music/player";
import { IconButton, cx } from "../ui/controls";

/** Title-bar entry point: a headphones button, or a compact player while something is queued. */
export function MusicButton() {
  const track = useMusic((s) => s.queue[s.index] ?? null);
  const status = useMusic((s) => s.status);
  const open = useMusic((s) => s.open);
  if (!track) {
    return (
      <IconButton label="Music (Ctrl+Alt+M)" active={open} onClick={toggleMusicPanel}>
        <Headphones size={16} />
      </IconButton>
    );
  }
  const playing = status === "playing" || status === "loading";
  return (
    <div className={cx("flex h-7 shrink-0 items-center rounded-md ring-1 ring-border", open ? "bg-accent/12" : "bg-surface/70")}>
      <button
        type="button"
        onClick={toggleMusicPanel}
        title={`${track.title}${track.artist ? ` — ${track.artist}` : ""} · open music (Ctrl+Alt+M)`}
        aria-label="Open music player"
        className="flex h-full min-w-0 items-center gap-2 rounded-l-md pl-2 pr-1.5 text-[12px] text-muted hover:text-text"
      >
        {status === "playing" ? (
          <span className="veyra-eq veyra-eq-accent" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        ) : (
          <Headphones size={14} className="shrink-0" />
        )}
        <span className="hidden max-w-[150px] truncate lg:block">{track.title}</span>
      </button>
      <IconButton label={playing ? "Pause music" : "Play music"} size="sm" onClick={togglePlay}>
        {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </IconButton>
      <IconButton label="Next song" size="sm" onClick={() => next()}>
        <SkipForward size={14} />
      </IconButton>
    </div>
  );
}
