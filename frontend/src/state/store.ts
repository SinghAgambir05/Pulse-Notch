import { useEffect, useState, useSyncExternalStore } from "react";
import { getBridge, type Bridge } from "../bridge/bridge";
import type { Alert, AppState, HostEvent, Lyrics, ProbeResult, View } from "../bridge/types";
import { applyIslandStyle } from "../lib/island";

export type Hud = { kind: "volume" | "brightness"; seq: number };
type Snapshot = {
  state: AppState | null;
  bridge: Bridge | null;
  hoverInside: boolean | null;
  peek: boolean;
  command: { cmd: "toggle"; seq: number } | null;
  lyrics: Lyrics | null;
  probes: Record<string, ProbeResult>;
  /** The alert currently sliding out of the island (newest first wins). */
  liveAlert: Alert | null;
  hostDrag: { state: "enter" | "leave" | "drop"; seq: number } | null;
  hud: Hud | null;
  wallpaper: { src: string | null; playing: boolean } | null;
  backdrop: { src: string; lum: number } | null;
};

let snapshot: Snapshot = { state: null, bridge: null, hoverInside: null, peek: false, command: null, lyrics: null, probes: {}, liveAlert: null, hostDrag: null, hud: null, wallpaper: null, backdrop: null };
let hudSeq = 0;
let dragSeq = 0;
const subs = new Set<() => void>();
const set = (next: Partial<Snapshot>) => {
  // Island look (theme, shape, corners, alignment) lands on <html> before the render that reads it.
  const cfg = next.state?.config;
  if (cfg && cfg !== snapshot.state?.config) applyIslandStyle(cfg);
  snapshot = { ...snapshot, ...next };
  subs.forEach((s) => s());
};

function apply(state: AppState, e: HostEvent): AppState {
  switch (e.type) {
    case "state": return e.payload;
    case "media": return { ...state, media: e.payload };
    case "mic": return { ...state, mic: e.payload };
    case "clipboard": return { ...state, clipboard: e.payload };
    case "shelf": return { ...state, shelf: e.payload };
    case "phone": return { ...state, phone: e.payload };
    case "notifications": return { ...state, notifications: e.payload };
    case "game": return { ...state, game: e.payload };
    case "taskbar": return { ...state, taskbar: e.payload };
    case "config": return { ...state, config: e.payload };
    case "startup": return { ...state, startupRegistered: e.payload.registered };
    case "system": return { ...state, system: e.payload };
    case "reminders": return { ...state, reminders: e.payload };
    case "alerts": return { ...state, alerts: e.payload };
    case "alert": return state;
    case "mediaSessions": return { ...state, mediaSessions: e.payload };
    case "mediaApps": return { ...state, mediaApps: e.payload };
    case "volume-changed": return { ...state, levels: { ...state.levels, volume: e.payload.level, muted: e.payload.muted } };
    case "brightness-changed": return { ...state, levels: { ...state.levels, brightness: e.payload.level, brightnessSupported: e.payload.supported } };
    default: return state;
  }
}

let started = false;
/** HUD fires only when a value actually changed (not on the initial reading or a repeat). */
function hudFor(prev: AppState, e: HostEvent): Hud["kind"] | null {
  if (e.type === "volume-changed")
    return Math.abs(prev.levels.volume - e.payload.level) > 0.001 || prev.levels.muted !== e.payload.muted ? "volume" : null;
  if (e.type === "brightness-changed")
    return e.payload.supported && prev.levels.brightnessSupported && prev.levels.brightness !== e.payload.level ? "brightness" : null;
  return null;
}

export function startStore(view: View) {
  if (started) return;
  started = true;
  void getBridge().then(async (bridge) => {
    bridge.onEvent((e) => {
      if (e.type === "hover") return set({ hoverInside: e.payload.inside });
      if (e.type === "peek") return set({ peek: e.payload.on });
      if (e.type === "command") return set({ command: { cmd: e.payload.cmd, seq: ++dragSeq } });
      if (e.type === "lyrics") return set({ lyrics: e.payload });
      if (e.type === "alert") set({ liveAlert: e.payload });
      if (e.type === "probe") return set({ probes: { ...snapshot.probes, [e.payload.id]: e.payload } });
      if (e.type === "drag") return set({ hostDrag: { state: e.payload.state, seq: ++dragSeq } });
      if (e.type === "wallpaper") return set({ wallpaper: e.payload });
      if (e.type === "backdrop") return set({ backdrop: e.payload });
      if (e.type === "firstRun") return set({});
      if (!snapshot.state) return;
      const kind = hudFor(snapshot.state, e);
      set({ state: apply(snapshot.state, e), ...(kind ? { hud: { kind, seq: ++hudSeq } } : {}) });
    });
    const state = await bridge.loadState();
    set({ bridge, state });
    bridge.post({ type: "ready", view });
  });
}

/** The island has finished showing an alert. */
export function clearLiveAlert(id: string) {
  if (snapshot.liveAlert?.id === id) set({ liveAlert: null });
}

export function useStore(): Snapshot {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => snapshot,
  );
}

/** Re-renders once per `ms` while `active`; does nothing (no timers) otherwise. */
export function useTicker(active: boolean, ms: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return tick;
}
