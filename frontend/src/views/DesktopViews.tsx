import { CornerUpLeft, GripVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TileModule } from "../bridge/types";
import { useStore } from "../state/store";
import { MediaPanel } from "../notch/panels/MediaPanel";
import { ClipboardPanel } from "../notch/panels/ClipboardPanel";
import { LevelsPanel } from "../notch/panels/LevelsPanel";
import { MicTile } from "../notch/panels/MicTile";
import { WIDGETS, Widget } from "../notch/widgets/Widgets";

const TITLES: Record<string, string> = { media: "Now playing", mic: "Microphone", clipboard: "Clipboard", levels: "Levels" };

/* ---------------- Pop-out tile ---------------- */
export function TileView({ module }: { module: TileModule }) {
  const { state, bridge } = useStore();
  if (!state || !bridge) return null;
  const n = bridge.native;
  const widget = module.startsWith("widget:") ? state.config.widgets.items.find((w) => `widget:${w.id}` === module) : undefined;
  const title = widget ? WIDGETS[widget.kind].label : TITLES[module];
  return (
    <div className="flex h-full flex-col bg-surface-1 text-ink-0" data-testid="tile" data-module={module}>
      <header className="flex h-8 shrink-0 items-center gap-1 pl-1 pr-1">
        <button
          className="icon-btn size-7 cursor-grab touch-none text-ink-3 hover:text-ink-0"
          aria-label={`Move ${title}. Drop it on the island to put it back`}
          title="Drag to move. Drop on the island to put it back"
          onPointerDown={() => void n.BeginTileMove(module)}
          data-testid="tile-move"
        >
          <GripVertical size={14} aria-hidden />
        </button>
        <span className="flex-1 truncate text-xs text-ink-2">{title}</span>
        <button className="icon-btn pressable size-7" aria-label="Return to island" title="Return to island" onClick={() => n.AttachTile(module)} data-testid="tile-return">
          <CornerUpLeft size={14} aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 px-4 pb-3" style={{ ["--media-art" as string]: "120px" }}>
        {module === "media" && <MediaPanel media={state.media} native={n} config={state.config.media} />}
        {widget && (
          <div className="grid h-full grid-cols-1 [&>section]:col-span-1" data-testid="tile-widget">
            <Widget state={state} bridge={bridge} w={widget} />
          </div>
        )}
        {module === "mic" && <MicTile state={state} native={n} />}
        {module === "clipboard" && <ClipboardPanel items={state.clipboard} native={n} max={state.config.clipboard.maxItems} />}
        {module === "levels" && <LevelsPanel levels={state.levels} native={n} compact />}
      </div>
    </div>
  );
}

/* ---------------- Video wallpaper ---------------- */
/** A muted looping <video>. The host picks the file and says when to play or pause (lock, fullscreen apps). */
export function WallpaperView() {
  const { wallpaper } = useStore();
  const ref = useRef<HTMLVideoElement>(null);
  const preview = new URLSearchParams(location.search).get("src");
  const src = wallpaper?.src ?? preview;
  const playing = wallpaper?.playing ?? true;

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (playing) void v.play().catch(() => {});
    else v.pause();
  }, [playing, src]);

  return (
    <div className="h-full bg-black" data-testid="wallpaper" data-playing={playing}>
      {src && <video ref={ref} className="size-full object-cover" src={src} loop autoPlay muted playsInline disablePictureInPicture data-testid="wallpaper-video" />}
    </div>
  );
}

/* ---------------- Desktop clock ---------------- */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id: number;
    const schedule = () => {
      const d = new Date();
      id = window.setTimeout(() => {
        setNow(new Date());
        schedule();
      }, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    schedule();
    return () => clearTimeout(id);
  }, []);
  return now;
}

export function ClockView() {
  const now = useMinuteClock();
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = now.toLocaleDateString([], { weekday: "long" });
  const date = now.toLocaleDateString([], { day: "numeric", month: "long" });
  return (
    <div className="flex h-full flex-col justify-center bg-glass-solid px-5 text-ink-0" data-testid="desk-clock" aria-label={`${day}, ${date}, ${time}`}>
      <p className="text-sm text-ink-1">{day}</p>
      <p className="text-[2.5rem] font-[var(--weight-regular)] leading-[var(--leading-tight)] tracking-[var(--tracking-tight)] [font-variant-numeric:tabular-nums]">{time}</p>
      <p className="text-xs text-ink-2">{date}</p>
    </div>
  );
}
