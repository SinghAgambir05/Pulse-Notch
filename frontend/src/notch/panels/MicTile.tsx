import { Mic, MicOff } from "lucide-react";
import type { AppState, NativeApi } from "../../bridge/types";
import { mmss } from "../../lib/format";
import { useTicker } from "../../state/store";

/** Mic status module as a pop-out tile: one big mute toggle, device, call timer. */
export function MicTile({ state, native }: { state: AppState; native: NativeApi }) {
  const { mic } = state;
  useTicker(mic.inUse && !!mic.inUseSince, 1000);
  const secs = mic.inUseSince ? (Date.now() - mic.inUseSince) / 1000 : 0;
  if (!mic.available) return <p className="text-xs text-ink-2">No microphone found</p>;
  return (
    <div className="flex h-full items-center gap-3" data-testid="mic-tile">
      <button
        className={`pressable grid size-10 shrink-0 place-items-center rounded-control border-0 ${mic.muted ? "bg-danger-soft text-danger" : mic.inUse ? "bg-warn-soft text-warn" : "bg-raised text-ink-0 hover:bg-hover"}`}
        aria-pressed={mic.muted}
        aria-label={mic.muted ? `Unmute microphone (${mic.hotkey})` : `Mute microphone (${mic.hotkey})`}
        onClick={() => native.ToggleMicMute()}
      >
        {mic.muted ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-ink-0">{mic.muted ? "Muted" : mic.inUse ? "Live" : "Mic on"}</p>
        <p className="truncate text-2xs text-ink-2">{mic.deviceName}</p>
      </div>
      {mic.inUse && state.config.mic.showCallTimer && <span className="num text-sm text-ink-0">{mmss(secs)}</span>}
    </div>
  );
}
