import { Pause, Play, SkipBack, SkipForward, Music2 } from "lucide-react";
import { useRef, useState } from "react";
import type { NativeApi, NowPlaying } from "../../bridge/types";
import { useTicker } from "../../state/store";
import { mmss } from "../../lib/format";

export function livePosition(m: NowPlaying, now = Date.now()) {
  const p = m.isPlaying ? m.position + (now - m.updatedAt) / 1000 : m.position;
  return m.duration > 0 ? Math.min(m.duration, Math.max(0, p)) : Math.max(0, p);
}

export function MediaPanel({ media, native }: { media: NowPlaying | null; native: NativeApi }) {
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
        {media.album && <p className="truncate text-xs text-ink-2">{media.album}</p>}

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
            <div className="h-1 w-full overflow-hidden rounded-control bg-hairline-strong">
              <div className="h-full rounded-control bg-ink-0" style={{ width: `${pct}%` }} />
            </div>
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
