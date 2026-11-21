import { ChevronDown, ChevronUp, MapPin, Pin, Plus, X } from "lucide-react";
import { useState } from "react";
import type { Bridge } from "../bridge/bridge";
import type { AppState, Config, WidgetInstance, WidgetKind } from "../bridge/types";
import { WIDGETS } from "../notch/widgets/Widgets";
import { Row, Segmented } from "./Settings";

type Patch = <K extends keyof Config>(key: K, value: Partial<Config[K]>, debounce?: boolean) => void;
const field = "h-8 rounded-[var(--radius-row)] border border-hairline-strong bg-surface-2 px-2 text-xs text-ink-0";

/** Per-kind options, edited inline under each widget. */
const OPTIONS: Partial<Record<WidgetKind, { key: string; label: string; placeholder: string; type?: string }[]>> = {
  worldclock: [{ key: "zones", label: "Time zones", placeholder: "Europe/London, America/New_York, Asia/Tokyo" }],
  countdown: [
    { key: "title", label: "Name", placeholder: "Exams" },
    { key: "date", label: "Date", placeholder: "", type: "date" },
  ],
  ping: [{ key: "host", label: "Host", placeholder: "1.1.1.1" }],
  website: [{ key: "url", label: "Website", placeholder: "github.com" }],
  currency: [
    { key: "from", label: "From", placeholder: "USD" },
    { key: "to", label: "To (up to 3)", placeholder: "INR, EUR" },
  ],
};

type Place = { name: string; latitude: number; longitude: number; admin1?: string; country?: string };

export function WidgetSettings({ draft, state, bridge, patch }: { draft: Config; state: AppState; bridge: Bridge; patch: Patch }) {
  const items = draft.widgets.items;
  const [kind, setKind] = useState<WidgetKind>("worldclock");
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const setItems = (next: WidgetInstance[], debounce = false) => patch("widgets", { items: next }, debounce);
  const move = (i: number, by: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x);
    setItems(next);
  };
  const pinned = new Set(state.config.detachedTiles.map((t) => t.module));

  const search = async () => {
    if (!query.trim()) return;
    setSearchError(false);
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=5`);
      const j = (await r.json()) as { results?: Place[] };
      setPlaces(j.results ?? []);
    } catch {
      setSearchError(true);
      setPlaces(null);
    }
  };

  return (
    <>
      <ol className="flex flex-col gap-1 py-3" aria-label="Your widgets" data-testid="widget-list">
        {items.length === 0 && <li className="text-xs text-ink-2">No widgets yet. Add one below.</li>}
        {items.map((w, i) => {
          const meta = WIDGETS[w.kind];
          return (
            <li key={w.id} className="rounded-[var(--radius-row)] bg-surface-2 py-1 pl-3 pr-1">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-xs text-ink-0">
                  <meta.Icon size={13} className="text-ink-2" aria-hidden />
                  {meta.label}
                </span>
                <span className="flex items-center gap-0.5">
                  <button className="icon-btn size-7" aria-label={`Move ${meta.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={14} aria-hidden /></button>
                  <button className="icon-btn size-7" aria-label={`Move ${meta.label} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ChevronDown size={14} aria-hidden /></button>
                  <button
                    className="icon-btn size-7"
                    aria-label={pinned.has(`widget:${w.id}`) ? `${meta.label} is on the desktop` : `Pin ${meta.label} to the desktop`}
                    title={pinned.has(`widget:${w.id}`) ? "On the desktop" : "Pin to the desktop"}
                    disabled={pinned.has(`widget:${w.id}`)}
                    onClick={() => void bridge.native.DetachTile(`widget:${w.id}`)}
                  >
                    <Pin size={13} aria-hidden />
                  </button>
                  <button className="icon-btn size-7" aria-label={`Remove ${meta.label}`} onClick={() => setItems(items.filter((x) => x.id !== w.id))}><X size={14} aria-hidden /></button>
                </span>
              </div>
              {OPTIONS[w.kind] && (
                <div className="flex flex-wrap gap-2 pb-2 pt-1">
                  {OPTIONS[w.kind]!.map((o) => (
                    <label key={o.key} className="flex flex-col gap-1 text-2xs text-ink-2">
                      {o.label}
                      <input
                        type={o.type ?? "text"}
                        value={w.options[o.key] ?? ""}
                        placeholder={o.placeholder}
                        onChange={(e) => setItems(items.map((x) => (x.id === w.id ? { ...x, options: { ...x.options, [o.key]: e.target.value } } : x)), true)}
                        className={`${field} ${o.key === "zones" ? "w-80" : "w-36"}`}
                        data-testid={`widget-opt-${w.kind}-${o.key}`}
                      />
                    </label>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <Row title="Add a widget" hint={WIDGETS[kind].hint}>
        <span className="flex items-center gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value as WidgetKind)} className={field} aria-label="Widget to add" data-testid="widget-kind">
            {(Object.keys(WIDGETS) as WidgetKind[]).map((k) => <option key={k} value={k}>{WIDGETS[k].label}</option>)}
          </select>
          <button
            className="pressable flex h-8 items-center gap-1 rounded-control border-0 bg-accent px-3 text-xs text-accent-ink"
            onClick={() => setItems([...items, { id: `w-${kind}-${Math.random().toString(36).slice(2, 7)}`, kind, options: {} }])}
            data-testid="widget-add"
          >
            <Plus size={13} aria-hidden /> Add
          </button>
        </span>
      </Row>

      <div className="py-3">
        <p className="text-sm text-ink-0">Your place</p>
        <p className="mt-0.5 text-xs text-ink-2">
          {draft.widgets.locationName ? `Weather, air quality and sun times use ${draft.widgets.locationName}.` : "Weather, air quality and sun times need a town or city."}
          {" "}Looked up with Open-Meteo; nothing else leaves your PC.
        </p>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chennai" aria-label="Search for a place" className={`${field} w-56`} data-testid="place-search" />
          <button type="submit" className="pressable h-8 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover">Search</button>
        </form>
        {searchError && <p className="mt-2 text-xs text-danger">Couldn't reach the place search. Check your connection and try again.</p>}
        {places && (
          <ul className="mt-2 flex flex-col gap-1" data-testid="place-results">
            {places.length === 0 && <li className="text-xs text-ink-2">No places found.</li>}
            {places.map((p) => {
              const name = [p.name, p.admin1, p.country].filter(Boolean).join(", ");
              return (
                <li key={`${p.latitude},${p.longitude}`}>
                  <button
                    className="row flex w-full items-center gap-2 border-0 bg-transparent px-2 py-1.5 text-left text-xs text-ink-0"
                    onClick={() => {
                      patch("widgets", { locationName: name, latitude: p.latitude, longitude: p.longitude });
                      setPlaces(null);
                      setQuery("");
                    }}
                  >
                    <MapPin size={12} className="text-ink-2" aria-hidden /> {name}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Row title="Temperature">
        <Segmented label="Temperature" value={draft.widgets.tempUnit} options={[{ value: "c", label: "°C" }, { value: "f", label: "°F" }]} onChange={(v) => patch("widgets", { tempUnit: v })} />
      </Row>
      <Row title="Focus timer" hint="Minutes of work, then minutes of break.">
        <span className="flex items-center gap-2 text-xs text-ink-2">
          <input type="number" min={1} max={180} value={draft.widgets.focusMinutes} onChange={(e) => patch("widgets", { focusMinutes: Math.max(1, Math.min(180, Number(e.target.value) || 25)) }, true)} className={`num ${field} w-16 text-right`} aria-label="Focus minutes" />
          work
          <input type="number" min={1} max={60} value={draft.widgets.breakMinutes} onChange={(e) => patch("widgets", { breakMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)) }, true)} className={`num ${field} w-16 text-right`} aria-label="Break minutes" />
          break
        </span>
      </Row>
    </>
  );
}
