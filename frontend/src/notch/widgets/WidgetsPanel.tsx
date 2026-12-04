import { motion } from "framer-motion";
import { Check, GripVertical, Pencil, Plus, Settings2, X } from "lucide-react";
import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Bridge } from "../../bridge/bridge";
import type { AppState, WidgetInstance, WidgetKind } from "../../bridge/types";
import { useTicker } from "../../state/store";
import { ACCENTS, isShowing, SIZES, sizeOf, STYLES, toSize, withOptions, type WidgetSize } from "./layout";
import { OPTIONS } from "./options";
import { Widget, WIDGETS } from "./Widgets";

const ROW_PX = 96;
const GAP_PX = 8;

/**
 * The card's Widgets tab: the user's widgets on a 3-column grid.
 *
 * Edit (pencil, or hold a widget for half a second) makes the tiles wobble:
 *  - drag a tile to move it; drag its corner to resize it (snaps to the grid: 1–3 columns, 1–2 rows)
 *  - × removes it, the gear opens its settings: size, look, accent colour, title, when it shows, and
 *    the widget's own options (time zones, host, dates…)
 *  - + adds a widget
 * Every change is saved straight away.
 */
export function WidgetsPanel({ state, bridge, exclude }: { state: AppState; bridge: Bridge | null; exclude: Set<string> }) {
  useTicker(true, 60_000); // re-check "show between" windows each minute
  const [editing, setEditing] = useState(false);
  const [editorId, setEditorId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [order, setOrder] = useState<string[] | null>(null); // live order while dragging
  const [sizing, setSizing] = useState<{ id: string; size: WidgetSize } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number>(0);

  const all = state.config.widgets.items;
  const save = useCallback(
    (items: WidgetInstance[]) => {
      if (!bridge) return;
      void bridge.native.SetConfig(JSON.stringify({ ...state.config, widgets: { ...state.config.widgets, items } }));
    },
    [bridge, state.config],
  );

  const toggleEditing = (on: boolean) => {
    setEditing(on);
    if (!on) { setEditorId(null); setAdding(false); }
  };

  const ids = order ?? all.map((w) => w.id);
  const byId = new Map(all.map((w) => [w.id, w]));
  const items = ids
    .map((id) => byId.get(id))
    .filter((w): w is WidgetInstance => !!w && !exclude.has(`widget:${w.id}`) && (editing || isShowing(w)));

  // ---- drag to move ----
  const startMove = (e: ReactPointerEvent, id: string) => {
    if (!editing || (e.target as HTMLElement).closest("button, input, select, textarea, [data-resize]")) return;
    e.preventDefault();
    const start = all.map((w) => w.id);
    setOrder(start);
    let current = start;
    const move = (ev: PointerEvent) => {
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-widget-id]");
      const target = over?.dataset.widgetId;
      if (!target || target === id) return;
      const next = current.filter((x) => x !== id);
      const at = next.indexOf(target);
      const r = over!.getBoundingClientRect();
      next.splice(ev.clientX > r.left + r.width / 2 ? at + 1 : at, 0, id);
      if (next.join() !== current.join()) { current = next; setOrder(next); }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (current.join() !== start.join()) save(current.map((x) => byId.get(x)!).filter(Boolean));
      setOrder(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ---- drag the corner to resize ----
  const startResize = (e: ReactPointerEvent, w: WidgetInstance) => {
    e.preventDefault();
    e.stopPropagation();
    const grid = gridRef.current!.getBoundingClientRect();
    const colW = (grid.width - GAP_PX * 2) / 3;
    const { cols, rows } = sizeOf(w);
    const x0 = e.clientX, y0 = e.clientY;
    const w0 = cols * colW + (cols - 1) * GAP_PX, h0 = rows * ROW_PX + (rows - 1) * GAP_PX;
    let size = sizeOf(w).size;
    const move = (ev: PointerEvent) => {
      const c = Math.round((w0 + ev.clientX - x0 + GAP_PX) / (colW + GAP_PX));
      const r = Math.round((h0 + ev.clientY - y0 + GAP_PX) / (ROW_PX + GAP_PX));
      const next = toSize(c, r);
      if (next !== size) { size = next; setSizing({ id: w.id, size: next }); }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setSizing(null);
      if (size !== sizeOf(w).size) save(withOptions(all, w.id, { size }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const editor = editorId ? byId.get(editorId) : null;

  if (all.length === 0 && !editing) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="widgets-empty">
        <p className="text-md font-[var(--weight-medium)] text-ink-1">No widgets</p>
        <p className="max-w-[40ch] text-xs text-ink-2">Clocks, weather, a to-do list, timers and more.</p>
        <button className="pressable mt-1 flex h-8 items-center gap-1 rounded-control border-0 bg-surface-2 px-3 text-xs text-ink-0 hover:bg-hover" onClick={() => { toggleEditing(true); setAdding(true); }} data-testid="widgets-add-first">
          <Plus size={13} aria-hidden /> Add a widget
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col" data-testid="widgets-panel" data-editing={editing ? "" : undefined}>
      <div
        ref={gridRef}
        className={`grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto ${editing ? "px-2 pb-2 pt-2.5" : "pr-0.5"}`}
        style={{ gridAutoRows: `${ROW_PX}px`, gridAutoFlow: "row dense" }}
      >
        {items.map((w) => {
          const live = sizing?.id === w.id ? { ...w, options: { ...w.options, size: sizing.size } } : w;
          const { cols, rows } = sizeOf(live);
          return (
            <motion.div
              key={w.id}
              layout
              transition={{ type: "spring", stiffness: 520, damping: 40 }}
              className={`widget-cell relative min-h-0 ${editing ? "cursor-grab" : ""}`}
              style={{ gridColumn: `span ${cols}`, gridRow: `span ${rows}` }}
              data-widget-id={w.id}
              data-testid={`cell-${w.id}`}
              onPointerDown={(e) => {
                if (editing) return startMove(e, w.id);
                // Hold a widget to start editing, like a phone home screen.
                if ((e.target as HTMLElement).closest("button, input, select, textarea")) return;
                window.clearTimeout(holdTimer.current);
                holdTimer.current = window.setTimeout(() => toggleEditing(true), 550);
              }}
              onPointerUp={() => window.clearTimeout(holdTimer.current)}
              onPointerLeave={() => window.clearTimeout(holdTimer.current)}
            >
              <div className={`h-full ${editing ? "widget-wobble pointer-events-none" : ""}`}>
                <Widget state={state} bridge={bridge} w={live} />
              </div>
              {editing && (
                <>
                  <button
                    className="widget-chip absolute -left-1.5 -top-1.5"
                    aria-label={`Remove ${WIDGETS[w.kind].label}`}
                    onClick={() => save(all.filter((x) => x.id !== w.id))}
                    data-testid={`remove-${w.id}`}
                  >
                    <X size={11} aria-hidden />
                  </button>
                  <button
                    className="widget-chip absolute -right-1.5 -top-1.5"
                    aria-label={`${WIDGETS[w.kind].label} settings`}
                    onClick={() => { setAdding(false); setEditorId(w.id); }}
                    data-testid={`settings-${w.id}`}
                  >
                    <Settings2 size={11} aria-hidden />
                  </button>
                  <span
                    data-resize
                    role="slider"
                    aria-label={`Resize ${WIDGETS[w.kind].label}`}
                    aria-valuetext={SIZES.find((s) => s.value === sizeOf(live).size)?.label}
                    tabIndex={0}
                    className="widget-resize absolute -bottom-1 -right-1"
                    onPointerDown={(e) => startResize(e, w)}
                    onKeyDown={(e) => {
                      // Arrow keys resize too: left/right = columns, up/down = rows.
                      const { cols: c, rows: r } = sizeOf(w);
                      const next = e.key === "ArrowRight" ? toSize(c + 1, r) : e.key === "ArrowLeft" ? toSize(c - 1, r) : e.key === "ArrowDown" ? toSize(c, r + 1) : e.key === "ArrowUp" ? toSize(c, r - 1) : null;
                      if (next) { e.preventDefault(); save(withOptions(all, w.id, { size: next })); }
                    }}
                    data-testid={`resize-${w.id}`}
                  >
                    <GripVertical size={10} aria-hidden className="rotate-45" />
                  </span>
                </>
              )}
            </motion.div>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-end gap-1.5">
        {editing && (
          <button className="pressable flex h-7 items-center gap-1 rounded-control border-0 bg-surface-2 px-2.5 text-2xs text-ink-0 hover:bg-hover" onClick={() => { setEditorId(null); setAdding(true); }} data-testid="widgets-add">
            <Plus size={12} aria-hidden /> Add widget
          </button>
        )}
        <button
          className={`pressable flex h-7 items-center gap-1 rounded-control border-0 px-2.5 text-2xs ${editing ? "bg-accent text-[var(--ink-on-accent,#fff)]" : "bg-surface-2 text-ink-1 hover:bg-hover"}`}
          onClick={() => toggleEditing(!editing)}
          aria-pressed={editing}
          data-testid="widgets-edit"
        >
          {editing ? <><Check size={12} aria-hidden /> Done</> : <><Pencil size={12} aria-hidden /> Edit</>}
        </button>
      </div>

      {editor && <WidgetEditor w={editor} onChange={(patch) => save(withOptions(all, editor.id, patch))} onClose={() => setEditorId(null)} />}
      {adding && (
        <AddWidget
          onPick={(kind) => {
            const id = `w-${kind}-${Math.random().toString(36).slice(2, 7)}`;
            save([...all, { id, kind, options: {} }]);
            setAdding(false);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

const field = "h-7 w-full rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] px-2 text-xs text-ink-0 placeholder:text-ink-2";

function Sheet({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId: string }) {
  return (
    <motion.div
      className="widget-sheet absolute inset-0 z-10 flex flex-col overflow-hidden rounded-panel p-3"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 520, damping: 42 }}
      role="dialog"
      aria-label={title}
      data-testid={testId}
    >
      <header className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-[var(--weight-semibold)] text-ink-0">{title}</h3>
        <button className="icon-btn size-7" aria-label="Close" onClick={onClose} data-testid={`${testId}-close`}>
          <X size={13} aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">{children}</div>
    </motion.div>
  );
}

function Seg<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; testId?: string }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`pressable h-7 rounded-control border-0 px-2.5 text-2xs ${value === o.value ? "bg-accent-soft text-ink-0" : "bg-[var(--fill-hover)] text-ink-1 hover:text-ink-0"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-2 py-1">
      <span className="text-2xs text-ink-2">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** One widget's settings: everything stored in its options, saved as you change it. */
function WidgetEditor({ w, onChange, onClose }: { w: WidgetInstance; onChange: (patch: Record<string, string>) => void; onClose: () => void }) {
  const o = w.options;
  const meta = WIDGETS[w.kind];
  const scheduled = !!(o.from && o.to);
  return (
    <Sheet title={`${meta.label} settings`} onClose={onClose} testId="widget-editor">
      <Field label="Size">
        <Seg label="Size" value={sizeOf(w).size} options={SIZES} onChange={(v) => onChange({ size: v })} testId="editor-size" />
      </Field>
      <Field label="Look">
        <Seg label="Look" value={(o.style || "default") as (typeof STYLES)[number]["value"]} options={STYLES} onChange={(v) => onChange({ style: v })} testId="editor-style" />
      </Field>
      <Field label="Accent">
        <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Accent colour" data-testid="editor-accent">
          {ACCENTS.map((c) => (
            <button
              key={c || "none"}
              role="radio"
              aria-checked={(o.accent || "") === c}
              aria-label={c || "No accent"}
              onClick={() => onChange({ accent: c })}
              className={`size-5 rounded-full border-0 ${(o.accent || "") === c ? "ring-2 ring-ink-0 ring-offset-1 ring-offset-transparent" : "ring-1 ring-[var(--hairline-strong)]"}`}
              style={{ background: c || "conic-gradient(#888 0 25%, transparent 0 50%, #888 0 75%, transparent 0)" }}
            />
          ))}
          <input type="color" aria-label="Custom accent colour" value={o.accent || "#7dd3fc"} onChange={(e) => onChange({ accent: e.target.value })} className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0" />
        </div>
      </Field>
      <Field label="Background">
        <input type="range" min={0} max={100} step={5} value={Number(o.opacity || 100)} onChange={(e) => onChange({ opacity: e.target.value })} aria-label="Background strength" className="w-full" data-testid="editor-opacity" />
      </Field>
      <Field label="Title">
        <input className={field} value={o.title ?? ""} placeholder={meta.label} onChange={(e) => onChange({ title: e.target.value })} aria-label="Title" data-testid="editor-title" />
      </Field>
      <Field label="Heading">
        <Seg label="Heading" value={o.header === "off" ? "off" : "on"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => onChange({ header: v })} />
      </Field>
      <Field label="Show">
        <div className="flex flex-wrap items-center gap-1.5">
          <Seg
            label="When to show"
            value={scheduled ? "between" : "always"}
            options={[{ value: "always", label: "Always" }, { value: "between", label: "Between" }]}
            onChange={(v) => onChange(v === "always" ? { from: "", to: "" } : { from: o.from || "09:00", to: o.to || "17:00" })}
            testId="editor-schedule"
          />
          {scheduled && (
            <>
              <input type="time" className={`${field} num w-[88px]`} value={o.from} onChange={(e) => onChange({ from: e.target.value })} aria-label="Show from" data-testid="editor-from" />
              <span className="text-2xs text-ink-2">to</span>
              <input type="time" className={`${field} num w-[88px]`} value={o.to} onChange={(e) => onChange({ to: e.target.value })} aria-label="Show until" data-testid="editor-to" />
            </>
          )}
        </div>
      </Field>
      {(OPTIONS[w.kind] ?? []).map((f) => (
        <Field key={f.key} label={f.label}>
          {f.key === "seconds" ? (
            <Seg label={f.label} value={o.seconds === "on" ? "on" : "off"} options={[{ value: "off", label: "Off" }, { value: "on", label: "On" }]} onChange={(v) => onChange({ seconds: v })} />
          ) : (
            <input className={field} type={f.type ?? "text"} value={o[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => onChange({ [f.key]: e.target.value })} aria-label={f.label} data-testid={`editor-opt-${f.key}`} />
          )}
        </Field>
      ))}
    </Sheet>
  );
}

function AddWidget({ onPick, onClose }: { onPick: (k: WidgetKind) => void; onClose: () => void }) {
  return (
    <Sheet title="Add a widget" onClose={onClose} testId="widget-picker">
      <ul className="grid grid-cols-3 gap-1.5">
        {(Object.keys(WIDGETS) as WidgetKind[]).map((k) => {
          const { Icon, label, hint } = WIDGETS[k];
          return (
            <li key={k}>
              <button className="pressable flex w-full flex-col items-start gap-0.5 rounded-[var(--radius-row)] border-0 bg-[var(--fill-hover)] p-2 text-left hover:bg-hover" onClick={() => onPick(k)} data-testid={`pick-${k}`}>
                <span className="flex items-center gap-1.5 text-xs text-ink-0"><Icon size={12} aria-hidden />{label}</span>
                <span className="line-clamp-2 text-2xs text-ink-2">{hint}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
