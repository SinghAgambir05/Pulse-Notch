import { Sun, Volume1, Volume2, VolumeX } from "lucide-react";
import type { LevelsState } from "../bridge/types";
import type { Hud as HudEvent } from "../state/store";

export function volumeIcon(levels: LevelsState) {
  if (levels.muted || levels.volume === 0) return VolumeX;
  return levels.volume < 0.5 ? Volume1 : Volume2;
}

/**
 * Short-lived volume/brightness indicator inside the island. The island's own geometry spring
 * (status family) carries the motion; this component only lays out icon, bar and value.
 * variant "pill": fills the collapsed pill. "chip": sits inline in the open card's header.
 */
export function HudIndicator({ hud, levels, variant }: { hud: HudEvent; levels: LevelsState; variant: "pill" | "chip" }) {
  const isVolume = hud.kind === "volume";
  const value = isVolume ? (levels.muted ? 0 : levels.volume) : (levels.brightness ?? 0) / 100;
  const pct = Math.round(value * 100);
  const Icon = isVolume ? volumeIcon(levels) : Sun;
  const label = isVolume ? (levels.muted ? "Muted" : `Volume ${pct}%`) : `Brightness ${pct}%`;
  return (
    <div
      className={variant === "pill" ? "flex w-full items-center gap-3 px-3" : "flex h-8 items-center gap-2 rounded-control bg-raised px-3"}
      role="status"
      aria-live="polite"
      aria-label={label}
      data-testid={variant === "pill" ? "hud" : "hud-chip"}
      data-kind={hud.kind}
    >
      <Icon size={15} className={isVolume && levels.muted ? "text-danger" : "text-ink-0"} aria-hidden />
      <div className={`h-1 overflow-hidden rounded-control bg-hairline-strong ${variant === "pill" ? "flex-1" : "w-16"}`}>
        <div className="h-full rounded-control bg-ink-0" style={{ width: `${pct}%` }} />
      </div>
      <span className="num w-8 text-right text-xs text-ink-1">{isVolume && levels.muted ? "off" : pct}</span>
    </div>
  );
}
