import { motion } from "framer-motion";
import { CornerUpLeft, Film, Plus, ShieldCheck, ShieldAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Config, GameMode, Material, TileModule } from "../bridge/types";
import { motionTokens } from "../lib/motion";
import { useStore } from "../state/store";

/* ---------- primitives ---------- */
function Switch({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId?: string }) {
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

function Row({ title, hint, children, htmlFor }: { title: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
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

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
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
  ["appearance", "Appearance"],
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

const TILE_NAMES: Record<TileModule, string> = { media: "Now playing", mic: "Microphone", clipboard: "Clipboard", levels: "Levels" };

export function Settings() {
  const { state, bridge } = useStore();
  const [draft, setDraft] = useState<Config | null>(null);
  const [newRule, setNewRule] = useState("");
  const saveTimer = useRef<number>(undefined);
  const mt = motionTokens();
  const ids = { hotkey: useId(), max: useId(), mins: useId(), bup: useId(), bdown: useId() };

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
            <Row title="Expand on hover" hint="Off: click the pill to open it.">
              <Switch label="Expand on hover" checked={draft.notch.expandOnHover} onChange={(v) => patch("notch", { expandOnHover: v })} />
            </Row>
          </Group>

          <Group id="appearance" title="Appearance">
            <Row
              title="Material"
              hint={
                draft.appearanceMaterial === "glass"
                  ? "Glass: refractive WebGL glass. The richest look and the most GPU."
                  : draft.appearanceMaterial === "acrylic"
                    ? "Acrylic: a CSS blur only, no WebGL. Lighter on weaker GPUs."
                    : "Solid: a flat panel with no blur or shader. The lightest option."
              }
            >
              <Segmented<Material>
                label="Material"
                value={draft.appearanceMaterial}
                options={[
                  { value: "glass", label: "Glass" },
                  { value: "acrylic", label: "Acrylic" },
                  { value: "solid", label: "Solid" },
                ]}
                onChange={(v) => save({ ...draft, appearanceMaterial: v })}
              />
            </Row>
            <Row
              title="Live glass"
              hint="Shows the real desktop through the island (Glass refracts it, Acrylic blurs it). While on, PulseNotch is left out of screenshots and screen recordings."
            >
              <Switch label="Live glass" checked={draft.notch.liveGlass} onChange={(v) => patch("notch", { liveGlass: v })} testId="live-glass-switch" />
            </Row>
          </Group>

          <Group id="media" title="Media & mic">
            <Row title="Now playing" hint="Any app that reports to Windows' media controls, browser tabs included.">
              <Switch label="Now playing" checked={draft.media.enabled} onChange={(v) => patch("media", { enabled: v })} />
            </Row>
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
                          options={modeOptions}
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
