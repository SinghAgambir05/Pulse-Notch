import { Activity, Battery, BatteryCharging, Bell, Calculator, CalendarRange, Check, Clock, CloudSun, Coins, Cpu, Globe, Hourglass, Link2, ListTodo, Pause, Play, Plus, Power, RotateCcw, StickyNote, Sunrise, Timer, Trash2, Wind, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { sizeOf } from "./layout";
import type { Bridge } from "../../bridge/bridge";
import type { AppState, Reminder, WidgetInstance, WidgetKind } from "../../bridge/types";
import { formatTime, use24h } from "../../lib/island";
import { mmss } from "../../lib/format";
import { useTicker } from "../../state/store";
import { calc, focusLeft, focusTimer, moonName, moonPhase, useData, useFetchJson, useFocus, useProbe, weatherWords } from "./data";

type Ctx = { state: AppState; bridge: Bridge | null; w: WidgetInstance };

export const WIDGETS: Record<WidgetKind, { label: string; Icon: typeof Clock; span: 1 | 2; hint: string }> = {
  clock: { label: "Clock", Icon: Clock, span: 1, hint: "Time and date." },
  worldclock: { label: "World clock", Icon: Globe, span: 2, hint: "Up to three time zones." },
  weather: { label: "Weather", Icon: CloudSun, span: 1, hint: "Now, with today's high and low." },
  air: { label: "Air quality", Icon: Wind, span: 1, hint: "US AQI and fine particles." },
  sun: { label: "Sun & moon", Icon: Sunrise, span: 1, hint: "Sunrise, sunset and the moon's phase." },
  todo: { label: "To-do", Icon: ListTodo, span: 2, hint: "A short list. Tick things off." },
  note: { label: "Quick note", Icon: StickyNote, span: 2, hint: "A scratchpad that's always one hover away." },
  countdown: { label: "Countdown", Icon: Hourglass, span: 1, hint: "Days until a date." },
  focus: { label: "Focus timer", Icon: Timer, span: 1, hint: "Work and break rounds. The pill shows the time left." },
  calculator: { label: "Calculator", Icon: Calculator, span: 1, hint: "Type a sum." },
  progress: { label: "Day & year", Icon: CalendarRange, span: 1, hint: "How much of today and this year is gone." },
  pcstats: { label: "PC stats", Icon: Cpu, span: 1, hint: "CPU, memory and temperature." },
  battery: { label: "Battery", Icon: Battery, span: 1, hint: "Charge and power state." },
  ping: { label: "Ping", Icon: Activity, span: 1, hint: "Round-trip time to a host." },
  website: { label: "Website check", Icon: Link2, span: 1, hint: "Is a site up, and how fast." },
  currency: { label: "Currency", Icon: Coins, span: 1, hint: "Exchange rates, updated hourly." },
  uptime: { label: "Uptime", Icon: Power, span: 1, hint: "How long this PC has been on." },
  reminders: { label: "Reminders", Icon: Bell, span: 2, hint: "Add reminders that slide in over anything." },
};

/** The widget being rendered, so every Tile can apply the user's size, style, accent and title. */
export const InstanceCtx = createContext<WidgetInstance | null>(null);

function Tile({ kind, title, children, testId }: { kind: WidgetKind; title?: string; children: ReactNode; testId?: string }) {
  const { Icon, label } = WIDGETS[kind];
  const w = useContext(InstanceCtx);
  const o = w?.options ?? {};
  const { cols, rows } = w ? sizeOf(w) : { cols: 1, rows: 1 };
  const name = o.title?.trim() || title || label;
  const style: CSSProperties & Record<string, string | number> = {};
  if (o.accent) style["--widget-accent"] = o.accent;
  if (o.opacity) style["--widget-bg"] = String(Math.max(0, Math.min(100, Number(o.opacity))) / 100);
  return (
    <section
      className="widget-tile flex h-full min-h-0 flex-col rounded-panel p-3"
      data-style={o.style || "default"}
      data-accent={o.accent ? "" : undefined}
      data-size={`${cols}x${rows}`}
      style={style}
      aria-label={name}
      data-testid={testId ?? `widget-${kind}`}
    >
      {o.header !== "off" && (
        <header className="widget-head mb-1 flex items-center gap-1.5 text-2xs text-ink-1">
          <Icon size={12} aria-hidden />
          <span className="truncate">{name}</span>
        </header>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

const Big = ({ children }: { children: ReactNode }) => <span className="num text-lg font-[var(--weight-semibold)] leading-none tracking-[var(--tracking-tight)] text-ink-0">{children}</span>;
const Small = ({ children, className = "" }: { children: ReactNode; className?: string }) => <span className={`text-2xs text-ink-2 ${className}`}>{children}</span>;
function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-center gap-2" aria-label={`${label} ${Math.round(value)}%`}>
      <span className="w-9 text-2xs text-ink-2">{label}</span>
      <div className="h-1 flex-1 overflow-hidden rounded-control bg-[var(--fill-track)]">
        <div className="h-full rounded-control bg-ink-0" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
      <span className="num w-8 text-right text-2xs text-ink-1">{Math.round(value)}%</span>
    </div>
  );
}
const NeedPlace = () => <Small className="mt-auto">Set your place in Settings › Widgets.</Small>;

/* ---------------- widgets ---------------- */

function ClockW({ state, w }: Ctx) {
  const seconds = w.options.seconds === "on";
  useTicker(true, 1000);
  const now = new Date();
  const zone = w.options.zone?.trim() || undefined;
  const h24 = use24h(state.config, state.clock24);
  let time = formatTime(now, h24), date = now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  try {
    if (zone || seconds) {
      time = now.toLocaleTimeString(undefined, { timeZone: zone, hour: h24 ? "2-digit" : "numeric", minute: "2-digit", second: seconds ? "2-digit" : undefined, hour12: !h24 });
      date = now.toLocaleDateString(undefined, { timeZone: zone, weekday: "long", day: "numeric", month: "long" });
    }
  } catch {
    date = `Unknown time zone ${zone}`;
  }
  return (
    <Tile kind="clock" title={zone ? zone.split("/").pop()!.replace(/_/g, " ") : undefined}>
      <Big>{time}</Big>
      <Small className="mt-auto">{date}</Small>
    </Tile>
  );
}

function WorldClockW({ state, w }: Ctx) {
  useTicker(true, 15_000);
  const zones = (w.options.zones || "Europe/London,America/New_York,Asia/Tokyo").split(",").map((z) => z.trim()).filter(Boolean).slice(0, 3);
  const h24 = use24h(state.config, state.clock24);
  const now = new Date();
  return (
    <Tile kind="worldclock">
      <ul className="mt-1 grid grid-cols-3 gap-2">
        {zones.map((z) => {
          let time = "--", city = z.split("/").pop()!.replace(/_/g, " "), off = "";
          try {
            time = now.toLocaleTimeString(undefined, { timeZone: z, hour: h24 ? "2-digit" : "numeric", minute: "2-digit", hour12: !h24 });
            const there = new Date(now.toLocaleString("en-US", { timeZone: z }));
            const diff = Math.round((there.getTime() - new Date(now.toLocaleString("en-US")).getTime()) / 3_600_000);
            off = diff === 0 ? "Same time" : `${diff > 0 ? "+" : ""}${diff} h`;
          } catch {
            city = `${city} (unknown zone)`;
          }
          return (
            <li key={z} className="flex min-w-0 flex-col">
              <span className="num text-md font-[var(--weight-semibold)] text-ink-0">{time}</span>
              <span className="truncate text-2xs text-ink-1">{city}</span>
              <span className="text-2xs text-ink-2">{off}</span>
            </li>
          );
        })}
      </ul>
    </Tile>
  );
}

type Forecast = {
  current: { temperature_2m: number; weather_code: number; is_day: number };
  daily: { temperature_2m_max: number[]; temperature_2m_min: number[]; sunrise: string[]; sunset: string[] };
};
function forecastUrl(s: AppState) {
  const c = s.config.widgets;
  if (!c.locationName) return null;
  return `https://api.open-meteo.com/v1/forecast?latitude=${c.latitude}&longitude=${c.longitude}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=1${c.tempUnit === "f" ? "&temperature_unit=fahrenheit" : ""}`;
}

function WeatherW({ state }: Ctx) {
  const { data, error } = useFetchJson<Forecast>(forecastUrl(state), 15 * 60_000);
  const place = state.config.widgets.locationName;
  return (
    <Tile kind="weather" title={place ? place.split(",")[0] : "Weather"}>
      {!place ? (
        <NeedPlace />
      ) : data ? (
        <>
          <Big>{Math.round(data.current.temperature_2m)}°</Big>
          <Small className="mt-auto">
            {data.current.is_day ? weatherWords(data.current.weather_code) : weatherWords(data.current.weather_code).replace("Clear", "Clear night")} · H {Math.round(data.daily.temperature_2m_max[0])}° L {Math.round(data.daily.temperature_2m_min[0])}°
          </Small>
        </>
      ) : (
        <Small className="mt-auto">{error ? "Couldn't reach the weather service." : "Loading…"}</Small>
      )}
    </Tile>
  );
}

function AirW({ state }: Ctx) {
  const c = state.config.widgets;
  const url = c.locationName ? `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${c.latitude}&longitude=${c.longitude}&current=us_aqi,pm2_5` : null;
  const { data, error } = useFetchJson<{ current: { us_aqi: number; pm2_5: number } }>(url, 30 * 60_000);
  const aqi = data?.current.us_aqi;
  const word = aqi === undefined ? "" : aqi <= 50 ? "Good" : aqi <= 100 ? "Moderate" : aqi <= 150 ? "Unhealthy for some" : aqi <= 200 ? "Unhealthy" : "Very unhealthy";
  return (
    <Tile kind="air">
      {!c.locationName ? <NeedPlace /> : data ? (
        <>
          <Big>{aqi}</Big>
          <Small className="mt-auto">{word} · PM2.5 {Math.round(data.current.pm2_5)}</Small>
        </>
      ) : <Small className="mt-auto">{error ? "Couldn't reach the air-quality service." : "Loading…"}</Small>}
    </Tile>
  );
}

function SunW({ state }: Ctx) {
  const { data } = useFetchJson<Forecast>(forecastUrl(state), 15 * 60_000);
  const h24 = use24h(state.config, state.clock24);
  const p = moonPhase();
  const t = (iso?: string) => (iso ? formatTime(new Date(iso), h24) : "--");
  return (
    <Tile kind="sun">
      {!state.config.widgets.locationName ? <NeedPlace /> : (
        <>
          <span className="num text-sm text-ink-0">↑ {t(data?.daily.sunrise[0])} · ↓ {t(data?.daily.sunset[0])}</span>
          <Small className="mt-auto">{moonName(p)}</Small>
        </>
      )}
    </Tile>
  );
}

type Todo = { id: string; text: string; done: boolean };
function TodoW({ bridge, w }: Ctx) {
  const [items, setItems] = useData<Todo[]>(bridge, `todo:${w.id}`, []);
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    setItems([...items, { id: Math.random().toString(36).slice(2, 9), text: text.trim(), done: false }]);
    setText("");
  };
  return (
    <Tile kind="todo">
      <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto" data-testid="todo-list">
        {items.map((t) => (
          <li key={t.id} className="row group flex items-center gap-2 px-1 py-0.5">
            <button
              role="checkbox"
              aria-checked={t.done}
              aria-label={t.text}
              className={`grid size-4 shrink-0 place-items-center rounded-[5px] border ${t.done ? "border-accent bg-accent text-accent-ink" : "border-hairline-strong bg-transparent"}`}
              onClick={() => setItems(items.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))}
            >
              {t.done && <Check size={11} aria-hidden />}
            </button>
            <span className={`min-w-0 flex-1 truncate text-xs ${t.done ? "text-ink-3 line-through" : "text-ink-0"}`}>{t.text}</span>
            <button className="icon-btn size-6 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${t.text}`} onClick={() => setItems(items.filter((x) => x.id !== t.id))}>
              <X size={12} aria-hidden />
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="px-1 text-2xs text-ink-2">Nothing yet.</li>}
      </ul>
      <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a task" aria-label="New task" className="h-7 min-w-0 flex-1 rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-2 text-xs text-ink-0 placeholder:text-ink-2" data-testid="todo-input" />
        <button type="submit" className="icon-btn size-7" aria-label="Add task"><Plus size={14} aria-hidden /></button>
      </form>
    </Tile>
  );
}

function NoteW({ bridge, w }: Ctx) {
  const [note, setNote] = useData<string>(bridge, `note:${w.id}`, "");
  return (
    <Tile kind="note">
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Jot something down"
        aria-label="Quick note"
        className="min-h-0 flex-1 resize-none rounded-[var(--radius-row)] border-0 bg-transparent p-0 text-xs leading-[var(--leading-body)] text-ink-0 outline-none placeholder:text-ink-2"
        data-testid="note-input"
      />
    </Tile>
  );
}

function CountdownW({ w }: Ctx) {
  useTicker(true, 60_000);
  const target = w.options.date ? new Date(w.options.date) : null;
  const title = w.options.title || "Countdown";
  let body: ReactNode = <Small className="mt-auto">Pick a date in Settings › Widgets.</Small>;
  if (target && !Number.isNaN(target.getTime())) {
    const ms = target.getTime() - Date.now();
    const days = Math.floor(Math.abs(ms) / 86_400_000);
    const hours = Math.floor((Math.abs(ms) % 86_400_000) / 3_600_000);
    body = (
      <>
        <Big>{days === 0 ? `${hours} h` : `${days} ${days === 1 ? "day" : "days"}`}</Big>
        <Small className="mt-auto">{ms >= 0 ? `until ${target.toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "since"}</Small>
      </>
    );
  }
  return <Tile kind="countdown" title={title}>{body}</Tile>;
}

function FocusW({ state }: Ctx) {
  const f = useFocus();
  const { focusMinutes, breakMinutes } = state.config.widgets;
  useTicker(f.running, 500);
  useEffect(() => {
    if (!f.running) focusTimer.reset(f.phase === "focus" ? focusMinutes : breakMinutes, f.phase);
  }, [focusMinutes, breakMinutes]); // eslint-disable-line react-hooks/exhaustive-deps
  focusTimer.tick(focusMinutes, breakMinutes);
  return (
    <Tile kind="focus" title={f.phase === "focus" ? "Focus" : "Break"}>
      <Big>{mmss(Math.ceil(focusLeft(f) / 1000))}</Big>
      <div className="mt-auto flex gap-1">
        <button className="icon-btn size-7" aria-label={f.running ? "Pause timer" : "Start timer"} onClick={() => (f.running ? focusTimer.pause() : focusTimer.start())} data-testid="focus-toggle">
          {f.running ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
        </button>
        <button className="icon-btn size-7" aria-label="Reset timer" onClick={() => focusTimer.reset(focusMinutes)}>
          <RotateCcw size={13} aria-hidden />
        </button>
      </div>
    </Tile>
  );
}

function CalculatorW() {
  const [src, setSrc] = useState("");
  const v = calc(src);
  return (
    <Tile kind="calculator">
      <input
        value={src}
        onChange={(e) => setSrc(e.target.value)}
        placeholder="12 × 4 + 7%"
        aria-label="Sum"
        className="num h-7 rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-2 text-xs text-ink-0 placeholder:text-ink-2"
        data-testid="calc-input"
      />
      <span className="num mt-auto truncate text-md font-[var(--weight-semibold)] text-ink-0" data-testid="calc-result" aria-live="polite">
        {src ? (v === null ? "…" : `= ${Number(v.toPrecision(12))}`) : ""}
      </span>
    </Tile>
  );
}

function ProgressW() {
  useTicker(true, 60_000);
  const now = new Date();
  const day = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
  const start = new Date(now.getFullYear(), 0, 1).getTime();
  const year = ((now.getTime() - start) / (new Date(now.getFullYear() + 1, 0, 1).getTime() - start)) * 100;
  return (
    <Tile kind="progress">
      <div className="mt-auto flex flex-col gap-1.5">
        <Bar value={day} label="Day" />
        <Bar value={year} label="Year" />
      </div>
    </Tile>
  );
}

function PcStatsW({ state }: Ctx) {
  const s = state.system;
  return (
    <Tile kind="pcstats">
      <div className="mt-auto flex flex-col gap-1.5">
        <Bar value={s.cpu ?? 0} label="CPU" />
        <Bar value={s.ram ?? 0} label="RAM" />
        <Small>{s.tempC === null ? "Temperature needs admin on some PCs" : `CPU ${s.tempC}°C`}</Small>
      </div>
    </Tile>
  );
}

function BatteryW({ state }: Ctx) {
  const s = state.system;
  const Icon = s.charging ? BatteryCharging : Battery;
  return (
    <Tile kind="battery">
      {s.battery === null ? <Small className="mt-auto">No battery on this PC.</Small> : (
        <>
          <Big>{s.battery}%</Big>
          <Small className="mt-auto flex items-center gap-1"><Icon size={12} aria-hidden />{s.charging ? "Plugged in" : "On battery"}</Small>
        </>
      )}
    </Tile>
  );
}

function PingW({ bridge, w }: Ctx) {
  const host = w.options.host || "1.1.1.1";
  const r = useProbe(bridge, "ping", host, 10_000);
  return (
    <Tile kind="ping">
      <Big>{r ? (r.ok ? `${r.ms} ms` : "No reply") : "…"}</Big>
      <Small className="mt-auto truncate">{host}</Small>
    </Tile>
  );
}

function WebsiteW({ bridge, w }: Ctx) {
  const url = w.options.url || "github.com";
  const r = useProbe(bridge, "website", url, 60_000);
  return (
    <Tile kind="website">
      <span className={`flex items-center gap-1.5 text-md font-[var(--weight-semibold)] ${r ? (r.ok ? "text-ok" : "text-danger") : "text-ink-2"}`}>
        <span className="size-2 rounded-control bg-current" aria-hidden />
        {r ? (r.ok ? "Up" : "Down") : "Checking"}
      </span>
      <Small className="mt-auto truncate">{url}{r?.ms ? ` · ${r.ms} ms` : ""}</Small>
    </Tile>
  );
}

function CurrencyW({ w }: Ctx) {
  const from = (w.options.from || "USD").toUpperCase();
  const to = (w.options.to || "INR,EUR").toUpperCase().split(",").map((x) => x.trim()).filter(Boolean).slice(0, 3);
  const { data, error } = useFetchJson<{ rates: Record<string, number> }>(`https://api.frankfurter.app/latest?from=${from}&to=${to.join(",")}`, 60 * 60_000);
  return (
    <Tile kind="currency" title={`1 ${from}`}>
      {data ? (
        <ul className="mt-auto flex flex-col">
          {to.map((c) => (
            <li key={c} className="num flex justify-between text-xs"><span className="text-ink-2">{c}</span><span className="text-ink-0">{data.rates[c]?.toLocaleString(undefined, { maximumFractionDigits: 3 }) ?? "--"}</span></li>
          ))}
        </ul>
      ) : <Small className="mt-auto">{error ? "Couldn't reach the rates service." : "Loading…"}</Small>}
    </Tile>
  );
}

function UptimeW({ state }: Ctx) {
  const m = state.system.uptimeMinutes ?? 0;
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  return (
    <Tile kind="uptime">
      <Big>{d > 0 ? `${d} d ${h} h` : `${h} h ${min} m`}</Big>
      <Small className="mt-auto">since this PC started</Small>
    </Tile>
  );
}

export function RemindersW({ state, bridge }: Ctx) {
  const [text, setText] = useState("");
  const [time, setTime] = useState(() => {
    const d = new Date(Date.now() + 60 * 60_000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  });
  const [repeat, setRepeat] = useState<Reminder["repeat"]>("none");
  const h24 = use24h(state.config, state.clock24);
  const add = () => {
    if (!text.trim() || !/^\d{1,2}:\d{2}$/.test(time)) return;
    const [hh, mm] = time.split(":").map(Number);
    const due = new Date();
    due.setHours(hh, mm, 0, 0);
    if (due.getTime() <= Date.now()) due.setDate(due.getDate() + 1); // a time already past means tomorrow
    void bridge?.native.AddReminder(text.trim(), due.getTime(), repeat);
    setText("");
  };
  const when = (r: Reminder) => {
    const d = new Date(r.due);
    const today = new Date().toDateString() === d.toDateString();
    return `${today ? "" : d.toLocaleDateString(undefined, { weekday: "short" }) + " "}${formatTime(d, h24)}${r.repeat !== "none" ? ` · ${r.repeat}` : ""}`;
  };
  return (
    <Tile kind="reminders">
      <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto" data-testid="reminder-list">
        {state.reminders.map((r) => (
          <li key={r.id} className="row group flex items-center gap-2 px-1 py-0.5">
            <span className={`min-w-0 flex-1 truncate text-xs ${r.ringing ? "text-warn" : "text-ink-0"}`}>{r.text}</span>
            <span className="num shrink-0 text-2xs text-ink-2">{when(r)}</span>
            <button className="icon-btn size-6 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Delete reminder ${r.text}`} onClick={() => void bridge?.native.DeleteReminder(r.id)}>
              <Trash2 size={12} aria-hidden />
            </button>
          </li>
        ))}
        {state.reminders.length === 0 && <li className="px-1 text-2xs text-ink-2">No reminders.</li>}
      </ul>
      <form className="mt-1 flex gap-1" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Remind me to…" aria-label="Reminder" className="h-7 min-w-0 flex-1 rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-2 text-xs text-ink-0 placeholder:text-ink-2" data-testid="reminder-input" />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" className="num h-7 w-[84px] rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-1.5 text-xs text-ink-0" data-testid="reminder-time" />
        <select value={repeat} onChange={(e) => setRepeat(e.target.value as Reminder["repeat"])} aria-label="Repeat" className="h-7 rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-1 text-xs text-ink-0">
          <option value="none">Once</option>
          <option value="daily">Daily</option>
          <option value="weekdays">Weekdays</option>
          <option value="weekly">Weekly</option>
        </select>
        <button type="submit" className="icon-btn size-7" aria-label="Add reminder" data-testid="reminder-add"><Plus size={14} aria-hidden /></button>
      </form>
    </Tile>
  );
}

const RENDER: Record<WidgetKind, (c: Ctx) => ReactNode> = {
  clock: ClockW, worldclock: WorldClockW, weather: WeatherW, air: AirW, sun: SunW, todo: TodoW, note: NoteW,
  countdown: CountdownW, focus: FocusW, calculator: CalculatorW, progress: ProgressW, pcstats: PcStatsW,
  battery: BatteryW, ping: PingW, website: WebsiteW, currency: CurrencyW, uptime: UptimeW, reminders: RemindersW,
};

export function Widget(c: Ctx) {
  const R = RENDER[c.w.kind];
  return R ? <InstanceCtx.Provider value={c.w}><R {...c} /></InstanceCtx.Provider> : null;
}

export { WidgetsPanel } from "./WidgetsPanel";
