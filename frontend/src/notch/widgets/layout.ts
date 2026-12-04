import type { WidgetInstance, WidgetKind } from "../../bridge/types";

/**
 * Per-widget customisation, stored in the widget's free-form `options` (so the host needs no new fields):
 *   size      "1x1" | "2x1" | "3x1" | "1x2" | "2x2" | "3x2"   columns x rows on the 3-column grid
 *   style     "default" | "tinted" | "clear" | "solid"        the tile's background
 *   accent    "#rrggbb" or ""                                tints the icon, numbers and bars
 *   opacity   "0".."100"                                     background strength (default 100)
 *   title     custom heading ("" = the widget's own name)
 *   header    "off" hides the heading row
 *   from, to  "HH:MM" show the widget only in this window (e.g. weather 07:00–10:00); empty = always
 */
export type WidgetSize = "1x1" | "2x1" | "3x1" | "1x2" | "2x2" | "3x2";
export const SIZES: { value: WidgetSize; label: string }[] = [
  { value: "1x1", label: "Small" },
  { value: "2x1", label: "Wide" },
  { value: "3x1", label: "Full row" },
  { value: "1x2", label: "Tall" },
  { value: "2x2", label: "Large" },
  { value: "3x2", label: "Extra large" },
];
export const STYLES = [
  { value: "default", label: "Glass" },
  { value: "tinted", label: "Tinted" },
  { value: "clear", label: "Clear" },
  { value: "solid", label: "Solid" },
] as const;
export const ACCENTS = ["", "#7dd3fc", "#a78bfa", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#f87171", "#e5e7eb"];

/** Widgets that need two columns to be useful start wide. */
const WIDE_BY_DEFAULT: Partial<Record<WidgetKind, true>> = { worldclock: true, todo: true, note: true, reminders: true };

export function sizeOf(w: WidgetInstance): { cols: number; rows: number; size: WidgetSize } {
  const s = (w.options.size as WidgetSize) || (WIDE_BY_DEFAULT[w.kind] ? "2x1" : "1x1");
  const [c, r] = s.split("x").map(Number);
  return { cols: Math.min(3, Math.max(1, c || 1)), rows: Math.min(2, Math.max(1, r || 1)), size: s };
}

export function toSize(cols: number, rows: number): WidgetSize {
  return `${Math.min(3, Math.max(1, cols))}x${Math.min(2, Math.max(1, rows))}` as WidgetSize;
}

const minutes = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Is the widget scheduled to show now? A window may wrap past midnight (22:00–02:00). */
export function isShowing(w: WidgetInstance, now = new Date()): boolean {
  const from = minutes(w.options.from ?? ""), to = minutes(w.options.to ?? "");
  if (from === null || to === null || from === to) return true;
  const t = now.getHours() * 60 + now.getMinutes();
  return from < to ? t >= from && t < to : t >= from || t < to;
}

export function withOptions(items: WidgetInstance[], id: string, patch: Record<string, string>): WidgetInstance[] {
  return items.map((x) => (x.id === id ? { ...x, options: { ...x.options, ...patch } } : x));
}
