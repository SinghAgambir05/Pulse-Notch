import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Bridge } from "../../bridge/bridge";
import { useStore } from "../../state/store";

/** A value kept in the host's data.json (to-dos, notes). Loads once, saves on every change. */
export function useData<T>(bridge: Bridge | null, key: string, initial: T): [T, (v: T) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    void bridge.native.GetData(key).then((j) => {
      if (!live) return;
      const v = JSON.parse(j) as T | null;
      if (v !== null) setValue(v);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [bridge, key]);
  const save = (v: T) => {
    setValue(v);
    void bridge?.native.SetData(key, JSON.stringify(v));
  };
  return [value, save, loaded];
}

/* JSON from the web (weather, air quality, rates), cached per URL so reopening the card is instant. */
const cache = new Map<string, { at: number; data: unknown }>();
export function useFetchJson<T>(url: string | null, ttlMs: number): { data: T | null; error: boolean } {
  const hit = url ? cache.get(url) : undefined;
  const [state, setState] = useState<{ data: T | null; error: boolean }>({ data: (hit?.data as T) ?? null, error: false });
  useEffect(() => {
    if (!url) return;
    const c = cache.get(url);
    if (c && Date.now() - c.at < ttlMs) {
      setState({ data: c.data as T, error: false });
      return;
    }
    const ctl = new AbortController();
    fetch(url, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: unknown) => {
        cache.set(url, { at: Date.now(), data });
        setState({ data: data as T, error: false });
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setState((s) => ({ data: s.data, error: true }));
      });
    return () => ctl.abort();
  }, [url, ttlMs]);
  return state;
}

/** Ping / website check through the host, repeated while the widget is on screen. */
let probeSeq = 0;
export function useProbe(bridge: Bridge | null, kind: "ping" | "website", target: string, everyMs: number) {
  const { probes } = useStore();
  const id = useRef(`p${++probeSeq}`);
  useEffect(() => {
    if (!bridge || !target) return;
    const run = () => void bridge.native.RunProbe(id.current, kind, target);
    run();
    const t = setInterval(run, everyMs);
    return () => clearInterval(t);
  }, [bridge, kind, target, everyMs]);
  return probes[id.current] ?? null;
}

/* ---------- Focus timer: one shared timer the pill can show while it runs ---------- */
export type Focus = { phase: "focus" | "break"; endsAt: number | null; remainingMs: number; running: boolean };
let focus: Focus = { phase: "focus", endsAt: null, remainingMs: 25 * 60_000, running: false };
const focusSubs = new Set<() => void>();
const emitFocus = () => focusSubs.forEach((f) => f());
export const focusTimer = {
  get: () => focus,
  subscribe(f: () => void) {
    focusSubs.add(f);
    return () => focusSubs.delete(f);
  },
  start() {
    if (focus.running) return;
    focus = { ...focus, running: true, endsAt: Date.now() + focus.remainingMs };
    emitFocus();
  },
  pause() {
    if (!focus.running || !focus.endsAt) return;
    focus = { ...focus, running: false, remainingMs: Math.max(0, focus.endsAt - Date.now()), endsAt: null };
    emitFocus();
  },
  reset(minutes: number, phase: Focus["phase"] = "focus") {
    focus = { phase, running: false, endsAt: null, remainingMs: minutes * 60_000 };
    emitFocus();
  },
  /** Called each tick: when a phase ends, switch to the other one and keep going. */
  tick(focusMin: number, breakMin: number) {
    if (!focus.running || !focus.endsAt || Date.now() < focus.endsAt) return false;
    const phase = focus.phase === "focus" ? "break" : "focus";
    const ms = (phase === "focus" ? focusMin : breakMin) * 60_000;
    focus = { phase, running: true, endsAt: Date.now() + ms, remainingMs: ms };
    emitFocus();
    return true;
  },
};
export function useFocus() {
  return useSyncExternalStore(focusTimer.subscribe, focusTimer.get);
}
export function focusLeft(f: Focus) {
  return f.running && f.endsAt ? Math.max(0, f.endsAt - Date.now()) : f.remainingMs;
}

/* ---------- small maths ---------- */

/** Safe calculator: numbers, + − × ÷ %, parentheses. No eval. */
export function calc(src: string): number | null {
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/\s+/g, "");
  let i = 0;
  const peek = () => s[i];
  const num = (): number | null => {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (peek() !== ")") return null;
      i++;
      return v;
    }
    if (peek() === "-") {
      i++;
      const v = num();
      return v === null ? null : -v;
    }
    const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    let v = Number(m[0]);
    while (peek() === "%") {
      i++;
      v /= 100;
    }
    return v;
  };
  const term = (): number | null => {
    let v = num();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = s[i++];
      const r = num();
      if (r === null) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const expr = (): number | null => {
    let v = term();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = s[i++];
      const r = term();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  if (!s) return null;
  const v = expr();
  return v === null || i !== s.length || !Number.isFinite(v) ? null : v;
}

/** Moon phase 0..1 (0 new, 0.5 full) from a known new moon. */
export function moonPhase(d = new Date()) {
  const synodic = 29.530588853;
  const days = (d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  return ((days % synodic) + synodic) % synodic / synodic;
}
export function moonName(p: number) {
  const names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
  return names[Math.round(p * 8) % 8];
}

/** WMO weather codes (Open-Meteo) → short words. */
export function weatherWords(code: number) {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Showers";
  if (code <= 86) return "Snow showers";
  return "Thunderstorm";
}
