import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from "lucide-react";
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
          <span key={i} className={`size-1 rounded-control ${i < on ? "bg-[var(--media-accent)]" : "bg-[var(--fill-track)]"}`} />
        ))}
      </div>
    );
  }
  return (
    <div className={`media-bar ${style === "bar" ? "h-2" : "h-1"} w-full overflow-hidden rounded-control bg-[var(--fill-track)]`} data-progress={style}>
      <div className="h-full rounded-control bg-[var(--media-accent)]" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Optimistic play/pause: flip the icon at once, then trust the app once it reports back. */
function useOptimisticPlaying(media: NowPlaying | null) {
  const [override, setOverride] = useState<{ playing: boolean; at: number } | null>(null);
  const reported = media?.isPlaying;
  useEffect(() => setOverride(null), [reported, media?.title]);
  useEffect(() => {
    if (!override) return;
    const t = setTimeout(() => setOverride(null), 1500); // the app never answered: show what it says
    return () => clearTimeout(t);
  }, [override]);
  return [override ? override.playing : !!reported, (p: boolean) => setOverride({ playing: p, at: Date.now() })] as const;
}

/** Readable tint from the artwork colour: lifted toward white so it reads on dark glass. */
function accentOf(media: NowPlaying, glow: boolean) {
  if (!glow || !media.accent) return undefined;
  return `color-mix(in oklch, ${media.accent} 70%, white)`;
}

function SourceChip({ media, native }: { media: NowPlaying; native: NativeApi }) {
  const { state } = useStore();
  const sessions = state?.mediaSessions ?? [];
  const [open, setOpen] = useState(false);
  if (sessions.length < 2) {
    return <span className="shrink-0 truncate text-2xs text-ink-2" data-testid="media-source">{media.app}</span>;
  }
  return (
    <span className="relative shrink-0">
      <button
        className="pressable flex h-6 items-center gap-1 rounded-control border-0 bg-raised px-2 text-2xs text-ink-1 hover:bg-hover"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="media-source"
      >
        {media.app}
        <ChevronDown size={11} aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label="Choose what to show" className="absolute right-0 top-7 z-10 w-56 rounded-[var(--radius-row)] bg-[var(--notch-bg)] p-1 shadow-[var(--shadow-card)]" data-testid="media-sessions">
          {sessions.map((x) => (
            <li key={x.id}>
              <button
                role="option"
                aria-selected={x.id === media.sessionId}
                className="row flex w-full items-center gap-2 border-0 bg-transparent px-2 py-1.5 text-left"
                onClick={() => {
                  setOpen(false);
                  void native.MediaSelectSession(x.id);
                }}
              >
                <span className={`size-1.5 shrink-0 rounded-control ${x.playing ? "bg-ok" : "bg-ink-3"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs text-ink-0">{x.title || "Nothing playing"}</span>
                  <span className="block truncate text-2xs text-ink-2">{x.app}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

export function MediaPanel({ media, native, config }: { media: NowPlaying | null; native: NativeApi; config: Config["media"] }) {
  const [playing, setPlaying] = useOptimisticPlaying(media);
  // Re-render while playing so the bar moves (4×/s reads as smooth at this width).
  useTicker(!!media && playing, 250);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hoverAt, setHoverAt] = useState<number | null>(null);
  const [volume, setVolume] = useState<{ v: number; seq: number } | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const wheel = useRef(0);

  useEffect(() => {
    if (!volume) return;
    const t = setTimeout(() => setVolume(null), 1200);
    return () => clearTimeout(t);
  }, [volume]);

  if (!media) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="media-empty">
        <Music2 size={22} className="text-ink-3" aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">Nothing playing</p>
        <p className="max-w-[36ch] text-xs text-ink-2">Start music or a video in Spotify, a browser tab, or any player, and it shows up here.</p>
      </div>
    );
  }

  const live = { ...media, isPlaying: playing };
  const pos = scrub ?? livePosition(live);
  const pct = media.duration > 0 ? (pos / media.duration) * 100 : 0;
  const accent = accentOf(media, config.artGlow);

  const at = (clientX: number) => {
    const el = trackRef.current;
    if (!el || media.duration <= 0) return 0;
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * media.duration;
  };

  const togglePlay = () => {
    setPlaying(!playing);
    void native.MediaPlayPause();
  };

  return (
    <div
      className="media-card relative flex h-full flex-col"
      style={{ ["--media-accent" as string]: accent ?? "var(--ink-0)" }}
      data-testid="media-panel"
      onWheel={(e) => {
        // Scroll over the card: this app's own volume (Windows volume mixer).
        wheel.current += e.deltaY;
        if (Math.abs(wheel.current) < 40) return;
        const step = wheel.current < 0 ? 0.05 : -0.05;
        wheel.current = 0;
        void native.MediaAppVolume(step).then((v) => v >= 0 && setVolume({ v, seq: Date.now() }));
      }}
    >
      <div className="flex min-h-0 flex-1 gap-4">
        <button
          className="media-art pressable relative shrink-0 overflow-hidden border-0 bg-raised p-0"
          style={{ width: "var(--media-art)", height: "var(--media-art)" }}
          onClick={() => void native.MediaFocusPlayer()}
          aria-label={`Open ${media.app}`}
          title={`Open ${media.app}`}
          data-testid="media-art"
        >
          <AnimatePresence initial={false}>
            {media.artwork ? (
              <motion.img
                key={media.artwork.slice(-48)}
                src={media.artwork}
                alt=""
                draggable={false}
                className="absolute inset-0 size-full object-cover"
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
                exit={{ opacity: 0, transition: { duration: 0.2 } }}
              />
            ) : (
              <span className="absolute inset-0 grid place-items-center text-ink-3"><Music2 size={28} aria-hidden /></span>
            )}
          </AnimatePresence>
        </button>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start justify-between gap-3 pr-5">
            <div className="min-w-0 overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.h2
                  key={media.title}
                  className="truncate text-lg font-[var(--weight-semibold)] leading-tight tracking-[var(--tracking-tight)] text-ink-0"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
                  exit={{ opacity: 0, y: -10, transition: { duration: 0.16 } }}
                  data-testid="media-title"
                >
                  {media.title}
                </motion.h2>
              </AnimatePresence>
              <p className="truncate text-sm text-ink-2">{media.artist || media.album}</p>
            </div>
            <SourceChip media={media} native={native} />
          </div>
          {config.lyrics ? <LyricsLine media={live} config={config} native={native} /> : media.album && media.artist && <p className="truncate text-xs text-ink-2">{media.album}</p>}

          <div className="mt-auto flex items-center justify-end gap-1 pb-1">
            <button className="media-ctl" onClick={() => void native.MediaPrevious()} disabled={!media.canPrev} aria-label="Previous track" data-testid="media-prev">
              <SkipBack size={22} fill="currentColor" aria-hidden />
            </button>
            <button className="media-ctl media-ctl-main" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"} data-testid="media-playpause" data-playing={playing}>
              {playing ? <Pause size={30} fill="currentColor" aria-hidden /> : <Play size={30} fill="currentColor" aria-hidden />}
            </button>
            <button className="media-ctl" onClick={() => void native.MediaNext()} disabled={!media.canNext} aria-label="Next track" data-testid="media-next">
              <SkipForward size={22} fill="currentColor" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {/* Full-width scrub bar: drag to seek (preview while dragging), elapsed left, remaining right. */}
      <div className="mt-3">
        <div
          ref={trackRef}
          className={`media-track group relative flex h-4 items-center ${media.canSeek ? "cursor-pointer" : ""}`}
          role="slider"
          aria-label="Playback position"
          aria-valuemin={0}
          aria-valuemax={Math.round(media.duration)}
          aria-valuenow={Math.round(pos)}
          aria-valuetext={`${mmss(pos)} of ${mmss(media.duration)}`}
          aria-disabled={!media.canSeek}
          tabIndex={media.canSeek ? 0 : -1}
          data-testid="scrubber"
          onPointerDown={(e) => {
            if (!media.canSeek) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setScrub(at(e.clientX));
          }}
          onPointerMove={(e) => {
            if (!media.canSeek) return;
            setHoverAt(at(e.clientX));
            if (scrub !== null) setScrub(at(e.clientX));
          }}
          onPointerLeave={() => setHoverAt(null)}
          onPointerUp={(e) => {
            if (scrub === null) return;
            const target = at(e.clientX);
            setScrub(null);
            void native.MediaSeek(target);
          }}
          onKeyDown={(e) => {
            if (!media.canSeek) return;
            if (e.key === "ArrowRight") void native.MediaSeek(Math.min(media.duration, pos + 5));
            if (e.key === "ArrowLeft") void native.MediaSeek(Math.max(0, pos - 5));
          }}
        >
          <Progress pct={pct} style={config.progressStyle} />
          {hoverAt !== null && scrub === null && media.canSeek && (
            <span className="num pointer-events-none absolute -top-5 rounded-[6px] bg-[var(--notch-bg)] px-1.5 py-0.5 text-2xs text-ink-0" style={{ left: `calc(${(hoverAt / media.duration) * 100}% - 16px)` }}>
              {mmss(hoverAt)}
            </span>
          )}
        </div>
        <div className="num mt-1 flex justify-between text-2xs text-ink-2">
          <span>{mmss(pos)}</span>
          <span>{media.duration > 0 ? `-${mmss(Math.max(0, media.duration - pos))}` : "Live"}</span>
        </div>
      </div>

      <AnimatePresence>
        {volume && (
          <motion.div
            key="vol"
            className="absolute right-0 top-8 flex items-center gap-2 rounded-control bg-[var(--notch-bg)] px-2.5 py-1.5 text-2xs text-ink-0 shadow-[var(--shadow-card)]"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            data-testid="media-volume"
            role="status"
          >
            <Volume2 size={12} aria-hidden />
            <span className="h-1 w-16 overflow-hidden rounded-control bg-[var(--fill-track)]">
              <span className="block h-full bg-ink-0" style={{ width: `${volume.v * 100}%` }} />
            </span>
            <span className="num w-7 text-right">{Math.round(volume.v * 100)}%</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
