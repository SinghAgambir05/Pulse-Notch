// Shared contract between the C# host (PulseNotch.Host/Bridge) and the web layer.
// Keep in sync with src/PulseNotch.Host/Bridge/Models.cs.

export type OpenTrigger = "smart" | "hover" | "edge" | "click";
export type Theme = "glass" | "candy" | "acrylic" | "black" | "graphite" | "white" | "rose" | "lavender" | "peach" | "sakura";
export type RestingFace = "auto" | "time" | "date" | "battery" | "cpu" | "temperature" | "none";
export type TabId = "media" | "widgets" | "clipboard" | "shelf" | "alerts" | "levels";
export type WidgetKind =
  | "clock" | "worldclock" | "weather" | "air" | "sun" | "todo" | "note" | "countdown" | "focus"
  | "calculator" | "progress" | "pcstats" | "battery" | "ping" | "website" | "currency" | "uptime" | "reminders";
export interface WidgetInstance { id: string; kind: WidgetKind; options: Record<string, string> }
export interface Reminder { id: string; text: string; due: number; repeat: "none" | "daily" | "weekdays" | "weekly"; ringing: boolean }
export interface LyricLine { t: number; text: string }
export interface Lyrics { key: string; synced: LyricLine[] | null; plain: string | null; instrumental: boolean; notFound: boolean }
export interface ProbeResult { id: string; ok: boolean; ms: number | null; status: number | null }
export interface TabEntry { id: TabId; visible: boolean }
export interface SystemStats { cpu: number | null; battery: number | null; charging: boolean; tempC: number | null; ram?: number | null; uptimeMinutes?: number }
export interface ScreenInfo { id: string; label: string; primary: boolean }
export interface NowPlaying {
  title: string;
  artist: string;
  album: string;
  app: string;
  artwork: string | null; // data: URL
  isPlaying: boolean;
  position: number; // seconds at `updatedAt`
  duration: number; // seconds, 0 = unknown
  updatedAt: number; // epoch ms
  canSeek: boolean;
  canNext: boolean;
  canPrev: boolean;
  accent?: string | null; // most vivid artwork colour, "#rrggbb"
  sessionId?: string;
}
export interface MediaSessionInfo { id: string; app: string; title: string; playing: boolean }
export type AlertKind = "done" | "needs-input" | "progress" | "info";
export interface Alert {
  id: string;
  source: string;
  title: string;
  body: string;
  kind: AlertKind;
  icon: string;
  at: number;
  progress: number | null;
  action: string;
}
export interface ConnectionStatus { tool: "claude" | "codex"; installed: boolean; connected: boolean; file: string; note: string }

export interface MicState {
  available: boolean;
  muted: boolean;
  inUse: boolean;
  inUseSince: number | null; // epoch ms
  deviceName: string;
  hotkey: string;
}

export type ClipKind = "text" | "image" | "files";
export interface ClipItem {
  id: string;
  kind: ClipKind;
  preview: string; // text excerpt, file names, or data: URL thumbnail
  sourceProcess: string;
  pinned: boolean;
  copiedAt: number;
}

export interface ShelfItem {
  id: string;
  name: string;
  path: string;
  size: number;
  ext: string;
}

export type PhoneShareStatus = "idle" | "waiting" | "downloading" | "connected" | "done" | "expired" | "error";
export interface PhoneShare {
  kind: "file" | "trackpad";
  status: PhoneShareStatus;
  url: string | null;
  fileName: string | null;
  expiresAt: number | null;
  progress: number; // 0..1
  error: string | null;
}

export type NotificationAccess = "ok" | "needs-packaging" | "denied" | "unsupported";
export interface MirroredNotification {
  id: string;
  app: string;
  title: string;
  body: string;
  time: number;
}
export interface NotificationsState {
  access: NotificationAccess;
  items: MirroredNotification[];
}

export type GameMode = "full" | "slim" | "hidden" | "none";
export interface GameState {
  active: boolean;
  app: string;
  mode: GameMode;
  fps: number | null;
  fpsUnavailableReason: "needs-admin" | "no-present" | null;
  cpu: number | null; // %
  gpu: number | null; // %
  ramUsedGb: number | null;
  ramTotalGb: number | null;
  cpuTempC?: number | null; // °C; null when the sensor isn't readable (CPU needs the PawnIO driver)
  gpuTempC?: number | null;
  cpuTempSource?: "sensor" | "HWiNFO" | "ACPI" | null;
}

export interface TaskbarApp {
  id: string; // pinned: shortcut path; open: hwnd as string
  name: string;
  icon: string | null; // data: URL
  open: boolean;
  active: boolean;
  pinned: boolean;
}

export interface LevelsState {
  volume: number; // 0..1, default playback device
  muted: boolean;
  brightness: number | null; // 0..100; null when the display can't be set
  brightnessSupported: boolean;
}

export type TileModule = "media" | "mic" | "clipboard" | "levels" | `widget:${string}`;
export interface DetachedTile {
  module: TileModule;
  x: number; // physical screen px
  y: number;
}
export type Material = "glass" | "acrylic" | "solid";

export interface GameRule {
  process: string;
  mode: GameMode;
}

export interface Config {
  version: number;
  notch: {
    enabled: boolean;
    expandOnHover: boolean;
    liveGlass: boolean;
    openTrigger: OpenTrigger;
    hoverDelayMs: number;
    shape: "island" | "notch";
    position: "center" | "left" | "right";
    monitor: string;
    topOffset: number;
    corners: "round" | "soft" | "square";
    size: "compact" | "regular" | "large";
    blur: "off" | "light" | "strong";
    glassEngine: "native" | "captured";
    theme: Theme;
    restingFace: RestingFace;
    musicOnPill: boolean;
    clockFormat: "system" | "12" | "24";
    rememberTab: boolean;
    lastTab: TabId;
    tabs: TabEntry[];
    hideFromCapture: boolean;
    glassTint: number;
    rain: boolean; // raindrop ripples behind the open card
    rainAmount: number; // 0–100, how often drops fall
    rainStrength: number; // 0–100, how bright the ripples are
    toggleHotkey: string;
    hideHotkey: string;
    playPauseHotkey: string;
  };
  media: { enabled: boolean; lyrics: boolean; hiddenApps: string[]; progressStyle: "line" | "bar" | "dots"; artGlow: boolean; pillTitle: boolean };
  alerts: { enabled: boolean; attention: boolean; downloads: boolean; watchFolders: string[]; seconds: number; apiPort: number };
  widgets: {
    items: WidgetInstance[];
    locationName: string;
    latitude: number;
    longitude: number;
    tempUnit: "c" | "f";
    focusMinutes: number;
    breakMinutes: number;
  };
  mic: { enabled: boolean; hotkey: string; showCallTimer: boolean };
  clipboard: { enabled: boolean; maxItems: number; excludedProcesses: string[] };
  shelf: { enabled: boolean; phoneShareMinutes: number };
  notifications: { enabled: boolean };
  game: { enabled: boolean; defaultMode: GameMode; rules: GameRule[] };
  taskbar: { enabled: boolean };
  startWithWindows: boolean;
  firstRunPromptShown: boolean;
  hud: { enabled: boolean; brightnessUpHotkey: string; brightnessDownHotkey: string };
  wallpaper: { enabled: boolean; path: string };
  deskClock: { enabled: boolean };
  detachedTiles: DetachedTile[];
  appearanceMaterial: Material;
}

export interface AppState {
  media: NowPlaying | null;
  mic: MicState;
  clipboard: ClipItem[];
  shelf: ShelfItem[];
  phone: PhoneShare;
  notifications: NotificationsState;
  game: GameState;
  taskbar: TaskbarApp[];
  config: Config;
  levels: LevelsState;
  isAdmin: boolean;
  startupRegistered: boolean;
  clock24: boolean;
  reminders: Reminder[];
  alerts: Alert[];
  alertApiPort: number;
  nativeGlass: boolean;
  mediaSessions: MediaSessionInfo[];
  mediaApps: string[];
  system: SystemStats;
}

// Events the host pushes with PostWebMessageAsJson: { type, payload }.
export type HostEvent =
  | { type: "state"; payload: AppState }
  | { type: "media"; payload: NowPlaying | null }
  | { type: "mic"; payload: MicState }
  | { type: "clipboard"; payload: ClipItem[] }
  | { type: "shelf"; payload: ShelfItem[] }
  | { type: "phone"; payload: PhoneShare }
  | { type: "notifications"; payload: NotificationsState }
  | { type: "game"; payload: GameState }
  | { type: "taskbar"; payload: TaskbarApp[] }
  | { type: "config"; payload: Config }
  | { type: "startup"; payload: { registered: boolean } }
  | { type: "hover"; payload: { inside: boolean } }
  | { type: "peek"; payload: { on: boolean } }
  | { type: "system"; payload: SystemStats }
  | { type: "reminders"; payload: Reminder[] }
  | { type: "alert"; payload: Alert }
  | { type: "alerts"; payload: Alert[] }
  | { type: "mediaSessions"; payload: MediaSessionInfo[] }
  | { type: "mediaApps"; payload: string[] }
  | { type: "lyrics"; payload: Lyrics }
  | { type: "probe"; payload: ProbeResult }
  | { type: "command"; payload: { cmd: "toggle" } }
  | { type: "drag"; payload: { state: "enter" | "leave" | "drop" } }
  | { type: "volume-changed"; payload: { level: number; muted: boolean } }
  | { type: "brightness-changed"; payload: { level: number | null; supported: boolean } }
  | { type: "wallpaper"; payload: { src: string | null; playing: boolean } }
  /** Desktop pixels behind the notch window (the window itself excluded), plus their brightness 0..1. */
  | { type: "backdrop"; payload: { src: string; lum: number } }
  | { type: "firstRun"; payload: Record<string, never> };

// Methods exposed via AddHostObjectToScript("pulse", ...). All return Promises in JS.
// Complex values cross as JSON strings to avoid COM marshalling surprises.
export interface NativeApi {
  GetState(): Promise<string>;
  GetNowPlaying(): Promise<string>;
  MediaPlayPause(): Promise<void>;
  MediaNext(): Promise<void>;
  MediaPrevious(): Promise<void>;
  MediaSeek(seconds: number): Promise<void>;
  ToggleMicMute(): Promise<boolean>;
  GetClipboardHistory(): Promise<string>;
  ClipboardRecopy(id: string): Promise<void>;
  ClipboardSetPinned(id: string, pinned: boolean): Promise<void>;
  ClipboardDelete(id: string): Promise<void>;
  ClipboardExcludeProcess(process: string): Promise<void>;
  ClipboardClear(): Promise<void>;
  ShelfRemove(id: string): Promise<void>;
  ShelfBeginDragOut(id: string): Promise<void>;
  SendFileToPhone(path: string): Promise<string>;
  StopPhoneShare(): Promise<void>;
  DismissNotification(id: string): Promise<void>;
  ClearNotifications(): Promise<void>;
  GetConfig(): Promise<string>;
  SetConfig(json: string): Promise<void>;
  SetStartWithWindows(enabled: boolean): Promise<boolean>;
  SetExpanded(expanded: boolean): Promise<void>;
  SetLastTab(id: string): Promise<void>;
  RequestLyrics(title: string, artist: string, album: string, duration: number): Promise<void>;
  AddReminder(text: string, dueMs: number, repeat: string): Promise<void>;
  SnoozeReminder(id: string, minutes: number): Promise<void>;
  DoneReminder(id: string): Promise<void>;
  DeleteReminder(id: string): Promise<void>;
  GetData(key: string): Promise<string>;
  SetData(key: string, json: string): Promise<void>;
  RunProbe(requestId: string, kind: string, target: string): Promise<void>;
  MediaSelectSession(id: string): Promise<void>;
  MediaFocusPlayer(): Promise<void>;
  MediaAppVolume(delta: number): Promise<number>;
  AlertRun(id: string): Promise<void>;
  AlertDismiss(id: string): Promise<void>;
  AlertClear(): Promise<void>;
  AlertTest(): Promise<void>;
  ConnectionStatus(): Promise<string>;
  ConnectionPreview(tool: string, connect: boolean): Promise<string>;
  ConnectionApply(tool: string, connect: boolean): Promise<string>;
  /** Opens the PawnIO driver install (winget). "started", or why it couldn't. */
  GameSetupCpuTemp(): Promise<string>;
  PickFolder(): Promise<string>;
  ListScreens(): Promise<string>;
  OpenSettings(): Promise<void>;
  Quit(): Promise<void>;
  TaskbarActivate(id: string): Promise<void>;
  TaskbarOpenStart(): Promise<void>;
  TaskbarOpenQuickSettings(): Promise<void>;
  TaskbarOpenTray(): Promise<void>;
  // v2
  GetVolume(): Promise<number>;
  SetVolume(level: number): Promise<void>;
  GetBrightness(): Promise<string>;
  SetBrightness(level: number): Promise<void>;
  StartTrackpad(): Promise<string>;
  InjectPointerMove(dx: number, dy: number): Promise<void>;
  InjectClick(): Promise<void>;
  PickWallpaperFile(): Promise<string>;
  DetachTile(module: TileModule): Promise<void>;
  AttachTile(module: TileModule): Promise<void>;
  BeginTileMove(module: TileModule): Promise<void>;
}

// Messages the web layer posts with chrome.webview.postMessage.
export type WebMessage =
  | { type: "bounds"; x: number; y: number; w: number; h: number; r?: number; o?: number; dpr: number }
  | { type: "shelfAdd" } // carries File objects via postMessageWithAdditionalObjects
  | { type: "ready"; view: View };

export type View = "notch" | "settings" | "taskbar" | "wallpaper" | "clock" | "tile";
