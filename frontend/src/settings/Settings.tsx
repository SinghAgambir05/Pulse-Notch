import { motion } from "framer-motion";
import { ChevronDown, ChevronUp, CornerUpLeft, Film, Plus, ShieldCheck, ShieldAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Config, GameMode, Material, RestingFace, ScreenInfo, TabId, TileModule } from "../bridge/types";
import { THEMES, themeInfo } from "../lib/island";
import { WidgetSettings } from "./WidgetSettings";
import { Connections } from "./Connections";
import { motionTokens } from "../lib/motion";
import { useStore } from "../state/store";

/* ---------- primitives ---------- */
export function Switch({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={`pressable relative h-6 w-10 shrink-0 rounded-control border-0 p-0 transition-colors duration-[var(--dur-hover)] ${checked ? "bg-accent" : "bg-surface-2"}`}
    >
      <span
        className={`absolute left-0.5 top-0.5 size-5 rounded-control transition-transform duration-[var(--dur-content)] ease-[var(--ease-out)] ${checked ? "translate-x-4 bg-accent-ink" : "bg-ink-1"}`}
      />
    </button>
  );
}

export function Row({ title, hint, children, htmlFor }: { title: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm text-ink-0">{title}</label>
        {hint && <p className="mt-0.5 max-w-[60ch] text-xs text-ink-2">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6">
      <h2 id={`${id}-h`} className="mb-1 text-md font-[var(--weight-semibold)] tracking-[var(--tracking-tight)] text-ink-0">{title}</h2>
      <div className="divide-y divide-hairline rounded-panel bg-surface-1 px-4">{children}</div>
    </section>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-control bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`pressable h-7 rounded-control border-0 px-3 text-xs ${value === o.value ? "bg-hover text-ink-0" : "bg-transparent text-ink-2 hover:text-ink-0"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const MODIFIERS = ["Control", "Alt", "Shift", "Meta"];
function keyName(e: KeyboardEvent | React.KeyboardEvent) {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Win");
  if (MODIFIERS.includes(e.key)) return null;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key.startsWith("F") && /^F\d+$/.test(e.key) ? e.key : e.code.replace(/^Key|^Digit/, "");
  if (parts.length === 0) return null; // a global hotkey needs at least one modifier
  return [...parts, k].join("+");
}

function HotkeyInput({ value, onChange, id, testId = "hotkey-input" }: { value: string; onChange: (v: string) => void; id: string; testId?: string }) {
  const [recording, setRecording] = useState(false);
  return (
    <button
      id={id}
      data-testid={testId}
      className={`pressable num h-8 min-w-36 rounded-[var(--radius-row)] border px-3 text-xs ${recording ? "border-accent bg-accent-soft text-ink-0" : "border-hairline-strong bg-surface-2 text-ink-0 hover:bg-hover"}`}
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === "Escape") return setRecording(false);
        const combo = keyName(e);
        if (combo) {
          onChange(combo);
          setRecording(false);
        }
      }}
      aria-label={recording ? "Press the new shortcut" : `Shortcut ${value}. Activate to change`}
    >
      {recording ? "Press keys…" : value}
    </button>
  );
}

/* ---------- page ---------- */
const NAV = [
  ["general", "General"],
  ["island", "Island"],
  ["appearance", "Appearance"],
  ["widgets", "Widgets"],
  ["connections", "Connections"],
  ["media", "Media & mic"],
  ["clipboard", "Clipboard"],
  ["shelf", "Shelf"],
  ["notifications", "Notifications"],
  ["game", "Game strip"],
  ["taskbar", "Taskbar"],
  ["levels", "Volume & brightness"],
  ["desktop", "Desktop"],
  ["tiles", "Pop-out tiles"],
] as const;

const TAB_NAMES: Record<TabId, string> = { media: "Now playing", widgets: "Widgets", clipboard: "Clipboard", shelf: "Shelf", alerts: "Alerts", levels: "Levels" };
const THEME_HINT: Record<Material, string> = {
  glass: "Clear glass that bends what's behind it. The richest look; uses the GPU.",
  acrylic: "Your desktop, softly blurred behind the island. Lighter on the GPU.",
  solid: "A flat colour, no blur or shader. The lightest option.",
};
const FACE_HINT: Record<RestingFace, string> = {
  auto: "The playing song, otherwise the time.",
  time: "The time.",
  date: "Today's date.",
  battery: "Battery level. Desktops without a battery show nothing useful here.",
  cpu: "How busy the processor is.",
  temperature: "Processor temperature. Some PCs only report it to administrators.",
  none: "A clean pill. Calls, mute and music still show.",
};
const move = <T,>(list: T[], i: number, by: number) => {
  const next = [...list];
  const [x] = next.splice(i, 1);
  next.splice(i + by, 0, x);
  return next;
};

function Range({ id, min, max, step, value, unit, onChange, testId }: { id: string; min: number; max: number; step: number; value: number; unit: string; onChange: (v: number) => void; testId?: string }) {
  return (
    <span className="flex items-center gap-3">
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-36 accent-[var(--accent)]" data-testid={testId} />
      <span className="num w-14 text-right text-xs text-ink-2">
        {value} {unit}
      </span>
    </span>
  );
}

const TILE_NAMES: Record<TileModule, string> = { media: "Now playing", mic: "Microphone", clipboard: "Clipboard", levels: "Levels" };

export function Settings() {
  const { state, bridge } = useStore();
  const [draft, setDraft] = useState<Config | null>(null);
  const [cpuSetup, setCpuSetup] = useState<string | null>(null);
  const [newRule, setNewRule] = useState("");
  const saveTimer = useRef<number>(undefined);
  const mt = motionTokens();
  const ids = {
    hotkey: useId(), max: useId(), mins: useId(), bup: useId(), bdown: useId(),
    screen: useId(), top: useId(), face: useId(), kToggle: useId(), kHide: useId(), kPlay: useId(),
  };
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  useEffect(() => {
    if (!bridge) return;
    void bridge.native.ListScreens().then((j) => setScreens(JSON.parse(j) as ScreenInfo[])).catch(() => {});
  }, [bridge]);

  useEffect(() => {
    if (state && !draft) setDraft(state.config);
  }, [state, draft]);
  // Host is the source of truth: take its config when it changes underneath us.
  useEffect(() => {
    if (state) setDraft(state.config);
  }, [state?.config]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!state || !bridge || !draft) return null;

  const save = (next: Config, debounce = false) => {
    setDraft(next);
    clearTimeout(saveTimer.current);
    const run = () => void bridge.native.SetConfig(JSON.stringify(next));
    if (debounce) saveTimer.current = window.setTimeout(run, 300);
    else run();
  };
  const patch = <K extends keyof Config>(key: K, value: Partial<Config[K]>, debounce = false) =>
    save({ ...draft, [key]: typeof draft[key] === "object" ? { ...(draft[key] as object), ...value } : value } as Config, debounce);

  const setStartup = async (on: boolean) => {
    await bridge.native.SetStartWithWindows(on);
  };
  const answerFirstRun = async (on: boolean) => {
    if (on) await setStartup(true);
    save({ ...draft, startWithWindows: on, firstRunPromptShown: true });
  };

  const modeOptions: { value: GameMode; label: string }[] = [
    { value: "full", label: "Full" },
    { value: "slim", label: "Slim" },
    { value: "hidden", label: "Hidden" },
  ];

  return (
    <div className="flex h-full bg-surface-0 text-ink-0" data-testid="settings">
      <aside className="flex w-52 shrink-0 flex-col gap-1 border-r border-hairline p-4">
        <p className="mb-4 px-2 text-md font-[var(--weight-semibold)] tracking-[var(--tracking-tight)]">PulseNotch</p>
        <nav aria-label="Settings sections" className="flex flex-col gap-0.5">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="rounded-[var(--radius-row)] px-2 py-1.5 text-sm text-ink-1 no-underline transition-colors duration-[var(--dur-hover)] hover:bg-surface-1 hover:text-ink-0">
              {label}
            </a>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-2 px-2 text-2xs text-ink-2">
          {state.isAdmin ? <ShieldCheck size={13} className="text-ok" aria-hidden /> : <ShieldAlert size={13} aria-hidden />}
          {state.isAdmin ? "Running as administrator" : "Standard user"}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-[720px]">
        <h1 className="text-xl font-[var(--weight-semibold)] tracking-[var(--tracking-tight)]">Settings</h1>
        <p className="mt-1 text-xs text-ink-2">Changes save as you make them, to %AppData%\PulseNotch\config.json.</p>

        {!draft.firstRunPromptShown && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: mt.content }}
            className="mt-5 flex items-center justify-between gap-4 rounded-panel border border-accent/40 bg-accent-soft p-4"
            data-testid="first-run"
          >
            <div>
              <p className="text-sm font-[var(--weight-medium)]">Start PulseNotch when you sign in?</p>
              <p className="text-xs text-ink-1">It adds one entry to your Startup apps. You can turn it off here or in Windows Settings.</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button className="pressable h-8 rounded-control border-0 bg-transparent px-3 text-xs text-ink-1 hover:bg-hover hover:text-ink-0" onClick={() => answerFirstRun(false)}>Not now</button>
              <button className="pressable h-8 rounded-control border-0 bg-accent px-4 text-xs font-[var(--weight-medium)] text-accent-ink" onClick={() => answerFirstRun(true)} data-testid="first-run-yes">Start with Windows</button>
            </div>
          </motion.div>
        )}

        <div className="mt-6 flex flex-col gap-8 pb-10">
          <Group id="general" title="General">
            <Row title="Start with Windows" hint={state.startupRegistered ? "Registered in Startup apps for your account." : "Off. PulseNotch only runs when you open it."}>
              <Switch label="Start with Windows" checked={state.startupRegistered} onChange={setStartup} testId="startup-switch" />
            </Row>
            <Row title="Show the notch">
              <Switch label="Show the notch" checked={draft.notch.enabled} onChange={(v) => patch("notch", { enabled: v })} />
            </Row>
          </Group>

          <Group id="island" title="Island">
            <Row title="Shape" hint={draft.notch.shape === "notch" ? "Hangs from the top edge, like a laptop notch." : "Floats just below the top edge."}>
              <Segmented
                label="Shape"
                value={draft.notch.shape}
                options={[
                  { value: "island", label: "Floating" },
                  { value: "notch", label: "Notch" },
                ]}
                onChange={(v) => patch("notch", { shape: v })}
              />
            </Row>
            <Row title="Position">
              <Segmented
                label="Position"
                value={draft.notch.position}
                options={[
                  { value: "left", label: "Left" },
                  { value: "center", label: "Centre" },
                  { value: "right", label: "Right" },
                ]}
                onChange={(v) => patch("notch", { position: v })}
              />
            </Row>
            {screens.length > 1 && (
              <Row title="Screen" htmlFor={ids.screen}>
                <select
                  id={ids.screen}
                  value={draft.notch.monitor || screens.find((x) => x.primary)?.id || ""}
                  onChange={(e) => patch("notch", { monitor: screens.find((x) => x.id === e.target.value)?.primary ? "" : e.target.value })}
                  className="h-8 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-2 text-xs text-ink-0"
                  data-testid="screen-select"
                >
                  {screens.map((x) => (
                    <option key={x.id} value={x.id}>{x.label}</option>
                  ))}
                </select>
              </Row>
            )}
            {draft.notch.shape === "island" && (
              <Row title="Distance from the top" htmlFor={ids.top}>
                <Range id={ids.top} min={0} max={48} step={1} value={draft.notch.topOffset} unit="px" onChange={(v) => patch("notch", { topOffset: v }, true)} testId="top-offset" />
              </Row>
            )}
            <Row title="Size" hint="The closed pill and the open card grow together.">
              <Segmented
                label="Size"
                value={draft.notch.size}
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "regular", label: "Regular" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(v) => patch("notch", { size: v })}
              />
            </Row>
            <Row title="Corners" hint="Rounding of the card and the tiles inside it.">
              <Segmented
                label="Corners"
                value={draft.notch.corners}
                options={[
                  { value: "round", label: "Round" },
                  { value: "soft", label: "Soft" },
                  { value: "square", label: "Square" },
                ]}
                onChange={(v) => patch("notch", { corners: v })}
              />
            </Row>
            <Row
              title="Open with"
              hint={
                {
                  smart: "Hover the pill. When a maximized app is underneath, push the cursor to the top edge instead, so its tabs stay clickable.",
                  hover: "Rest the cursor on the pill. Clicks pass through until it opens.",
                  edge: "Push the cursor against the top edge of the screen.",
                  click: "Click the pill. It catches clicks, so it can cover a tab's close button.",
                }[draft.notch.openTrigger]
              }
            >
              <Segmented
                label="Open with"
                value={draft.notch.openTrigger}
                options={[
                  { value: "smart", label: "Smart" },
                  { value: "hover", label: "Hover" },
                  { value: "edge", label: "Top edge" },
                  { value: "click", label: "Click" },
                ]}
                onChange={(v) => patch("notch", { openTrigger: v, expandOnHover: v !== "click" })}
              />
            </Row>
            {(draft.notch.openTrigger === "smart" || draft.notch.openTrigger === "hover") && (
              <Row title="Hover delay" hint="How long the cursor rests on the pill before it opens." htmlFor="hover-delay">
                <Range id="hover-delay" min={0} max={1000} step={50} value={draft.notch.hoverDelayMs} unit="ms" onChange={(v) => patch("notch", { hoverDelayMs: v }, true)} testId="hover-delay" />
              </Row>
            )}
            <Row title="When closed, show" hint={FACE_HINT[draft.notch.restingFace]} htmlFor={ids.face}>
              <select
                id={ids.face}
                value={draft.notch.restingFace}
                onChange={(e) => patch("notch", { restingFace: e.target.value as RestingFace })}
                className="h-8 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-2 text-xs text-ink-0"
                data-testid="resting-face"
              >
                <option value="auto">Song, or the time</option>
                <option value="time">Time</option>
                <option value="date">Date</option>
                <option value="battery">Battery</option>
                <option value="cpu">CPU use</option>
                <option value="temperature">CPU temperature</option>
                <option value="none">Nothing</option>
              </select>
            </Row>
            {draft.notch.restingFace !== "auto" && draft.notch.restingFace !== "none" && (
              <Row title="Show the song while music plays">
                <Switch label="Show the song while music plays" checked={draft.notch.musicOnPill} onChange={(v) => patch("notch", { musicOnPill: v })} />
              </Row>
            )}
            <Row title="Clock">
              <Segmented
                label="Clock"
                value={draft.notch.clockFormat}
                options={[
                  { value: "system", label: "Like Windows" },
                  { value: "12", label: "12-hour" },
                  { value: "24", label: "24-hour" },
                ]}
                onChange={(v) => patch("notch", { clockFormat: v })}
              />
            </Row>
            <Row title="Reopen on the last tab" hint="Even after a restart.">
              <Switch label="Reopen on the last tab" checked={draft.notch.rememberTab} onChange={(v) => patch("notch", { rememberTab: v })} />
            </Row>
            <div className="py-3">
              <p className="text-sm text-ink-0" id="tabs-label">Tabs</p>
              <p className="mt-0.5 text-xs text-ink-2">Order and show the card's tabs.</p>
              <ol className="mt-2 flex flex-col gap-1" aria-labelledby="tabs-label" data-testid="tab-order">
                {draft.notch.tabs.map((t, i) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 rounded-[var(--radius-row)] bg-surface-2 py-1 pl-3 pr-1">
                    <span className={`text-xs ${t.visible ? "text-ink-0" : "text-ink-3"}`}>{TAB_NAMES[t.id]}</span>
                    <span className="flex items-center gap-1">
                      <button className="icon-btn size-7" aria-label={`Move ${TAB_NAMES[t.id]} up`} disabled={i === 0} onClick={() => patch("notch", { tabs: move(draft.notch.tabs, i, -1) })}>
                        <ChevronUp size={14} aria-hidden />
                      </button>
                      <button className="icon-btn size-7" aria-label={`Move ${TAB_NAMES[t.id]} down`} disabled={i === draft.notch.tabs.length - 1} onClick={() => patch("notch", { tabs: move(draft.notch.tabs, i, 1) })}>
                        <ChevronDown size={14} aria-hidden />
                      </button>
                      <Switch
                        label={`Show ${TAB_NAMES[t.id]}`}
                        checked={t.visible}
                        onChange={(v) => {
                          const tabs = draft.notch.tabs.map((x) => (x.id === t.id ? { ...x, visible: v } : x));
                          if (tabs.some((x) => x.visible)) patch("notch", { tabs });
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <Row title="Open or close shortcut" htmlFor={ids.kToggle}>
              <HotkeyInput id={ids.kToggle} testId="hotkey-toggle" value={draft.notch.toggleHotkey} onChange={(v) => patch("notch", { toggleHotkey: v })} />
            </Row>
            <Row title="Hide shortcut" hint="Tucks the island away until you press it again." htmlFor={ids.kHide}>
              <HotkeyInput id={ids.kHide} testId="hotkey-hide" value={draft.notch.hideHotkey} onChange={(v) => patch("notch", { hideHotkey: v })} />
            </Row>
            <Row title="Play or pause shortcut" htmlFor={ids.kPlay}>
              <HotkeyInput id={ids.kPlay} testId="hotkey-play" value={draft.notch.playPauseHotkey} onChange={(v) => patch("notch", { playPauseHotkey: v })} />
            </Row>
          </Group>

          <Group id="appearance" title="Appearance">
            <div className="py-3">
              <p className="text-sm text-ink-0" id="theme-label">Theme</p>
              <p className="mt-0.5 text-xs text-ink-2">{THEME_HINT[themeInfo(draft.notch.theme).material]}</p>
              <div role="radiogroup" aria-labelledby="theme-label" className="mt-3 grid grid-cols-5 gap-2">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    role="radio"
                    aria-checked={draft.notch.theme === t.id}
                    aria-label={t.label}
                    data-testid={`theme-${t.id}`}
                    onClick={() => save({ ...draft, appearanceMaterial: t.material, notch: { ...draft.notch, theme: t.id } })}
                    className={`pressable flex flex-col items-center gap-1.5 rounded-[var(--radius-row)] border-0 bg-transparent p-2 text-2xs ${draft.notch.theme === t.id ? "text-ink-0" : "text-ink-2 hover:text-ink-0"}`}
                  >
                    <span
                      className={`block h-7 w-full rounded-[10px] ${draft.notch.theme === t.id ? "ring-2 ring-accent ring-offset-2 ring-offset-surface-1" : "ring-1 ring-hairline-strong"}`}
                      style={{ background: t.swatch }}
                      aria-hidden
                    />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <Row title="Tint" hint="The dark wash that keeps text readable over bright windows. 0 is no tint." htmlFor="glass-tint">
              <Range id="glass-tint" min={0} max={100} step={5} value={draft.notch.glassTint} unit="%" onChange={(v) => patch("notch", { glassTint: v }, true)} testId="glass-tint" />
            </Row>
            {draft.appearanceMaterial === "glass" && (
              <>
                <Row title="Raindrops" hint="Drops ripple behind the open card, and wherever you press. Glass material only; off when Windows is set to reduce motion, or on PCs without a graphics card.">
                  <Switch label="Raindrops" checked={draft.notch.rain} onChange={(v) => patch("notch", { rain: v })} testId="rain-switch" />
                </Row>
                {draft.notch.rain && (
                  <>
                    <Row title="Rain" hint="How often drops fall. 0 means only where you press." htmlFor="rain-amount">
                      <Range id="rain-amount" min={0} max={100} step={5} value={draft.notch.rainAmount} unit="%" onChange={(v) => patch("notch", { rainAmount: v }, true)} testId="rain-amount" />
                    </Row>
                    <Row title="Ripple brightness" htmlFor="rain-strength">
                      <Range id="rain-strength" min={0} max={100} step={5} value={draft.notch.rainStrength} unit="%" onChange={(v) => patch("notch", { rainStrength: v }, true)} testId="rain-strength" />
                    </Row>
                  </>
                )}
              </>
            )}
            <Row
              title="Live glass"
              hint="Shows the real desktop through the island (Glass refracts it, Acrylic blurs it). While on, PulseNotch is left out of screenshots and screen recordings."
            >
              <Switch label="Live glass" checked={draft.notch.liveGlass} onChange={(v) => patch("notch", { liveGlass: v })} testId="live-glass-switch" />
            </Row>
            {state.nativeGlass && draft.appearanceMaterial !== "solid" && (
              <Row
                title="Windows live blur"
                hint={
                  draft.notch.glassEngine === "native"
                    ? "Windows blurs whatever is behind the island in real time, like its own glass. Nothing is captured."
                    : "Uses the older captured glass, which bends the desktop but redraws it a few times a second."
                }
              >
                <Switch
                  label="Windows live blur"
                  checked={draft.notch.glassEngine === "native"}
                  onChange={(v) => patch("notch", { glassEngine: v ? "native" : "captured" })}
                  testId="native-glass-switch"
                />
              </Row>
            )}
            {draft.appearanceMaterial === "glass" && (
              <Row title="Background blur" hint={draft.notch.blur === "off" ? "Perfectly clear glass: the desktop shows through, only bent at the edges." : "Frosts what's behind the open card so text stands out."}>
                <Segmented
                  label="Background blur"
                  value={draft.notch.blur}
                  options={[
                    { value: "off", label: "Off" },
                    { value: "light", label: "Light" },
                    { value: "strong", label: "Strong" },
                  ]}
                  onChange={(v) => patch("notch", { blur: v })}
                />
              </Row>
            )}
            <Row title="Hide from screenshots and recordings" hint="Keeps PulseNotch out of captures. Always on while live glass is showing the desktop.">
              <Switch label="Hide from screenshots and recordings" checked={draft.notch.hideFromCapture} onChange={(v) => patch("notch", { hideFromCapture: v })} testId="hide-capture-switch" />
            </Row>
          </Group>

          <Group id="widgets" title="Widgets">
            <WidgetSettings draft={draft} state={state} bridge={bridge} patch={patch} />
          </Group>

          <Group id="connections" title="Connections">
            <Connections draft={draft} state={state} bridge={bridge} patch={patch} />
          </Group>

          <Group id="media" title="Media & mic">
            <Row title="Now playing" hint="Any app that reports to Windows' media controls, browser tabs included.">
              <Switch label="Now playing" checked={draft.media.enabled} onChange={(v) => patch("media", { enabled: v })} />
            </Row>
            <Row title="Lyrics" hint="Synced lyrics from LRCLIB, a free lyrics database. Songs are only looked up while this is on.">
              <Switch label="Lyrics" checked={draft.media.lyrics} onChange={(v) => patch("media", { lyrics: v })} testId="lyrics-switch" />
            </Row>
            <Row title="Progress bar">
              <Segmented
                label="Progress bar"
                value={draft.media.progressStyle}
                options={[
                  { value: "line", label: "Line" },
                  { value: "bar", label: "Bar" },
                  { value: "dots", label: "Dots" },
                ]}
                onChange={(v) => patch("media", { progressStyle: v })}
              />
            </Row>
            <Row title="Song title on the closed island" hint="Off: just the artwork and a moving equaliser.">
              <Switch label="Song title on the closed island" checked={draft.media.pillTitle} onChange={(v) => patch("media", { pillTitle: v })} />
            </Row>
            <Row title="Album colour glow" hint="The artwork's colours tint the progress bar and glow behind the open card.">
              <Switch label="Album colour glow" checked={draft.media.artGlow} onChange={(v) => patch("media", { artGlow: v })} />
            </Row>
            <div className="py-3">
              <p className="text-sm text-ink-0" id="media-apps-label">Show media from</p>
              <p className="mt-0.5 text-xs text-ink-2">Untick an app to keep its media off the island. Apps appear here once they've played something.</p>
              <ul className="mt-2 flex flex-wrap gap-2" aria-labelledby="media-apps-label" data-testid="media-apps">
                {[...new Set([...state.mediaApps, ...draft.media.hiddenApps])].sort().map((app) => {
                  const shown = !draft.media.hiddenApps.includes(app);
                  return (
                    <li key={app}>
                      <button
                        role="checkbox"
                        aria-checked={shown}
                        onClick={() => patch("media", { hiddenApps: shown ? [...draft.media.hiddenApps, app] : draft.media.hiddenApps.filter((x) => x !== app) })}
                        className={`pressable h-7 rounded-control border-0 px-3 text-xs ${shown ? "bg-accent-soft text-ink-0" : "bg-surface-2 text-ink-3 line-through"}`}
                      >
                        {app}
                      </button>
                    </li>
                  );
                })}
                {state.mediaApps.length === 0 && draft.media.hiddenApps.length === 0 && <li className="text-xs text-ink-2">None yet.</li>}
              </ul>
            </div>
            <Row title="Mic mute" hint={`Mutes ${state.mic.deviceName || "the default microphone"} for every app at once.`}>
              <Switch label="Mic mute" checked={draft.mic.enabled} onChange={(v) => patch("mic", { enabled: v })} />
            </Row>
            <Row title="Mute shortcut" hint="Works everywhere, even in fullscreen games." htmlFor={ids.hotkey}>
              <HotkeyInput id={ids.hotkey} value={draft.mic.hotkey} onChange={(v) => patch("mic", { hotkey: v })} />
            </Row>
            <Row title="Call timer" hint="Shows how long the mic has been in use.">
              <Switch label="Call timer" checked={draft.mic.showCallTimer} onChange={(v) => patch("mic", { showCallTimer: v })} />
            </Row>
          </Group>

          <Group id="clipboard" title="Clipboard">
            <Row title="Clipboard history">
              <Switch label="Clipboard history" checked={draft.clipboard.enabled} onChange={(v) => patch("clipboard", { enabled: v })} />
            </Row>
            <Row title="Items to keep" hint="Pinned items don't count toward this." htmlFor={ids.max}>
              <input
                id={ids.max}
                type="number"
                min={5}
                max={500}
                value={draft.clipboard.maxItems}
                onChange={(e) => patch("clipboard", { maxItems: Math.max(5, Math.min(500, Number(e.target.value) || 50)) }, true)}
                className="num h-8 w-20 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-2 text-right text-xs text-ink-0"
              />
            </Row>
            <div className="py-3">
              <p className="text-sm text-ink-0">Never record from</p>
              <p className="mt-0.5 text-xs text-ink-2">Copies made in these apps are ignored. The block button on any history row adds its app here.</p>
              <ul className="mt-2 flex flex-wrap gap-2" aria-label="Excluded apps">
                {draft.clipboard.excludedProcesses.length === 0 && <li className="text-xs text-ink-2">None</li>}
                {draft.clipboard.excludedProcesses.map((p) => (
                  <li key={p} className="flex items-center gap-1 rounded-control bg-surface-2 py-1 pl-3 pr-1 text-xs">
                    <span className="num">{p}</span>
                    <button className="icon-btn pressable size-6" aria-label={`Record from ${p} again`} onClick={() => patch("clipboard", { excludedProcesses: draft.clipboard.excludedProcesses.filter((x) => x !== p) })}>
                      <X size={12} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </Group>

          <Group id="shelf" title="Shelf">
            <Row title="File shelf">
              <Switch label="File shelf" checked={draft.shelf.enabled} onChange={(v) => patch("shelf", { enabled: v })} />
            </Row>
            <Row title="Phone link stays open for" hint="The link also closes after one complete download. LAN only." htmlFor={ids.mins}>
              <span className="flex items-center gap-2 text-xs text-ink-2">
                <input
                  id={ids.mins}
                  type="number"
                  min={1}
                  max={60}
                  value={draft.shelf.phoneShareMinutes}
                  onChange={(e) => patch("shelf", { phoneShareMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 10)) }, true)}
                  className="num h-8 w-16 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-2 text-right text-xs text-ink-0"
                />
                min
              </span>
            </Row>
          </Group>

          <Group id="notifications" title="Notifications">
            <Row
              title="Mirror notifications"
              hint={
                state.notifications.access === "needs-packaging"
                  ? "Needs a packaged (MSIX) build. Windows doesn't let a plain exe read notifications."
                  : state.notifications.access === "denied"
                    ? "Access is off in Windows Settings › Privacy & security › Notifications."
                    : "Shows your notifications in the notch's Alerts tab."
              }
            >
              <Switch label="Mirror notifications" checked={draft.notifications.enabled} onChange={(v) => patch("notifications", { enabled: v })} />
            </Row>
          </Group>

          <Group id="game" title="Game strip">
            <Row title="Show when a game is fullscreen" hint={state.isAdmin ? "FPS comes from Windows' present events (ETW)." : "FPS needs administrator rights (ETW). CPU, GPU and RAM work without them."}>
              <Switch label="Game strip" checked={draft.game.enabled} onChange={(v) => patch("game", { enabled: v })} />
            </Row>
            <Row title="Default layout">
              <Segmented label="Default layout" value={draft.game.defaultMode} options={modeOptions} onChange={(v) => patch("game", { defaultMode: v })} />
            </Row>
            <Row
              title="CPU temperature"
              hint={
                cpuSetup === "started"
                  ? "Installer opened. Follow it in the window that appeared; the temperature shows up as soon as it finishes."
                  : cpuSetup
                    ? cpuSetup
                    : "Windows only lets apps read the CPU temperature through a sensor driver. Set up installs PawnIO, the signed driver LibreHardwareMonitor uses (via winget, in a window you can follow). Until then the strip uses HWiNFO if it's running, or the board's thermal zone."
              }
            >
              <button
                className="pressable flex h-8 items-center gap-1 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover"
                data-testid="cpu-temp-setup"
                onClick={async () => setCpuSetup(await bridge.native.GameSetupCpuTemp())}
              >
                Set up
              </button>
            </Row>
            <div className="py-3">
              <p className="text-sm text-ink-0">Per-game rules</p>
              <table className="mt-2 w-full text-xs" data-testid="game-rules">
                <thead className="text-left text-2xs text-ink-2">
                  <tr><th className="pb-1 font-[var(--weight-regular)]">Process</th><th className="pb-1 font-[var(--weight-regular)]">Layout</th><th className="sr-only">Remove</th></tr>
                </thead>
                <tbody>
                  {draft.game.rules.map((r, i) => (
                    <tr key={r.process} className="border-t border-hairline">
                      <td className="num py-2">{r.process}</td>
                      <td className="py-2">
                        <Segmented
                          label={`Layout for ${r.process}`}
                          value={r.mode}
                          options={[...modeOptions, { value: "none", label: "Not a game" }]}
                          onChange={(v) => patch("game", { rules: draft.game.rules.map((x, j) => (j === i ? { ...x, mode: v } : x)) })}
                        />
                      </td>
                      <td className="py-2 text-right">
                        <button className="icon-btn pressable size-7" aria-label={`Remove rule for ${r.process}`} onClick={() => patch("game", { rules: draft.game.rules.filter((_, j) => j !== i) })}>
                          <X size={13} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const proc = newRule.trim();
                  if (!proc || draft.game.rules.some((r) => r.process.toLowerCase() === proc.toLowerCase())) return;
                  patch("game", { rules: [...draft.game.rules, { process: proc.endsWith(".exe") ? proc : `${proc}.exe`, mode: draft.game.defaultMode }] });
                  setNewRule("");
                }}
              >
                <input
                  aria-label="Game process name"
                  placeholder="game.exe"
                  value={newRule}
                  onChange={(e) => setNewRule(e.target.value)}
                  className="num h-8 flex-1 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-3 text-xs text-ink-0 placeholder:text-ink-2"
                />
                <button type="submit" className="pressable flex h-8 items-center gap-1 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover">
                  <Plus size={13} aria-hidden /> Add rule
                </button>
              </form>
            </div>
          </Group>

          <Group id="taskbar" title="Taskbar">
            <Row title="Replace the Windows taskbar" hint="Hides the native taskbar and docks PulseNotch's bar at the bottom. Turning this off, quitting, or a crash restores the native taskbar.">
              <Switch label="Replace the Windows taskbar" checked={draft.taskbar.enabled} onChange={(v) => patch("taskbar", { enabled: v })} testId="taskbar-switch" />
            </Row>
          </Group>

          <Group id="levels" title="Volume & brightness">
            <Row title="Show the HUD in the island" hint="Volume and brightness changes, including the keyboard's keys, appear in the island for a moment.">
              <Switch label="Show the HUD in the island" checked={draft.hud.enabled} onChange={(v) => patch("hud", { enabled: v })} testId="hud-switch" />
            </Row>
            <Row title="Brightness up" hint={state.levels.brightnessSupported ? "For keyboards without brightness keys." : "Brightness is unsupported on this display (external monitors usually can't be set by Windows)."} htmlFor={ids.bup}>
              <HotkeyInput id={ids.bup} testId="hotkey-brightness-up" value={draft.hud.brightnessUpHotkey} onChange={(v) => patch("hud", { brightnessUpHotkey: v })} />
            </Row>
            <Row title="Brightness down" htmlFor={ids.bdown}>
              <HotkeyInput id={ids.bdown} testId="hotkey-brightness-down" value={draft.hud.brightnessDownHotkey} onChange={(v) => patch("hud", { brightnessDownHotkey: v })} />
            </Row>
          </Group>

          <Group id="desktop" title="Desktop">
            <Row
              title="Video wallpaper"
              hint={draft.wallpaper.path ? "Loops muted behind your desktop icons. Pauses while the PC is locked or an app is fullscreen." : "Choose a video first."}
            >
              <Switch
                label="Video wallpaper"
                checked={draft.wallpaper.enabled && !!draft.wallpaper.path}
                onChange={(v) => draft.wallpaper.path && patch("wallpaper", { enabled: v })}
                testId="wallpaper-switch"
              />
            </Row>
            <div className="flex items-center justify-between gap-6 py-3">
              <div className="min-w-0">
                <p className="text-sm text-ink-0">Video file</p>
                <p className="num truncate text-xs text-ink-2" title={draft.wallpaper.path} data-testid="wallpaper-path">
                  {draft.wallpaper.path ? draft.wallpaper.path.split(/[\\/]/).pop() : "None chosen"}
                </p>
              </div>
              <button
                className="pressable flex h-8 shrink-0 items-center gap-2 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover"
                onClick={async () => {
                  const path = await bridge.native.PickWallpaperFile();
                  if (path) patch("wallpaper", { path, enabled: true });
                }}
                data-testid="wallpaper-pick"
              >
                <Film size={13} aria-hidden /> Choose video…
              </button>
            </div>
            <Row title="Desktop clock" hint="Day, date and time on the desktop, behind your windows.">
              <Switch label="Desktop clock" checked={draft.deskClock.enabled} onChange={(v) => patch("deskClock", { enabled: v })} testId="clock-switch" />
            </Row>
          </Group>

          <Group id="tiles" title="Pop-out tiles">
            <div className="py-3">
              <p className="text-sm text-ink-0">Popped out</p>
              <p className="mt-0.5 text-xs text-ink-2">Drag a module's grip out of the island to give it its own window. Drop the window back on the island, or return it here.</p>
              {draft.detachedTiles.length === 0 ? (
                <p className="mt-2 text-xs text-ink-2" data-testid="tiles-none">None. Everything lives in the island.</p>
              ) : (
                <ul className="mt-2 flex flex-wrap gap-2" aria-label="Popped-out tiles" data-testid="tiles-list">
                  {draft.detachedTiles.map((t) => (
                    <li key={t.module} className="flex items-center gap-1 rounded-control bg-surface-2 py-1 pl-3 pr-1 text-xs">
                      {TILE_NAMES[t.module]}
                      <button className="icon-btn pressable size-6" aria-label={`Return ${TILE_NAMES[t.module]} to the island`} onClick={() => bridge.native.AttachTile(t.module)}>
                        <CornerUpLeft size={12} aria-hidden />
                      </button>
                    </li>
                  ))}
                  <li>
                    <button className="pressable h-7 rounded-control border border-hairline-strong bg-transparent px-3 text-xs text-ink-1 hover:bg-hover hover:text-ink-0" onClick={() => save({ ...draft, detachedTiles: [] })}>
                      Return all
                    </button>
                  </li>
                </ul>
              )}
            </div>
          </Group>

          <div className="flex justify-end">
            <button className="pressable h-8 rounded-control border border-hairline-strong bg-transparent px-4 text-xs text-ink-1 hover:bg-hover hover:text-ink-0" onClick={() => bridge.native.Quit()}>
              Quit PulseNotch
            </button>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}
