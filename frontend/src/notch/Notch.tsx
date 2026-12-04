import { RainRipples } from "./RainRipples";
import { AnimatePresence, motion } from "framer-motion";
import { CloudOff, CloudRain, Battery, BatteryCharging, Bell, BellRing, LayoutGrid, Timer, ClipboardList, Cpu, Gauge, GripVertical, Layers, MemoryStick, Mic, MicOff, Music2, Settings2, Thermometer, Volume2, Zap } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { AppState, GameState, Material, MicState, TabId, TileModule } from "../bridge/types";
import { formatDate, formatTime, use24h } from "../lib/island";
import type { Bridge } from "../bridge/bridge";
import { destroyGlass, initGlass, holdGlass, refreshGlass, wakeGlass } from "../lib/glass";
import { motionTokens, px } from "../lib/motion";
import { mmss } from "../lib/format";
import { clearLiveAlert, useStore, useTicker } from "../state/store";
import { MediaPanel } from "./panels/MediaPanel";
import { ClipboardPanel } from "./panels/ClipboardPanel";
import { ShelfPanel } from "./panels/ShelfPanel";
import { AlertsPanel } from "./panels/AlertsPanel";
import { LevelsPanel } from "./panels/LevelsPanel";
import { HudIndicator } from "./Hud";
import { WidgetsPanel } from "./widgets/Widgets";
import { ActivityList, AlertStrip } from "./alerts";
import { focusLeft, useFocus } from "./widgets/data";
import { useDetachDrag } from "./useDetachDrag";

type Tab = TabId;
type Mode = "collapsed" | "expanded" | "game" | "hidden" | "alert";

const TABS: { id: Tab; label: string; Icon: typeof Music2 }[] = [
  { id: "media", label: "Now playing", Icon: Music2 },
  { id: "widgets", label: "Widgets", Icon: LayoutGrid },
  { id: "clipboard", label: "Clipboard", Icon: ClipboardList },
  { id: "shelf", label: "Shelf", Icon: Layers },
  { id: "alerts", label: "Alerts", Icon: Bell },
  { id: "levels", label: "Levels", Icon: Volume2 },
];
/** Tabs that can be popped out into their own window. */
const DETACHABLE: Partial<Record<Tab, TileModule>> = { media: "media", clipboard: "clipboard", levels: "levels" };

/** Small grip that starts a pop-out drag. Enter/Space pops out without dragging. */
function DetachHandle({ label, props }: { label: string; props: ReturnType<ReturnType<typeof useDetachDrag>["handleProps"]> }) {
  return (
    <button className="icon-btn size-7 cursor-grab touch-none text-ink-3 hover:text-ink-0" aria-label={label} title={label} data-testid="detach-handle" {...props}>
      <GripVertical size={14} aria-hidden />
    </button>
  );
}

function useCallSeconds(mic: MicState) {
  useTicker(mic.inUse && !!mic.inUseSince, 1000);
  return mic.inUseSince ? (Date.now() - mic.inUseSince) / 1000 : 0;
}

/* ---------------- Collapsed pill content ---------------- */
function PillStatus({ state }: { state: AppState }) {
  const { mic, media, shelf } = state;
  const secs = useCallSeconds(mic);
  const focus = useFocus();
  useTicker(focus.running, 1000);
  const showTimer = mic.inUse && state.config.mic.showCallTimer;

  if (mic.available && mic.muted) {
    return (
      <div className="flex w-full items-center justify-between px-3" data-testid="pill-muted">
        <span className="flex items-center gap-2 text-danger">
          <MicOff size={15} aria-hidden />
          <span className="text-xs font-[var(--weight-medium)]">Mic muted</span>
        </span>
        {showTimer && <span className="num text-xs text-ink-1">{mmss(secs)}</span>}
      </div>
    );
  }
  if (showTimer) {
    return (
      <div className="flex w-full items-center justify-between px-3" data-testid="pill-call">
        <span className="flex items-center gap-2 text-warn">
          <span className="size-2 rounded-control bg-warn" aria-hidden />
          <Mic size={15} aria-hidden />
        </span>
        <span className="num text-xs text-ink-0" aria-label={`Mic live for ${mmss(secs)}`}>{mmss(secs)}</span>
      </div>
    );
  }
  if (focus.running) {
    return (
      <div className="flex w-full items-center justify-between px-3" data-testid="pill-focus">
        <span className="flex items-center gap-2 text-accent">
          <Timer size={14} aria-hidden />
          <span className="text-xs">{focus.phase === "focus" ? "Focus" : "Break"}</span>
        </span>
        <span className="num text-xs text-ink-0">{mmss(Math.ceil(focusLeft(focus) / 1000))}</span>
      </div>
    );
  }
  const face = state.config.notch.restingFace;
  if (media && (face === "auto" || state.config.notch.musicOnPill)) {
    return (
      <div
        className="flex w-full items-center gap-2 pl-2 pr-3"
        data-testid="pill-media"
        style={{ ["--eq-color" as string]: state.config.media.artGlow && media.accent ? `color-mix(in oklch, ${media.accent} 75%, white)` : "var(--ink-0)" }}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {media.artwork ? (
            <motion.img
              key={media.artwork.slice(-48)}
              src={media.artwork}
              alt=""
              className="size-6 shrink-0 rounded-[7px] object-cover"
              draggable={false}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.25 } }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            />
          ) : (
            <Music2 size={15} className="shrink-0 text-ink-1" aria-hidden />
          )}
        </AnimatePresence>
        <span className="min-w-0 flex-1 overflow-hidden">
          {state.config.media.pillTitle && (
            <span className="marquee block whitespace-nowrap text-2xs text-ink-1" data-testid="pill-title">
              <span>{media.title}{media.artist ? ` — ${media.artist}` : ""}</span>
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {shelf.length > 0 && <span className="num text-2xs text-ink-2">{shelf.length}</span>}
          <span className={`eq ${media.isPlaying ? "is-playing" : ""}`} aria-label={media.isPlaying ? "Playing" : "Paused"} data-testid="pill-eq">
            <i /><i /><i /><i />
          </span>
        </span>
      </div>
    );
  }
  if (face !== "none") return <RestingFace state={state} face={face === "auto" ? "time" : face} />;
  if (shelf.length > 0) {
    return (
      <div className="flex w-full items-center justify-end gap-1 px-3 text-ink-1" data-testid="pill-shelf">
        <Layers size={14} aria-hidden />
        <span className="num text-2xs">{shelf.length}</span>
      </div>
    );
  }
  return <span className="sr-only">PulseNotch</span>;
}

/** What the closed pill shows when nothing live (call, mute, music) needs it. */
function RestingFace({ state, face }: { state: AppState; face: Exclude<AppState["config"]["notch"]["restingFace"], "auto" | "none"> }) {
  const h24 = use24h(state.config, state.clock24);
  useTicker(face === "time" || face === "date", face === "time" ? 1000 : 60_000);
  const { system, shelf } = state;
  const now = new Date();
  let body: ReactNode;
  let label: string;
  switch (face) {
    case "time":
      label = formatTime(now, h24);
      body = <span className="num text-sm font-[var(--weight-medium)] text-ink-0">{label}</span>;
      break;
    case "date":
      label = formatDate(now);
      body = <span className="text-xs font-[var(--weight-medium)] text-ink-0">{label}</span>;
      break;
    case "battery": {
      const Icon = system.charging ? BatteryCharging : Battery;
      label = system.battery === null ? "No battery" : `Battery ${system.battery}%${system.charging ? ", charging" : ""}`;
      body = (
        <span className={`flex items-center gap-1.5 text-xs ${system.battery !== null && system.battery <= 15 && !system.charging ? "text-danger" : "text-ink-0"}`}>
          <Icon size={15} aria-hidden />
          <span className="num">{system.battery === null ? "No battery" : `${system.battery}%`}</span>
        </span>
      );
      break;
    }
    case "cpu":
      label = system.cpu === null ? "CPU" : `CPU ${system.cpu}%`;
      body = (
        <span className="flex items-center gap-1.5 text-xs text-ink-0">
          <Cpu size={14} aria-hidden />
          <span className="num">{system.cpu === null ? "--" : `${system.cpu}%`}</span>
        </span>
      );
      break;
    case "temperature":
      label = system.tempC === null ? "CPU temperature unavailable" : `CPU ${system.tempC}°C`;
      body = (
        <span className="flex items-center gap-1.5 text-xs text-ink-0">
          <Thermometer size={14} aria-hidden />
          <span className="num">{system.tempC === null ? "--" : `${system.tempC}°`}</span>
        </span>
      );
      break;
  }
  return (
    <div className="relative flex w-full items-center justify-center px-3" data-testid="pill-face" data-face={face} aria-label={label}>
      {body}
      {shelf.length > 0 && (
        <span className="absolute right-3 flex items-center gap-1 text-ink-2">
          <Layers size={12} aria-hidden />
          <span className="num text-2xs">{shelf.length}</span>
        </span>
      )}
    </div>
  );
}

/* ---------------- Game strip ---------------- */
function GameStrip({ game }: { game: GameState }) {
  const slim = game.mode === "slim";
  const fps = game.fps !== null ? Math.round(game.fps) : null;
  const pct = (v: number | null) => (v === null ? "--" : `${Math.round(v)}%`);
  return (
    <div className="flex w-full items-center justify-center gap-4 px-4" data-testid="game-strip" data-mode={game.mode}>
      <span className="flex items-baseline gap-1" title={game.fpsUnavailableReason === "needs-admin" ? "Run PulseNotch as administrator to read FPS" : undefined}>
        <Gauge size={13} className="self-center text-accent" aria-hidden />
        <span className="num text-sm font-[var(--weight-semibold)] text-ink-0" data-testid="game-fps">{fps ?? "--"}</span>
        <span className="text-2xs text-ink-2">FPS</span>
      </span>
      {!slim && (
        <>
          <span className="flex items-center gap-1">
            <Cpu size={13} className="text-ink-2" aria-hidden />
            <span className="num text-xs text-ink-0">{pct(game.cpu)}</span>
            <Temp
              c={game.cpuTempC}
              testId="game-cpu-temp"
              missing="CPU temperature needs a sensor driver: Settings › Game strip › Set up"
              note={game.cpuTempSource === "ACPI" ? "Board thermal zone (approximate). Settings › Game strip › Set up for the exact CPU temperature" : game.cpuTempSource === "HWiNFO" ? "From HWiNFO" : undefined}
            />
            <span className="text-2xs text-ink-2">CPU</span>
          </span>
          <span className="flex items-center gap-1">
            <Zap size={13} className="text-ink-2" aria-hidden />
            <span className="num text-xs text-ink-0">{pct(game.gpu)}</span>
            <Temp c={game.gpuTempC} testId="game-gpu-temp" missing="GPU temperature isn't available" />
            <span className="text-2xs text-ink-2">GPU</span>
          </span>
          <span className="flex items-center gap-1">
            <MemoryStick size={13} className="text-ink-2" aria-hidden />
            <span className="num text-xs text-ink-0">{game.ramUsedGb === null ? "--" : game.ramUsedGb.toFixed(1)}</span>
            <span className="text-2xs text-ink-2">GB</span>
          </span>
        </>
      )}
    </div>
  );
}

/** A temperature next to a load reading; warm above 80 °C, hot above 90 °C. */
function Temp({ c, testId, missing, note }: { c: number | null | undefined; testId: string; missing: string; note?: string }) {
  if (c === null || c === undefined)
    return <span className="num text-xs text-ink-2" data-testid={testId} title={missing}>--°</span>;
  const tone = c >= 90 ? "text-danger" : c >= 80 ? "text-warn" : "text-ink-1";
  return <span className={`num text-xs ${tone}`} data-testid={testId} title={note}>{Math.round(c)}°</span>;
}

/* ---------------- Mic control (card header) ---------------- */
function MicControl({ state, bridge }: { state: AppState; bridge: Bridge }) {
  const { mic } = state;
  const secs = useCallSeconds(mic);
  if (!mic.available) {
    return <span className="text-2xs text-ink-2" title="No default microphone found">No mic</span>;
  }
  return (
    <button
      className={`pressable flex h-8 items-center gap-2 rounded-control border-0 px-3 text-xs font-[var(--weight-medium)] ${
        mic.muted ? "bg-danger-soft text-danger hover:bg-danger-soft" : mic.inUse ? "bg-warn-soft text-warn" : "bg-raised text-ink-1 hover:bg-hover hover:text-ink-0"
      }`}
      aria-pressed={mic.muted}
      aria-label={mic.muted ? `Unmute microphone (${mic.hotkey})` : `Mute microphone (${mic.hotkey})`}
      title={`${mic.deviceName} (${mic.hotkey})`}
      onClick={() => bridge.native.ToggleMicMute()}
      data-testid="mic-toggle"
    >
      {mic.muted ? <MicOff size={14} aria-hidden /> : <Mic size={14} aria-hidden />}
      <span>{mic.muted ? "Muted" : mic.inUse ? "Live" : "Mic on"}</span>
      {mic.inUse && state.config.mic.showCallTimer && <span className="num" data-testid="call-timer">{mmss(secs)}</span>}
    </button>
  );
}

/* ---------------- Notch shell ---------------- */
export function Notch() {
  const { state, bridge, hoverInside, peek, hostDrag, hud, backdrop, liveAlert } = useStore();
  const backdropRef = useRef<HTMLDivElement>(null);
  const [hudVisible, setHudVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tab, setTabState] = useState<Tab>(() => (state?.config.notch.rememberTab ? state.config.notch.lastTab : "media"));
  const setTab = useCallback(
    (next: Tab) => {
      setTabState(next);
      if (state?.config.notch.rememberTab) void bridge?.native.SetLastTab(next);
    },
    [bridge, state?.config.notch.rememberTab],
  );
  // The saved tab arrives with the first state: start there.
  const restored = useRef(false);
  useEffect(() => {
    if (!state || restored.current) return;
    restored.current = true;
    if (state.config.notch.rememberTab) setTabState(state.config.notch.lastTab);
  }, [!!state]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragActive, setDragActive] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const timers = useRef<{ enter?: number; leave?: number }>({});
  const pointerInside = useRef(false);
  const releaseGlass = useRef<(() => void) | null>(null);
  const mt = motionTokens();
  const prev = useRef<{ mode: Mode; muted: boolean }>({ mode: "collapsed", muted: false });

  const game = state?.game;
  const gameOn = !!(game?.active && state?.config.game.enabled);
  // A ringing reminder slides in over everything, fullscreen games included, until it's handled.
  const ringing = state?.reminders.find((r) => r.ringing) ?? null;
  const mode: Mode = expanded ? "expanded" : ringing || liveAlert ? "alert" : gameOn ? (game!.mode === "hidden" ? "hidden" : "game") : "collapsed";

  // Appearance: the host sets <html data-material> before first paint; config changes switch live.
  // LiquidGL (WebGL/WebGPU) only exists while Glass is selected.
  const material: Material = state?.config.appearanceMaterial ?? ((document.documentElement.dataset.material as Material) || "glass");
  // Clear glass (blur off): the window is transparent, so the real desktop shows through live, with no
  // captured copy and no shader snapshot to lag behind it.
  // Native glass: Windows' compositor blurs the live desktop behind the island (host side), so the page
  // draws the same see-through shell as clear glass and runs no capture or shader.
  const native = !!state?.nativeGlass && state.config.notch.glassEngine === "native" && state.config.notch.liveGlass && material !== "solid";
  const clear = (material === "glass" && state?.config.notch.blur === "off") || native;
  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.material = material;
    if (clear) document.documentElement.dataset.clear = "";
    else delete document.documentElement.dataset.clear;
    if (native) document.documentElement.dataset.native = "";
    else delete document.documentElement.dataset.native;
    if (material === "glass" && !clear) {
      initGlass({ target: ".notch-pill", snapshot: ".notch-backdrop", dynamic: [".notch-ambient"] });
      if (backdropRef.current?.querySelector("img")?.complete) void recapture(); // snapshot the desktop we already have
    } else destroyGlass();
  }, [!!state, material, clear, native]); // eslint-disable-line react-hooks/exhaustive-deps

  // Adaptive dye: brighter desktop behind the island → stronger dark tint, so white ink stays legible.
  useEffect(() => {
    if (!backdrop) return;
    const alpha = Math.min(0.72, Math.max(0.22, 0.22 + backdrop.lum * 0.55));
    document.documentElement.style.setProperty("--glass-dye-alpha", alpha.toFixed(3));
  }, [backdrop?.lum]); // eslint-disable-line react-hooks/exhaustive-deps

  // Volume/brightness HUD: shows on each change, auto-dismisses.
  useEffect(() => {
    if (!hud || !state?.config.hud.enabled) return;
    setHudVisible(true);
    const t = window.setTimeout(() => setHudVisible(false), px("--hud-dismiss-ms") || 1500);
    return () => clearTimeout(t);
  }, [hud?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pop-out tiles: modules living in their own window leave the card.
  const detached = new Set(state?.config.detachedTiles.map((t) => t.module) ?? []);
  // Tabs in the user's order, minus hidden ones and modules popped out into their own window.
  const order = state?.config.notch.tabs ?? TABS.map((t) => ({ id: t.id, visible: true }));
  const tabs = order
    .filter((o) => o.visible)
    .map((o) => TABS.find((t) => t.id === o.id)!)
    .filter((t) => t && !(DETACHABLE[t.id] && detached.has(DETACHABLE[t.id]!)));
  useEffect(() => {
    if (!tabs.some((t) => t.id === tab)) setTab(tabs[0]?.id ?? "shelf");
  }, [tabs.map((t) => t.id).join(), tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const { drag: detachDrag, handleProps } = useDetachDrag(
    () => shellRef.current?.getBoundingClientRect() ?? null,
    (m) => {
      void bridge?.native.DetachTile(m);
    },
  );

  // Tell the host when we expand/collapse (it lowers WebView2 memory use while collapsed).
  useEffect(() => {
    void bridge?.native.SetExpanded(mode === "expanded" || mode === "alert"); // alert buttons need clicks right away
  }, [bridge, mode]);

  const open = useCallback((next?: Tab) => {
    clearTimeout(timers.current.leave);
    if (next) setTabState(next);
    setExpanded(true);
  }, []);
  const close = useCallback(() => {
    clearTimeout(timers.current.enter);
    setExpanded(false);
    setDragActive(false);
  }, []);

  const scheduleOpen = useCallback(() => {
    clearTimeout(timers.current.leave);
    const trigger = state?.config.notch.openTrigger ?? "smart";
    if (!state?.config.notch.expandOnHover || trigger === "click" || expanded || mode === "alert") return;
    clearTimeout(timers.current.enter);
    timers.current.enter = window.setTimeout(() => open(), mt.hoverIntentMs);
  }, [state?.config.notch.expandOnHover, state?.config.notch.openTrigger, expanded, mode, open, mt.hoverIntentMs]);
  const scheduleClose = useCallback(() => {
    clearTimeout(timers.current.enter);
    clearTimeout(timers.current.leave);
    timers.current.leave = window.setTimeout(close, mt.leaveGraceMs);
  }, [close, mt.leaveGraceMs]);

  // Host-side hover (cursor polling against our reported bounds) backs up DOM pointer events,
  // which can be missed when the window flips between click-through and interactive.
  useEffect(() => {
    if (hoverInside === null || mode === "game" || mode === "hidden" || mode === "alert") return;
    if (hoverInside) {
      if (state?.config.notch.expandOnHover && state.config.notch.openTrigger !== "click") open();
    }
    else if (!pointerInside.current && !dragActive) scheduleClose();
  }, [hoverInside]); // eslint-disable-line react-hooks/exhaustive-deps

  // Open/close shortcut from the host.
  const { command } = useStore();

  // How long an alert stays out: done/info for the configured seconds, needs-input until handled
  // (a minute at most), progress while it keeps updating.
  useEffect(() => {
    if (!liveAlert) return;
    const secs = state?.config.alerts.seconds ?? 6;
    const ms =
      liveAlert.kind === "needs-input" ? 60_000
      : liveAlert.kind === "progress" ? ((liveAlert.progress ?? 0) >= 1 ? 2500 : 30_000)
      : secs * 1000;
    const t = setTimeout(() => clearLiveAlert(liveAlert.id), ms);
    return () => clearTimeout(t);
  }, [liveAlert?.id, liveAlert?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!command || mode === "game" || mode === "hidden") return;
    if (expanded) close();
    else open();
  }, [command?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Native OLE drop (composition hosting): the host handles the files and tells us the drag state.
  useEffect(() => {
    if (!hostDrag) return;
    if (hostDrag.state === "enter") {
      setDragActive(true);
      open("shelf");
    } else {
      setDragActive(false);
      if (hostDrag.state === "leave") scheduleClose();
    }
  }, [hostDrag?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape collapses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  // File drag onto the notch: expand to the shelf and accept the drop.
  useEffect(() => {
    if (!bridge) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragActive(true);
      open("shelf");
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        setDragActive(false);
        scheduleClose();
      }
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragActive(false);
      bridge.postFiles(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [bridge, open, scheduleClose]);

  // The captured desktop is visible only inside the island, tracking the morph frame by frame.
  // (The glass snapshot always holds the full open footprint, so the clip never has to lead.)
  // `latest` comes straight from the spring (this frame's values); the DOM rect would lag a frame.
  const applyClip = useCallback((latest?: { width?: unknown; height?: unknown }) => {
    const el = backdropRef.current;
    const shell = shellRef.current;
    if (!el || !shell) return;
    const box = el.getBoundingClientRect();
    const r = shell.getBoundingClientRect();
    const w = typeof latest?.width === "number" ? latest.width : r.width;
    const h = typeof latest?.height === "number" ? latest.height : r.height;
    if (w <= 0) {
      el.style.clipPath = "inset(100%)";
      return;
    }
    const align = document.documentElement.dataset.align;
    const shellLeft = align === "left" ? 0 : align === "right" ? window.innerWidth - w : window.innerWidth / 2 - w / 2;
    const left = shellLeft - box.left;
    const top = px("--notch-top") - box.top;
    const radius = px(w > px("--notch-w-status") ? "--radius-card" : "--radius-pill-collapsed");
    el.style.clipPath = `inset(${top}px ${box.width - left - w}px ${box.height - top - h}px ${left}px round ${radius}px)`;
  }, []);

  // New desktop pixels: snapshot the island's whole footprint once (clip opened for that capture
  // only), then go back to showing just the island. Morphs never re-snapshot, they only move the clip.
  const recapture = useCallback(async () => {
    const el = backdropRef.current;
    if (!el) return;
    el.style.clipPath = `inset(0 round ${px("--radius-card")}px)`;
    try {
      await refreshGlass();
    } finally {
      applyClip();
    }
  }, [applyClip]);

  // Report rendered bounds to the host for click-through hit-testing. Coalesced to one per frame.
  const boundsRaf = useRef<number | null>(null);
  const reportBounds = useCallback(() => {
    if (boundsRaf.current !== null || !bridge) return;
    boundsRaf.current = requestAnimationFrame(() => {
      boundsRaf.current = null;
      const el = shellRef.current;
      if (!el) return bridge.post({ type: "bounds", x: 0, y: 0, w: 0, h: 0, dpr: devicePixelRatio });
      const r = el.getBoundingClientRect();
      // Corner radius and opacity let the host's native blur follow the island's exact shape and fade.
      const cs = getComputedStyle(el);
      const radius = parseFloat(cs.borderBottomLeftRadius) || 0;
      bridge.post({ type: "bounds", x: r.left, y: r.top, w: r.width, h: r.height, r: radius, o: parseFloat(cs.opacity) || 0, dpr: devicePixelRatio });
    });
  }, [bridge]);
  useLayoutEffect(() => {
    reportBounds();
  }, [mode, reportBounds]);
  useEffect(() => {
    prev.current = { mode, muted: !!state?.mic.muted };
  });

  if (!state || !bridge) return null;

  const showHud = hudVisible && !!hud && state.config.hud.enabled;
  const statusWide = showHud || (state.mic.available && state.mic.muted) || (state.mic.inUse && state.config.mic.showCallTimer);
  // Notch shape: the island extends above the screen by --notch-lift so its top corners are off-screen.
  const lift = px("--notch-lift");
  const geometry = {
    collapsed: { width: px(statusWide ? "--notch-w-status" : "--notch-w-collapsed"), height: px("--notch-h-collapsed") + lift, borderRadius: px("--radius-pill-collapsed") },
    expanded: { width: px("--notch-w-expanded"), height: px("--notch-h-expanded") + lift, borderRadius: px("--radius-card") },
    game: { width: px(game?.mode === "slim" ? "--notch-w-game-slim" : "--notch-w-game"), height: px("--notch-h-game") + lift, borderRadius: px("--radius-pill-collapsed") },
    hidden: { width: 0, height: 0, borderRadius: 0 },
    alert: { width: px("--notch-w-alert") || 380, height: (px("--notch-h-alert") || 52) + lift, borderRadius: px("--radius-pill-collapsed") + 6 },
  }[mode];
  // Expand springs open; collapse is shorter with no bounce (always snappier than expand).
  // A mute flip comes from the hotkey (keyboard-initiated, frequent): it changes width instantly.
  const muteFlipped = prev.current.muted !== state.mic.muted && prev.current.mode === mode;
  const transition =
    mode === "expanded" ? mt.expand : prev.current.mode === "expanded" ? mt.collapse : muteFlipped ? { duration: 0 } : mt.status;
  const ambient = mode === "expanded" && tab === "media" && state.config.media.artGlow && state.media?.artwork;

  const shellAnim = {
    initial: false as const,
    // While a click goes through to the app underneath, the pill fades so the user sees what they're clicking.
    animate: { ...geometry, opacity: mode === "hidden" ? 0 : peek && mode === "collapsed" ? 0.18 : 1 },
    transition,
  };

  return (
    <>
      {/* The real desktop behind the island (host capture) + artwork glow. liquidGL's snapshot source. */}
      <div className="notch-backdrop" ref={backdropRef} aria-hidden data-testid="notch-backdrop" data-has-image={!!backdrop && state.config.notch.liveGlass}>
        {backdrop && state.config.notch.liveGlass && !clear && <img src={backdrop.src} alt="" decoding="async" onLoad={() => void recapture()} />}
        <div className="notch-ambient" data-on={ambient ? "true" : "false"} style={{ backgroundImage: ambient ? `url("${state.media!.artwork}")` : undefined }} onTransitionEnd={() => wakeGlass(200)} />
      </div>

      {/* Glass shape (liquidGL target): empty, mirrors the shell geometry. */}
      <motion.div className="notch-pill" {...shellAnim} aria-hidden />

      {/* Live UI above the glass. */}
      <motion.div
        ref={shellRef}
        className="notch-shell"
        data-liquid-ignore
        data-mode={mode}
        data-peek={peek && mode === "collapsed" ? "" : undefined}
        data-testid="notch"
        {...shellAnim}
        onAnimationStart={() => {
          releaseGlass.current?.();
          releaseGlass.current = holdGlass();
        }}
        onUpdate={(latest) => {
          reportBounds();
          applyClip(latest); // the visible desktop follows the island exactly, frame by frame
        }}
        onAnimationComplete={() => {
          releaseGlass.current?.();
          releaseGlass.current = null;
          reportBounds();
          applyClip(); // final footprint
        }}
        onPointerEnter={() => {
          pointerInside.current = true;
          if (mode === "collapsed") scheduleOpen();
          else clearTimeout(timers.current.leave);
        }}
        onPointerLeave={() => {
          pointerInside.current = false;
          if (mode === "expanded" && !dragActive) scheduleClose();
          else clearTimeout(timers.current.enter);
        }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {mode === "collapsed" && (
            <motion.button
              key="pill"
              className="flex size-full items-center border-0 bg-transparent p-0"
              onClick={() => open()}
              aria-label="Open PulseNotch"
              aria-expanded={false}
              data-testid="pill"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1, transition: mt.content }}
              exit={{ opacity: 0, scale: 0.92, transition: mt.contentExit }}
            >
              {showHud ? <HudIndicator hud={hud!} levels={state.levels} variant="pill" /> : <PillStatus state={state} />}
            </motion.button>
          )}

          {mode === "alert" && !ringing && liveAlert && (
            <motion.div
              key={`a-${liveAlert.id}`}
              className="size-full"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: mt.content }}
              exit={{ opacity: 0, transition: mt.contentExit }}
            >
              <AlertStrip alert={liveAlert} native={bridge.native} onDone={() => clearLiveAlert(liveAlert.id)} />
            </motion.div>
          )}

          {mode === "alert" && ringing && (
            <motion.div
              key="alert"
              role="alert"
              className="flex size-full items-center gap-3 pl-4 pr-2"
              data-testid="reminder-alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: mt.content }}
              exit={{ opacity: 0, transition: mt.contentExit }}
            >
              <BellRing size={16} className="shrink-0 text-warn" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm text-ink-0">{ringing.text}</span>
              <button className="pressable h-8 shrink-0 rounded-control border-0 bg-raised px-3 text-xs text-ink-0 hover:bg-hover" onClick={() => void bridge?.native.SnoozeReminder(ringing.id, 10)} data-testid="reminder-snooze">
                Snooze 10 min
              </button>
              <button className="pressable h-8 shrink-0 rounded-control border-0 bg-accent px-3 text-xs text-accent-ink" onClick={() => void bridge?.native.DoneReminder(ringing.id)} data-testid="reminder-done">
                Done
              </button>
            </motion.div>
          )}

          {mode === "game" && game && (
            <motion.div key="game" className="flex size-full items-center" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: mt.content }} exit={{ opacity: 0, transition: mt.contentExit }}>
              <GameStrip game={game} />
            </motion.div>
          )}

          {mode === "expanded" && (
            <motion.div
              key="card"
              className="group/card absolute left-1/2 top-0 flex flex-col p-4"
              role="dialog"
              aria-label="PulseNotch"
              data-testid="card"
              // Laid out once at its final size and revealed by the morphing shell: nothing reflows mid-animation.
              initial={{ opacity: 0, y: -6, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%", transition: { ...mt.content, delay: 0.08 } }}
              exit={{ opacity: 0, y: -4, x: "-50%", transition: mt.contentExit }}
              style={{ width: "var(--notch-w-expanded)", height: "var(--notch-h-expanded)", top: "var(--notch-lift)" }}
            >
              {state.config.notch.rain && material === "glass" && (
                <RainRipples amount={state.config.notch.rainAmount} intensity={state.config.notch.rainStrength / 50} />
              )}
              <header className="flex items-center justify-between gap-3">
                <nav className="flex gap-0.5" role="tablist" aria-label="Sections">
                  {tabs.map(({ id, label, Icon }) => {
                    const count = id === "shelf" ? state.shelf.length : id === "alerts" && state.notifications.access === "ok" ? state.notifications.items.length : 0;
                    return (
                      <button
                        key={id}
                        role="tab"
                        aria-selected={tab === id}
                        aria-controls={`panel-${id}`}
                        aria-label={tab === id ? undefined : label}
                        title={tab === id ? undefined : label}
                        className={`pressable relative flex h-7 items-center gap-1.5 rounded-control border-0 text-xs ${tab === id ? "px-3 text-ink-0" : "px-2 bg-transparent text-ink-2 hover:text-ink-0"}`}
                        onClick={() => setTab(id)}
                        data-testid={`tab-${id}`}
                      >
                        {tab === id && <motion.span layoutId="tab-bg" className="absolute inset-0 rounded-control bg-hover" transition={mt.status} />}
                        <Icon size={13} className="relative" aria-hidden />
                        {tab === id && <span className="relative">{label}</span>}
                        {count > 0 && <span className="num relative text-2xs text-accent">{count}</span>}
                      </button>
                    );
                  })}
                </nav>
                <div className="flex items-center gap-1">
                  {showHud && <HudIndicator hud={hud!} levels={state.levels} variant="chip" />}
                  {!detached.has("mic") && (
                    <>
                      <span className="opacity-0 transition-opacity duration-[var(--dur-hover)] group-hover/card:opacity-100 focus-within:opacity-100">
                        <DetachHandle label="Pop out mic" props={handleProps("mic")} />
                      </span>
                      <MicControl state={state} bridge={bridge} />
                    </>
                  )}
                  {material === "glass" && (
                    <button
                      className="icon-btn pressable"
                      aria-label={state.config.notch.rain ? "Stop the raindrops" : "Start the raindrops"}
                      title={state.config.notch.rain ? "Stop the raindrops" : "Start the raindrops"}
                      aria-pressed={state.config.notch.rain}
                      onClick={() => void bridge.native.SetConfig(JSON.stringify({ ...state.config, notch: { ...state.config.notch, rain: !state.config.notch.rain } }))}
                      data-testid="rain-toggle"
                    >
                      {state.config.notch.rain ? <CloudRain size={16} aria-hidden /> : <CloudOff size={16} aria-hidden />}
                    </button>
                  )}
                  <button className="icon-btn pressable" aria-label="Open settings" title="Settings" onClick={() => bridge.native.OpenSettings()} data-testid="open-settings">
                    <Settings2 size={16} aria-hidden />
                  </button>
                </div>
              </header>

              <section className="relative mt-4 min-h-0 flex-1" id={`panel-${tab}`} role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
                {DETACHABLE[tab] && (
                  <div className="absolute -right-2 -top-3 z-10 opacity-0 transition-opacity duration-[var(--dur-hover)] group-hover/card:opacity-100 focus-within:opacity-100">
                    <DetachHandle label={`Pop out ${TABS.find((t) => t.id === tab)!.label}`} props={handleProps(DETACHABLE[tab]!)} />
                  </div>
                )}
                {detachDrag && (
                  <div
                    className={`pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-panel border border-dashed text-xs transition-colors duration-[var(--dur-hover)] ${detachDrag.outside ? "border-accent bg-accent-soft text-ink-0" : "border-hairline-strong bg-glass-solid/60 text-ink-1"}`}
                    data-testid="detach-hint"
                    data-outside={detachDrag.outside}
                  >
                    {detachDrag.outside ? "Release to pop it out" : "Drag past the edge to pop it out"}
                  </div>
                )}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={tab}
                    className="h-full"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0, transition: mt.content }}
                    exit={{ opacity: 0, transition: mt.contentExit }}
                  >
                    {tab === "media" && <MediaPanel media={state.media} native={bridge.native} config={state.config.media} />}
                    {tab === "widgets" && <WidgetsPanel state={state} bridge={bridge} exclude={detached as Set<string>} />}
                    {tab === "clipboard" && <ClipboardPanel items={state.clipboard} native={bridge.native} max={state.config.clipboard.maxItems} />}
                    {tab === "shelf" && <ShelfPanel items={state.shelf} phone={state.phone} native={bridge.native} dragActive={dragActive} />}
                    {tab === "alerts" && (state.alerts.length > 0 ? <ActivityList alerts={state.alerts} native={bridge.native} /> : <AlertsPanel state={state.notifications} native={bridge.native} />)}
                    {tab === "levels" && <LevelsPanel levels={state.levels} native={bridge.native} />}
                  </motion.div>
                </AnimatePresence>
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </>
  );
}
