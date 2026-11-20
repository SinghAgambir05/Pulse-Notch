import { ChevronUp, Pause, Play, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import type { TaskbarApp } from "../bridge/types";
import { useStore } from "../state/store";

/** PulseNotch's own mark: a pill over a baseline. Original, not a platform logo. */
function Mark() {
  return (
    <svg viewBox="0 0 20 20" className="size-5" aria-hidden>
      <rect x="4" y="3" width="12" height="6" rx="3" fill="var(--accent)" />
      <rect x="3" y="12" width="14" height="2" rx="1" fill="var(--ink-1)" />
      <rect x="6" y="16" width="8" height="1.5" rx="0.75" fill="var(--ink-3)" />
    </svg>
  );
}

function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Wake once per minute, aligned to the minute boundary. No per-second timer.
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

function AppButton({ app, onClick }: { app: TaskbarApp; onClick: () => void }) {
  return (
    <button
      className={`pressable relative grid size-10 place-items-center rounded-[var(--radius-row)] border-0 ${app.active ? "bg-raised" : "bg-transparent hover:bg-raised"}`}
      title={app.name}
      aria-label={app.name + (app.open ? (app.active ? ", active" : ", open") : "")}
      aria-pressed={app.active}
      onClick={onClick}
      data-testid="taskbar-app"
    >
      {app.icon ? (
        <img src={app.icon} alt="" className="size-6" draggable={false} />
      ) : (
        <span className="grid size-6 place-items-center rounded-[6px] bg-surface-2 text-xs font-[var(--weight-semibold)] text-ink-1">{app.name.slice(0, 1)}</span>
      )}
      {app.open && <span className={`absolute bottom-0.5 h-[3px] rounded-control ${app.active ? "w-4 bg-accent" : "w-1.5 bg-ink-2"}`} aria-hidden />}
    </button>
  );
}

export function Taskbar() {
  const { state, bridge } = useStore();
  const now = useMinuteClock();
  if (!state || !bridge) return null;
  const { media } = state;
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const date = now.toLocaleDateString([], { day: "numeric", month: "short" });

  return (
    <div className="flex h-full items-center gap-1 border-t border-hairline bg-glass-solid px-2 text-ink-0" data-testid="taskbar" role="toolbar" aria-label="Taskbar">
      <button className="pressable grid size-10 place-items-center rounded-[var(--radius-row)] border-0 bg-transparent hover:bg-raised" aria-label="Start" title="Start" onClick={() => bridge.native.TaskbarOpenStart()}>
        <Mark />
      </button>
      <div className="mx-1 h-6 w-px bg-hairline-strong" aria-hidden />
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {state.taskbar.map((app) => (
          <AppButton key={app.id} app={app} onClick={() => bridge.native.TaskbarActivate(app.id)} />
        ))}
      </div>

      {media && (
        <div className="flex max-w-64 items-center gap-2 rounded-[var(--radius-row)] px-2 py-1 hover:bg-raised" data-testid="taskbar-media">
          {media.artwork && <img src={media.artwork} alt="" className="size-7 rounded-[6px] object-cover" />}
          <span className="min-w-0">
            <span className="block truncate text-xs text-ink-0">{media.title}</span>
            <span className="block truncate text-2xs text-ink-2">{media.artist}</span>
          </span>
          <button className="icon-btn pressable size-7" aria-label={media.isPlaying ? "Pause" : "Play"} onClick={() => bridge.native.MediaPlayPause()}>
            {media.isPlaying ? <Pause size={14} fill="currentColor" aria-hidden /> : <Play size={14} fill="currentColor" aria-hidden />}
          </button>
        </div>
      )}

      <button className="icon-btn pressable" aria-label="Show hidden tray icons" title="Tray" onClick={() => bridge.native.TaskbarOpenTray()}>
        <ChevronUp size={16} aria-hidden />
      </button>
      <button className="icon-btn pressable" aria-label="Quick settings" title="Quick settings" onClick={() => bridge.native.TaskbarOpenQuickSettings()}>
        <SlidersHorizontal size={16} aria-hidden />
      </button>
      <div className="num px-2 text-right leading-[var(--leading-tight)]" aria-label={`${time}, ${date}`}>
        <div className="text-xs text-ink-0">{time}</div>
        <div className="text-2xs text-ink-2">{date}</div>
      </div>
    </div>
  );
}
