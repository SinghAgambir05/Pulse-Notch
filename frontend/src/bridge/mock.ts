// In-browser stand-in for the C# host. Used by `npm run dev` and the Playwright suite.
// It mimics the host's behaviour (events, state transitions) so UI flows can be verified
// without Windows. Never shipped as the source of truth: the host's Bridge is.
import type { Bridge } from "./bridge";
import type { AppState, Config, HostEvent, NativeApi, NowPlaying } from "./types";
import { PREVIEW_DESKTOP } from "./previewDesktop";

const artwork = (a: string, b: string, c: string) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="84" cy="38" r="22" fill="${c}" opacity=".85"/><path d="M0 92 C30 70 60 112 120 80 V120 H0Z" fill="#0b0d14" opacity=".55"/></svg>`,
  );

const tracks: Omit<NowPlaying, "updatedAt" | "position" | "isPlaying">[] = [
  {
    title: "Night Ferry",
    artist: "Low Orbit Choir",
    album: "Harbour Lights",
    app: "Spotify",
    artwork: artwork("#1d6f7a", "#0d1b2e", "#f2b46b"),
    accent: "#f2b46b",
    duration: 214,
    canSeek: true,
    canNext: true,
    canPrev: true,
  },
  {
    title: "Copper Wire",
    artist: "Mira Sol",
    album: "Static Season",
    app: "Microsoft Edge",
    artwork: artwork("#7a3b1d", "#1a0f18", "#9ee0d6"),
    accent: "#9ee0d6",
    duration: 187,
    canSeek: true,
    canNext: true,
    canPrev: true,
  },
];

const defaultConfig = (): Config => ({
  version: 1,
  notch: {
    enabled: true, expandOnHover: true, liveGlass: true, openTrigger: "smart", hoverDelayMs: 300,
    shape: "island", position: "center", monitor: "", topOffset: 6, corners: "round", size: "regular", blur: "light", glassEngine: "native", theme: "glass",
    restingFace: "auto", musicOnPill: true, clockFormat: "system", rememberTab: true, lastTab: "media",
    tabs: [
      { id: "media", visible: true }, { id: "widgets", visible: true }, { id: "clipboard", visible: true }, { id: "shelf", visible: true },
      { id: "alerts", visible: true }, { id: "levels", visible: true },
    ],
    hideFromCapture: false, glassTint: 100, rain: true, rainAmount: 40, rainStrength: 50, toggleHotkey: "Ctrl+Alt+N", hideHotkey: "Ctrl+Alt+H", playPauseHotkey: "Ctrl+Alt+P",
  },
  media: { enabled: true, lyrics: false, hiddenApps: [], progressStyle: "line", artGlow: true, pillTitle: false },
  alerts: { enabled: true, attention: true, downloads: true, watchFolders: [], seconds: 6, apiPort: 47615 },
  widgets: {
    items: [
      { id: "w-clock", kind: "clock", options: {} },
      { id: "w-weather", kind: "weather", options: {} },
      { id: "w-focus", kind: "focus", options: {} },
      { id: "w-todo", kind: "todo", options: {} },
    ],
    locationName: "",
    latitude: 0,
    longitude: 0,
    tempUnit: "c",
    focusMinutes: 25,
    breakMinutes: 5,
  },
  mic: { enabled: true, hotkey: "Ctrl+Alt+M", showCallTimer: true },
  clipboard: { enabled: true, maxItems: 50, excludedProcesses: ["KeePassXC.exe"] },
  shelf: { enabled: true, phoneShareMinutes: 10 },
  notifications: { enabled: true },
  game: {
    enabled: true,
    defaultMode: "full",
    rules: [
      { process: "cs2.exe", mode: "slim" },
      { process: "valorant.exe", mode: "hidden" },
    ],
  },
  taskbar: { enabled: false },
  startWithWindows: false,
  firstRunPromptShown: true,
  hud: { enabled: true, brightnessUpHotkey: "Ctrl+Alt+PageUp", brightnessDownHotkey: "Ctrl+Alt+PageDown" },
  wallpaper: { enabled: false, path: "" },
  deskClock: { enabled: false },
  detachedTiles: [],
  appearanceMaterial: "glass",
});

export function createMockBridge(): Bridge {
  const now = () => Date.now();
  let trackIdx = 0;
  const params = new URLSearchParams(location.search);
  const posts: unknown[] = []; // messages the page sent to the host (tests read them)

  const state: AppState = {
    media: { ...tracks[0], isPlaying: true, position: 61, updatedAt: now() },
    mic: { available: true, muted: false, inUse: false, inUseSince: null, deviceName: "Microphone (USB Audio)", hotkey: "Ctrl+Alt+M" },
    clipboard: [
      { id: "c1", kind: "text", preview: "git rebase -i HEAD~3", sourceProcess: "WindowsTerminal.exe", pinned: true, copiedAt: now() - 3600_000 },
      { id: "c2", kind: "text", preview: "https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-addclipboardformatlistener", sourceProcess: "msedge.exe", pinned: false, copiedAt: now() - 120_000 },
      { id: "c3", kind: "files", preview: "lab-report-final.pdf", sourceProcess: "explorer.exe", pinned: false, copiedAt: now() - 900_000 },
      { id: "c4", kind: "text", preview: "SELECT name, dept FROM employees WHERE salary > 50000;", sourceProcess: "Code.exe", pinned: false, copiedAt: now() - 2400_000 },
    ],
    shelf: [],
    phone: { kind: "file", status: "idle", url: null, fileName: null, expiresAt: null, progress: 0, error: null },
    notifications: { access: (params.get("notif") as "ok") ?? "needs-packaging", items: [] },
    game: { active: false, app: "", mode: "full", fps: null, fpsUnavailableReason: "needs-admin", cpu: null, gpu: null, ramUsedGb: null, ramTotalGb: null },
    taskbar: [
      { id: "p1", name: "File Explorer", icon: null, open: true, active: false, pinned: true },
      { id: "p2", name: "Microsoft Edge", icon: null, open: true, active: true, pinned: true },
      { id: "p3", name: "Visual Studio Code", icon: null, open: true, active: false, pinned: true },
      { id: "p4", name: "Spotify", icon: null, open: false, active: false, pinned: true },
      { id: "w5", name: "Windows Terminal", icon: null, open: true, active: false, pinned: false },
    ],
    config: defaultConfig(),
    levels: { volume: 0.5, muted: false, brightness: params.get("brightness") === "unsupported" ? null : 70, brightnessSupported: params.get("brightness") !== "unsupported" },
    isAdmin: false,
    startupRegistered: false,
    clock24: true,
    system: { cpu: 14, battery: 82, charging: false, tempC: 52, ram: 61, uptimeMinutes: 312 },
    reminders: [],
    alerts: [],
    alertApiPort: 47615,
    nativeGlass: params.get("nativeGlass") === "1",
    mediaSessions: [
      { id: "Spotify.exe", app: "Spotify", title: "Night Ferry", playing: true },
      { id: "Chrome", app: "Google Chrome", title: "Lo-fi beats to study to", playing: false },
    ],
    mediaApps: ["Spotify", "Google Chrome"],
  };
  const material = params.get("material");
  if (material === "acrylic" || material === "solid" || material === "glass") state.config.appearanceMaterial = material;
  // ?notch.theme=white&notch.shape=notch … : preview any island setting (dev and tests).
  for (const [k, v] of params) {
    if (!k.startsWith("notch.")) continue;
    const key = k.slice(6) as keyof Config["notch"];
    const cur = state.config.notch[key];
    (state.config.notch as Record<string, unknown>)[key] = typeof cur === "number" ? Number(v) : typeof cur === "boolean" ? v === "true" : v;
  }
  if (params.get("notch.theme") && !material) {
    const t = params.get("notch.theme")!;
    state.config.appearanceMaterial = t === "glass" || t === "candy" ? "glass" : t === "acrylic" ? "acrylic" : "solid";
  }
  // ?widgets=clock,weather,… and ?place=Chennai: preview the Widgets tab.
  const w = params.get("widgets");
  if (w) state.config.widgets.items = w.split(",").map((kind, i) => ({ id: `w${i}`, kind: kind as "clock", options: {} }));
  if (params.get("place")) Object.assign(state.config.widgets, { locationName: params.get("place"), latitude: 13.08, longitude: 80.27 });
  if (params.get("lyrics") === "on") state.config.media.lyrics = true;
  if (params.get("progress")) state.config.media.progressStyle = params.get("progress") as "dots";
  const tiles = params.get("tiles");
  if (tiles) state.config.detachedTiles = tiles.split(",").map((m) => ({ module: m as "media", x: 100, y: 100 }));
  if (state.notifications.access === "ok") {
    state.notifications.items = [
      { id: "n1", app: "Discord", title: "#build-log", body: "Release candidate is up, can you test the installer?", time: now() - 60_000 },
      { id: "n2", app: "Outlook", title: "Lab slot moved", body: "Thursday's lab moves to 14:00 in room 402.", time: now() - 600_000 },
    ];
  }

  const listeners = new Set<(e: HostEvent) => void>();
  const emit = (e: HostEvent) => queueMicrotask(() => listeners.forEach((l) => l(e)));
  const clone = <T,>(v: T): T => structuredClone(v);
  const sync = () => {
    if (state.media && state.media.isPlaying) {
      state.media.position = Math.min(state.media.duration, state.media.position + (now() - state.media.updatedAt) / 1000);
    }
    if (state.media) state.media.updatedAt = now();
  };

  let phoneTimer: ReturnType<typeof setTimeout> | undefined;
  const data = new Map<string, string>();
  const mockLog: string[] = [];
  let appVolume = 0.6;
  const connections = [
    { tool: "claude", installed: true, connected: false, file: "C:\\Users\\you\\.claude\\settings.json", note: "" },
    { tool: "codex", installed: true, connected: false, file: "C:\\Users\\you\\.codex\\config.toml", note: "" },
  ];
  const pushAlert = (a: { source: string; title: string; body: string; kind: string; icon: string; id?: string; progress?: number; action?: string }) => {
    const alert = { id: a.id ?? `a${Math.random().toString(36).slice(2, 8)}`, source: a.source, title: a.title, body: a.body, kind: a.kind as "done", icon: a.icon, at: now(), progress: a.progress ?? null, action: a.action ?? "" };
    state.alerts = [alert, ...state.alerts.filter((x) => x.id !== alert.id)];
    emit({ type: "alert", payload: alert });
    emit({ type: "alerts", payload: clone(state.alerts) });
  };
  const reminderEmit = () => {
    state.reminders.sort((a, b) => a.due - b.due);
    emit({ type: "reminders", payload: clone(state.reminders) });
  };
  const ringDue = () => {
    let rang = false;
    for (const r of state.reminders) if (!r.ringing && r.due <= now()) { r.ringing = true; rang = true; }
    if (rang) reminderEmit();
  };
  setInterval(ringDue, 500);

  const native: NativeApi = {
    async GetState() { sync(); return JSON.stringify(state); },
    async RequestLyrics(title: string, artist: string) {
      if (!state.config.media.lyrics) return;
      const key = `${artist}\u0001${title}`.toLowerCase();
      // Preview: a short synced sample so the panel can be seen and tested without the network.
      const synced = [0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90].map((t, i) => ({ t, text: i % 4 === 3 ? "" : `Line ${i + 1} of ${title}` }));
      setTimeout(() => emit({ type: "lyrics", payload: { key, synced, plain: null, instrumental: false, notFound: false } }), 60);
    },
    async AddReminder(text: string, dueMs: number, repeat: string) {
      state.reminders.push({ id: `r${Math.random().toString(36).slice(2, 8)}`, text, due: dueMs, repeat: repeat as "none", ringing: false });
      reminderEmit();
      ringDue();
    },
    async SnoozeReminder(id: string, minutes: number) {
      const r = state.reminders.find((x) => x.id === id);
      if (r) Object.assign(r, { due: now() + minutes * 60_000, ringing: false });
      reminderEmit();
    },
    async DoneReminder(id: string) {
      state.reminders = state.reminders.filter((x) => x.id !== id);
      reminderEmit();
    },
    async DeleteReminder(id: string) {
      state.reminders = state.reminders.filter((x) => x.id !== id);
      reminderEmit();
    },
    async MediaSelectSession(id: string) {
      const s = state.mediaSessions.find((x) => x.id === id);
      if (s && state.media) {
        state.media = { ...state.media, title: s.title, app: s.app, sessionId: s.id, isPlaying: s.playing };
        emit({ type: "media", payload: clone(state.media) });
      }
    },
    async MediaFocusPlayer() { mockLog.push("focus-player"); },
    async MediaAppVolume(delta: number) {
      appVolume = Math.min(1, Math.max(0, appVolume + delta));
      return appVolume;
    },
    async AlertRun(id: string) { mockLog.push(`alert-run:${id}`); },
    async AlertDismiss(id: string) {
      state.alerts = state.alerts.filter((a) => a.id !== id);
      emit({ type: "alerts", payload: clone(state.alerts) });
    },
    async AlertClear() {
      state.alerts = [];
      emit({ type: "alerts", payload: [] });
    },
    async AlertTest() { pushAlert({ source: "PulseNotch", title: "This is a test alert", body: "Agents, scripts and apps will show up like this.", kind: "done", icon: "app" }); },
    async ConnectionStatus() { return JSON.stringify(connections); },
    async ConnectionPreview(tool: string, connect: boolean) {
      return connect ? `In C:\\Users\\you\\.${tool}\\settings, add the PulseNotch hooks.` : `Remove the PulseNotch hooks from ${tool}.`;
    },
    async GameSetupCpuTemp() {
      mockLog.push("GameSetupCpuTemp");
      return "started";
    },
    async ConnectionApply(tool: string, connect: boolean) {
      const c = connections.find((x) => x.tool === tool);
      if (c) c.connected = connect;
      return connect ? "Connected." : "Disconnected.";
    },
    async PickFolder() { return "D:\\Exports"; },
    async GetData(key: string) { return data.get(key) ?? "null"; },
    async SetData(key: string, json: string) { data.set(key, json); },
    async RunProbe(id: string, kind: string, target: string) {
      const ok = !target.includes("down");
      setTimeout(() => emit({ type: "probe", payload: { id, ok, ms: ok ? (kind === "ping" ? 18 : 142) : null, status: kind === "website" ? (ok ? 200 : 503) : null } }), 80);
    },
    async GetNowPlaying() { sync(); return JSON.stringify(state.media); },
    async MediaPlayPause() {
      if (!state.media) return;
      sync();
      state.media.isPlaying = !state.media.isPlaying;
      emit({ type: "media", payload: clone(state.media) });
    },
    async MediaNext() {
      trackIdx = (trackIdx + 1) % tracks.length;
      state.media = { ...tracks[trackIdx], isPlaying: true, position: 0, updatedAt: now() };
      emit({ type: "media", payload: clone(state.media) });
    },
    async MediaPrevious() {
      if (!state.media) return;
      sync();
      if (state.media.position > 3) state.media.position = 0;
      else {
        trackIdx = (trackIdx + tracks.length - 1) % tracks.length;
        state.media = { ...tracks[trackIdx], isPlaying: true, position: 0, updatedAt: now() };
      }
      state.media.updatedAt = now();
      emit({ type: "media", payload: clone(state.media) });
    },
    async MediaSeek(seconds) {
      if (!state.media) return;
      state.media.position = Math.max(0, Math.min(state.media.duration, seconds));
      state.media.updatedAt = now();
      emit({ type: "media", payload: clone(state.media) });
    },
    async ToggleMicMute() {
      state.mic.muted = !state.mic.muted;
      emit({ type: "mic", payload: clone(state.mic) });
      return state.mic.muted;
    },
    async GetClipboardHistory() { return JSON.stringify(state.clipboard); },
    async ClipboardRecopy(id) {
      const i = state.clipboard.findIndex((c) => c.id === id);
      if (i < 0) return;
      const [item] = state.clipboard.splice(i, 1);
      item.copiedAt = now();
      state.clipboard.unshift(item);
      emit({ type: "clipboard", payload: clone(state.clipboard) });
    },
    async ClipboardSetPinned(id, pinned) {
      const item = state.clipboard.find((c) => c.id === id);
      if (item) item.pinned = pinned;
      emit({ type: "clipboard", payload: clone(state.clipboard) });
    },
    async ClipboardDelete(id) {
      state.clipboard = state.clipboard.filter((c) => c.id !== id);
      emit({ type: "clipboard", payload: clone(state.clipboard) });
    },
    async ClipboardExcludeProcess(proc) {
      if (!state.config.clipboard.excludedProcesses.includes(proc)) state.config.clipboard.excludedProcesses.push(proc);
      state.clipboard = state.clipboard.filter((c) => c.sourceProcess !== proc || c.pinned);
      emit({ type: "clipboard", payload: clone(state.clipboard) });
      emit({ type: "config", payload: clone(state.config) });
    },
    async ClipboardClear() {
      state.clipboard = state.clipboard.filter((c) => c.pinned);
      emit({ type: "clipboard", payload: clone(state.clipboard) });
    },
    async ShelfRemove(id) {
      state.shelf = state.shelf.filter((s) => s.id !== id);
      emit({ type: "shelf", payload: clone(state.shelf) });
    },
    async ShelfBeginDragOut(id) {
      // Host runs DoDragDrop; a completed move removes the item.
      state.shelf = state.shelf.filter((s) => s.id !== id);
      emit({ type: "shelf", payload: clone(state.shelf) });
    },
    async SendFileToPhone(path) {
      const item = state.shelf.find((s) => s.path === path);
      clearTimeout(phoneTimer);
      state.phone = {
        kind: "file",
        status: "waiting",
        url: `http://192.168.1.24:51844/d/${Math.random().toString(36).slice(2, 10)}/${encodeURIComponent(item?.name ?? "file")}`,
        fileName: item?.name ?? path,
        expiresAt: now() + state.config.shelf.phoneShareMinutes * 60_000,
        progress: 0,
        error: null,
      };
      emit({ type: "phone", payload: clone(state.phone) });
      return JSON.stringify(state.phone);
    },
    async StopPhoneShare() {
      clearTimeout(phoneTimer);
      state.phone = { kind: "file", status: "idle", url: null, fileName: null, expiresAt: null, progress: 0, error: null };
      emit({ type: "phone", payload: clone(state.phone) });
    },
    async DismissNotification(id) {
      state.notifications.items = state.notifications.items.filter((n) => n.id !== id);
      emit({ type: "notifications", payload: clone(state.notifications) });
    },
    async ClearNotifications() {
      state.notifications.items = [];
      emit({ type: "notifications", payload: clone(state.notifications) });
    },
    async GetConfig() { return JSON.stringify(state.config); },
    async SetConfig(json) {
      state.config = JSON.parse(json) as Config;
      state.mic.hotkey = state.config.mic.hotkey;
      emit({ type: "config", payload: clone(state.config) });
      emit({ type: "mic", payload: clone(state.mic) });
    },
    async SetStartWithWindows(enabled) {
      state.startupRegistered = enabled;
      state.config.startWithWindows = enabled;
      emit({ type: "startup", payload: { registered: enabled } });
      emit({ type: "config", payload: clone(state.config) });
      return enabled;
    },
    async SetExpanded() {},
    async SetLastTab(id: string) { state.config.notch.lastTab = id as typeof state.config.notch.lastTab; },
    async ListScreens() {
      return JSON.stringify([
        { id: "\\\\.\\DISPLAY1", label: "Screen 1 (main) · 2560×1440", primary: true },
        { id: "\\\\.\\DISPLAY2", label: "Screen 2 · 1920×1080", primary: false },
      ]);
    },
    async OpenSettings() { window.open("?view=settings", "_blank"); },
    async Quit() {},
    async TaskbarActivate(id) {
      state.taskbar = state.taskbar.map((a) => ({ ...a, active: a.id === id, open: a.open || a.id === id }));
      emit({ type: "taskbar", payload: clone(state.taskbar) });
    },
    async TaskbarOpenStart() {},
    async TaskbarOpenQuickSettings() {},
    async TaskbarOpenTray() {},
    // v2
    async GetVolume() { return state.levels.volume; },
    async SetVolume(level) {
      state.levels = { ...state.levels, volume: Math.max(0, Math.min(1, level)), muted: false };
      emit({ type: "volume-changed", payload: { level: state.levels.volume, muted: false } });
    },
    async GetBrightness() { return JSON.stringify({ level: state.levels.brightness, supported: state.levels.brightnessSupported }); },
    async SetBrightness(level) {
      if (!state.levels.brightnessSupported) return;
      state.levels = { ...state.levels, brightness: Math.max(0, Math.min(100, Math.round(level))) };
      emit({ type: "brightness-changed", payload: { level: state.levels.brightness, supported: true } });
    },
    async StartTrackpad() {
      clearTimeout(phoneTimer);
      state.phone = {
        kind: "trackpad",
        status: "waiting",
        url: `http://192.168.1.24:51844/t/${Math.random().toString(36).slice(2, 10)}/`,
        fileName: null,
        expiresAt: now() + state.config.shelf.phoneShareMinutes * 60_000,
        progress: 0,
        error: null,
      };
      emit({ type: "phone", payload: clone(state.phone) });
      return JSON.stringify(state.phone);
    },
    async InjectPointerMove() {},
    async InjectClick() {},
    async PickWallpaperFile() { return "C:\\Users\\me\\Videos\\aurora-loop.mp4"; },
    async DetachTile(module) {
      if (state.config.detachedTiles.some((t) => t.module === module)) return;
      state.config.detachedTiles = [...state.config.detachedTiles, { module, x: 400, y: 300 }];
      emit({ type: "config", payload: clone(state.config) });
      (window as unknown as { __detached?: string[] }).__detached = state.config.detachedTiles.map((t) => t.module);
    },
    async AttachTile(module) {
      state.config.detachedTiles = state.config.detachedTiles.filter((t) => t.module !== module);
      emit({ type: "config", payload: clone(state.config) });
      (window as unknown as { __detached?: string[] }).__detached = state.config.detachedTiles.map((t) => t.module);
    },
    async BeginTileMove() {},
  };

  // Test/dev controls: window.__pulseMock.*
  const controls = {
    setMicInUse(inUse: boolean) {
      state.mic.inUse = inUse;
      state.mic.inUseSince = inUse ? now() - 83_000 : null;
      emit({ type: "mic", payload: clone(state.mic) });
    },
    setGame(active: boolean, mode: "full" | "slim" | "hidden" = "full", admin = false) {
      state.game = active
        ? { active, app: "cs2.exe", mode, fps: admin ? 237 : null, fpsUnavailableReason: admin ? null : "needs-admin", cpu: 41, gpu: 88, ramUsedGb: 11.4, ramTotalGb: 32, cpuTempC: 67, gpuTempC: admin ? 71 : null, cpuTempSource: "sensor" }
        : { ...state.game, active: false };
      emit({ type: "game", payload: clone(state.game) });
    },
    addShelfFile(name: string, size = 2_400_000) {
      const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
      state.shelf.push({ id: `s${state.shelf.length + 1}-${now()}`, name, path: `C:\\Users\\me\\Downloads\\${name}`, size, ext });
      emit({ type: "shelf", payload: clone(state.shelf) });
    },
    phoneProgress(p: number) {
      state.phone = { ...state.phone, status: p >= 1 ? "done" : "downloading", progress: p };
      emit({ type: "phone", payload: clone(state.phone) });
    },
    clearMedia() {
      state.media = null;
      emit({ type: "media", payload: null });
    },
    command() {
      emit({ type: "command", payload: { cmd: "toggle" } });
    },
    system(stats: Partial<AppState["system"]>) {
      state.system = { ...state.system, ...stats };
      emit({ type: "system", payload: state.system });
    },
    alert(a: { source: string; title: string; body: string; kind: string; icon: string; id?: string; progress?: number; action?: string }) {
      pushAlert(a);
    },
    log() {
      return [...mockLog];
    },
    remind(text: string, inMs = 0) {
      void native.AddReminder(text, Date.now() + inMs, "none");
    },
    config() {
      return JSON.parse(JSON.stringify(state.config));
    },
    posts() {
      return JSON.parse(JSON.stringify(posts));
    },
    peek(on: boolean) {
      emit({ type: "peek", payload: { on } });
    },
    hover(inside: boolean) {
      emit({ type: "hover", payload: { inside } });
    },
    /** Simulates the keyboard's volume keys / brightness keys changing the level outside the app. */
    volumeKey(level: number, muted = false) {
      state.levels = { ...state.levels, volume: level, muted };
      emit({ type: "volume-changed", payload: { level, muted } });
    },
    brightnessKey(level: number) {
      state.levels = { ...state.levels, brightness: level };
      emit({ type: "brightness-changed", payload: { level, supported: state.levels.brightnessSupported } });
    },
    backdrop(lum = 0.55) {
      emit({ type: "backdrop", payload: { src: PREVIEW_DESKTOP, lum } });
    },
    attach(module: "media" | "mic" | "clipboard" | "levels") {
      void native.AttachTile(module);
    },
    setMaterial(m: "glass" | "acrylic" | "solid") {
      state.config.appearanceMaterial = m;
      emit({ type: "config", payload: clone(state.config) });
    },
    trackpadConnected() {
      state.phone = { ...state.phone, status: "connected" };
      emit({ type: "phone", payload: clone(state.phone) });
    },
    wallpaper(src: string | null, playing: boolean) {
      emit({ type: "wallpaper", payload: { src, playing } });
    },
    nativeDrag(state: "enter" | "leave" | "drop", files: string[] = []) {
      if (state === "drop") files.forEach((f) => controls.addShelfFile(f));
      emit({ type: "drag", payload: { state } });
    },
  };
  (window as unknown as { __pulseMock: typeof controls }).__pulseMock = controls;
  // Like the host's first capture, shortly after the page is up.
  setTimeout(() => controls.backdrop(), 50);

  return {
    native,
    mocked: true,
    post: (m: unknown) => {
      posts.push(m);
      if (posts.length > 200) posts.shift();
    },
    postFiles(files) {
      files.forEach((f) => controls.addShelfFile(f.name, f.size));
      return true;
    },
    onEvent(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    loadState: async () => clone((sync(), state)),
  };
}
