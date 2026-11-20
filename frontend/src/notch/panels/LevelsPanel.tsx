import { Sun } from "lucide-react";
import type { LevelsState, NativeApi } from "../../bridge/types";
import { Slider } from "../../components/Slider";
import { volumeIcon } from "../Hud";

/** Volume & brightness module (card tab and pop-out tile). */
export function LevelsPanel({ levels, native, compact }: { levels: LevelsState; native: NativeApi; compact?: boolean }) {
  const VolIcon = volumeIcon(levels);
  const volPct = Math.round((levels.muted ? 0 : levels.volume) * 100);
  return (
    <div className={`flex h-full flex-col justify-center ${compact ? "gap-3" : "gap-6 px-2"}`} data-testid="levels-panel">
      <div className="flex items-center gap-4">
        <VolIcon size={18} className="shrink-0 text-ink-1" aria-hidden />
        <div className="min-w-0 flex-1">
          {!compact && <p className="mb-1 text-xs text-ink-2">Volume</p>}
          <Slider
            label="Volume"
            value={levels.muted ? 0 : levels.volume}
            valueText={levels.muted ? "Muted" : `${volPct}%`}
            onChange={(v) => void native.SetVolume(v)}
            testId="volume-slider"
          />
        </div>
        <span className="num w-10 text-right text-sm text-ink-0">{levels.muted ? "off" : `${volPct}%`}</span>
      </div>

      <div className="flex items-center gap-4">
        <Sun size={18} className="shrink-0 text-ink-1" aria-hidden />
        <div className="min-w-0 flex-1">
          {!compact && <p className="mb-1 text-xs text-ink-2">Brightness</p>}
          {levels.brightnessSupported ? (
            <Slider
              label="Brightness"
              value={(levels.brightness ?? 0) / 100}
              valueText={`${levels.brightness ?? 0}%`}
              onChange={(v) => void native.SetBrightness(Math.round(v * 100))}
              testId="brightness-slider"
            />
          ) : (
            <p className="text-xs text-ink-2" data-testid="brightness-unsupported">Brightness is unsupported on this display.</p>
          )}
        </div>
        <span className="num w-10 text-right text-sm text-ink-0">{levels.brightnessSupported ? `${levels.brightness ?? 0}%` : ""}</span>
      </div>
    </div>
  );
}
