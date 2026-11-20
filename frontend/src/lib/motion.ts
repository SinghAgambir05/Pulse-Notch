// Motion presets read from tokens.css at runtime, so tokens stay the single source of truth.
import type { Transition } from "framer-motion";

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const num = (name: string, fallback: number) => {
  const v = parseFloat(css(name));
  return Number.isFinite(v) ? v : fallback;
};
const bezier = (name: string): [number, number, number, number] => {
  const m = css(name).match(/cubic-bezier\(([^)]+)\)/);
  const parts = m ? m[1].split(",").map((p) => parseFloat(p)) : [0.23, 1, 0.32, 1];
  return [parts[0], parts[1], parts[2], parts[3]];
};

export interface MotionTokens {
  expand: Transition;
  collapse: Transition;
  status: Transition;
  content: Transition;
  contentExit: Transition;
  hoverIntentMs: number;
  leaveGraceMs: number;
  enterScale: number;
  crossfadeBlur: string;
}

let cached: MotionTokens | null = null;
export function motionTokens(): MotionTokens {
  if (cached) return cached;
  const dur = num("--dur-content", 180) / 1000;
  cached = {
    // Dynamic-island morph: springs (interruptible, keep velocity when reversed mid-flight).
    expand: { type: "spring", duration: num("--spring-expand-duration", 0.42), bounce: num("--spring-expand-bounce", 0.16) },
    // Collapse is always snappier than expand: shorter perceptual duration, no bounce.
    collapse: { type: "spring", duration: num("--spring-collapse-duration", 0.26), bounce: num("--spring-collapse-bounce", 0) },
    status: { type: "spring", duration: num("--spring-status-duration", 0.32), bounce: 0.1 },
    content: { duration: dur, ease: bezier("--ease-out") },
    // Exits run at ~2/3 of enters, same curve.
    contentExit: { duration: dur * 0.66, ease: bezier("--ease-out") },
    hoverIntentMs: num("--hover-intent-ms", 120),
    leaveGraceMs: num("--leave-grace-ms", 260),
    enterScale: num("--enter-scale", 0.96),
    crossfadeBlur: css("--crossfade-blur") || "2px",
  };
  return cached;
}

export const px = (name: string) => num(name, 0);
