import { Pause, Play, SkipBack, SkipForward, Music2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Config, Lyrics, NativeApi, NowPlaying } from "../../bridge/types";
import { useStore, useTicker } from "../../state/store";
import { mmss } from "../../lib/format";

export function livePosition(m: NowPlaying, now = Date.now()) {
  const p = m.isPlaying ? m.position + (now - m.updatedAt) / 1000 : m.position;
  return m.duration > 0 ? Math.min(m.duration, Math.max(0, p)) : Math.max(0, p);
}

/** The lyric line at `pos` and the one after it. */
export function lyricAt(l: Lyrics | null, pos: number) {
  if (!l?.synced) return null;
  let i = -1;
  for (let k = 0; k < l.synced.length; k++) if (l.synced[k].t <= pos + 0.15) i = k; else break;
  return { index: i, now: i >= 0 ? l.synced[i].text : "", next: l.synced[i + 1]?.text ?? "" };
}

function LyricsLine({ media, config, native }: { media: NowPlaying; config: Config["media"]; native: NativeApi }) {
  const { lyrics } = useStore();
  const key = `${media.artist}\u0001${media.title}`.toLowerCase();
  useEffect(() => {
    if (config.lyrics) void native.RequestLyrics(media.title, media.artist, media.album, media.duration);
  }, [config.lyrics, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useTicker(config.lyrics && media.isPlaying, 250);
  const mine = lyrics?.key === key ? lyrics : null;
  const at = lyricAt(mine, livePosition(media));
  let main: string, sub = "";
  if (!mine) main = "Finding lyrics…";
  else if (mine.instrumental) main = "Instrumental";
  else if (at) {
    main = at.now || "♪";
    sub = at.next;
  } else if (mine.plain) main = "These lyrics aren't synced to the song.";
  else main = "No lyrics for this song.";
  return (
    <div className="mt-1 min-w-0" aria-live="polite" data-testid="lyrics" data-line={at?.index ?? -1}>
      <p key={main} className="lyric-in truncate text-sm font-[var(--weight-medium)] text-ink-0">{main}</p>
      {sub && <p className="truncate text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

function Progress({ pct, style }: { pct: number; style: Config["media"]["progressStyle"] }) {
  if (style === "dots") {
    const n = 28;
    const on = Math.round((pct / 100) * n);
    return (
      <div className="flex w-full justify-between" data-progress="dots">
        {Array.from({ length: n }, (_, i) => (
          <span key={i} className={`size-1 rounded-control ${i < on ? "bg-ink-0" : "bg-[var(--fill-track)]"}`} />
        ))}
      </div>
    );
  }
  return (
    <div className={`${style === "bar" ? "h-2" : "h-1"} w-full overflow-hidden rounded-control bg-hairline-strong`} data-progress={style}>
      <div className="h-full rounded-control bg-ink-0" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function MediaPanel({ media, native, config }: { media: NowPlaying | null; native: NativeApi; config: Config["media"] }) {
  // Re-render 2×/s only while this panel is visible and playing.
  useTicker(!!media?.isPlaying, 500);
  const [scrub, setScrub] = useState<number | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  if (!media) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="media-empty">
        <Music2 size={22} className="text-ink-3" aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">Nothing playing</p>
        <p className="max-w-[36ch] text-xs text-ink-2">Start music or a video in any app or browser tab and it shows up here.</p>
      </div>
    );
  }

  const pos = scrub ?? livePosition(media);
  const pct = media.duration > 0 ? (pos / media.duration) * 100 : 0;

  const seekFromPointer = (clientX: number) => {
    const el = trackRef.current;
    if (!el || media.duration <= 0) return 0;
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * media.duration;
  };

  return (
    <div className="flex h-full items-center gap-5" data-testid="media-panel">
      <div className="relative size-[var(--media-art)] shrink-0 overflow-hidden rounded-art bg-raised">
        {media.artwork ? (
          <img src={media.artwork} alt={`${media.album || media.title} artwork`} className="size-full object-cover" draggable={false} />
        ) : (
          <div className="grid size-full place-items-center text-ink-3"><Music2 size={28} aria-hidden /></div>
        )}
      </div>

      <div className="flex min-h-[var(--media-art)] min-w-0 flex-1 flex-col">
        <h2 className="truncate text-lg font-[var(--weight-semibold)] leading-[var(--leading-tight)] tracking-[var(--tracking-tight)]" title={media.title}>
          {media.title}
        </h2>
        <p className="truncate text-sm text-ink-1" title={media.artist}>{media.artist}</p>
        {config.lyrics ? <LyricsLine media={media} config={config} native={native} /> : media.album && <p className="truncate text-xs text-ink-2">{media.album}</p>}

        <div className="mt-auto">
          <div
            ref={trackRef}
            role="slider"
            tabIndex={media.canSeek ? 0 : -1}
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(media.duration)}
            aria-valuenow={Math.round(pos)}
            aria-valuetext={`${mmss(pos)} of ${mmss(media.duration)}`}
            aria-disabled={!media.canSeek}
            data-testid="scrubber"
            className="group relative flex h-5 items-center"
            onPointerDown={(e) => {
              if (!media.canSeek) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setScrub(seekFromPointer(e.clientX));
            }}
            onPointerMove={(e) => scrub !== null && setScrub(seekFromPointer(e.clientX))}
            onPointerUp={(e) => {
              if (scrub === null) return;
              void native.MediaSeek(seekFromPointer(e.clientX));
              setScrub(null);
            }}
            onKeyDown={(e) => {
              if (!media.canSeek) return;
              if (e.key === "ArrowRight") void native.MediaSeek(pos + 5);
              if (e.key === "ArrowLeft") void native.MediaSeek(pos - 5);
            }}
          >
            <Progress pct={pct} style={config.progressStyle} />
            <div
              className="pointer-events-none absolute size-3 -translate-x-1/2 rounded-control bg-ink-0 opacity-0 transition-opacity duration-[var(--dur-hover)] group-hover:opacity-100"
              style={{ left: `${pct}%` }}
            />
          </div>
          <div className="num flex justify-between text-2xs text-ink-2">
            <span>{mmss(pos)}</span>
            <span className="truncate px-2 text-ink-3" data-testid="media-source">{media.app}</span>
            <span>{media.duration > 0 ? `-${mmss(media.duration - pos)}` : "--:--"}</span>
          </div>

          <div className="mt-1 flex items-center justify-center gap-3">
            <button className="icon-btn pressable size-10" aria-label="Previous track" disabled={!media.canPrev} onClick={() => native.MediaPrevious()} data-testid="media-prev">
              <SkipBack size={18} fill="currentColor" aria-hidden />
            </button>
            <button
              className="pressable grid size-11 place-items-center rounded-control border-0 bg-ink-0 text-surface-0 hover:bg-ink-1"
              aria-label={media.isPlaying ? "Pause" : "Play"}
              onClick={() => native.MediaPlayPause()}
              data-testid="media-playpause"
            >
              {media.isPlaying ? <Pause size={18} fill="currentColor" aria-hidden /> : <Play size={18} fill="currentColor" className="translate-x-px" aria-hidden />}
            </button>
            <button className="icon-btn pressable size-10" aria-label="Next track" disabled={!media.canNext} onClick={() => native.MediaNext()} data-testid="media-next">
              <SkipForward size={18} fill="currentColor" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
