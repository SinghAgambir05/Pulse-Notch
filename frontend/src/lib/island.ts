import type { Config, Material, Theme } from "../bridge/types";

/** Theme presets. Each picks a material (how the island is drawn) and a palette (see index.css). */
export const THEMES: { id: Theme; label: string; material: Material; tone: "dark" | "light"; swatch: string }[] = [
  { id: "glass", label: "Liquid glass", material: "glass", tone: "dark", swatch: "linear-gradient(135deg, oklch(0.75 0.06 230 / 0.55), oklch(0.35 0.03 255 / 0.55))" },
  { id: "candy", label: "Candy glass", material: "glass", tone: "dark", swatch: "linear-gradient(135deg, oklch(0.72 0.17 340 / 0.75), oklch(0.62 0.17 290 / 0.75))" },
  { id: "acrylic", label: "Acrylic", material: "acrylic", tone: "dark", swatch: "linear-gradient(135deg, oklch(0.5 0.02 255 / 0.7), oklch(0.3 0.02 255 / 0.8))" },
  { id: "black", label: "Black", material: "solid", tone: "dark", swatch: "oklch(0.08 0 0)" },
  { id: "graphite", label: "Graphite", material: "solid", tone: "dark", swatch: "oklch(0.3 0.012 255)" },
  { id: "white", label: "Pure white", material: "solid", tone: "light", swatch: "oklch(0.985 0 0)" },
  { id: "rose", label: "Rosé", material: "solid", tone: "light", swatch: "oklch(0.88 0.06 10)" },
  { id: "lavender", label: "Lavender", material: "solid", tone: "light", swatch: "oklch(0.88 0.055 295)" },
  { id: "peach", label: "Peach", material: "solid", tone: "light", swatch: "oklch(0.9 0.065 55)" },
  { id: "sakura", label: "Sakura", material: "solid", tone: "light", swatch: "oklch(0.93 0.04 350)" },
];

export const themeInfo = (t: Theme) => THEMES.find((x) => x.id === t) ?? THEMES[0];

/** Corner presets: card, pill, rows/tiles, art. "Corners" mostly changes the tiles inside the card. */
export const CORNERS = {
  round: { card: 28, pill: 18, row: 12, art: 10, panel: 14 },
  soft: { card: 20, pill: 13, row: 8, art: 7, panel: 10 },
  square: { card: 12, pill: 8, row: 4, art: 4, panel: 5 },
} as const;

export type Corners = keyof typeof CORNERS;

/** Island sizes: closed pill and open card scale together. Compact is the original size. */
export const SIZES = {
  compact: { pillW: 196, pillH: 36, statusW: 260, cardW: 560, cardH: 288, art: 132 },
  regular: { pillW: 232, pillH: 40, statusW: 290, cardW: 620, cardH: 320, art: 150 },
  large: { pillW: 264, pillH: 44, statusW: 320, cardW: 680, cardH: 352, art: 168 },
} as const;

/**
 * Island geometry that depends on settings. In the "notch" shape the island is lifted above the screen
 * by its corner radius, so its top corners sit off-screen and it hangs flush from the top edge.
 */
export function islandMetrics(notch: Config["notch"]) {
  const c = CORNERS[notch.corners] ?? CORNERS.round;
  const lift = notch.shape === "notch" ? c.card : 0;
  return { corners: c, lift, top: notch.shape === "notch" ? -lift : notch.topOffset };
}

/** Writes theme, alignment, shape and corner variables onto <html>. Called before every config render. */
export function applyIslandStyle(config: Config) {
  const root = document.documentElement;
  const t = themeInfo(config.notch.theme);
  const m = islandMetrics(config.notch);
  root.dataset.theme = t.id;
  root.dataset.tone = t.tone;
  root.dataset.align = config.notch.position;
  root.dataset.shape = config.notch.shape;
  root.dataset.blur = config.notch.blur ?? "light";
  const z = SIZES[config.notch.size] ?? SIZES.regular;
  const set = (k: string, v: string) => root.style.setProperty(k, v);
  set("--notch-top", `${m.top}px`);
  set("--notch-lift", `${m.lift}px`);
  set("--radius-card", `${m.corners.card}px`);
  set("--radius-pill-collapsed", `${m.corners.pill}px`);
  set("--radius-row", `${m.corners.row}px`);
  set("--radius-art", `${m.corners.art}px`);
  set("--radius-panel", `${m.corners.panel}px`);
  set("--notch-w-collapsed", `${z.pillW}px`);
  set("--notch-h-collapsed", `${z.pillH}px`);
  set("--notch-w-status", `${z.statusW}px`);
  set("--notch-w-expanded", `${z.cardW}px`);
  set("--notch-h-expanded", `${z.cardH}px`);
  set("--media-art", `${z.art}px`);
  // Glass clarity: blur behind the open card and how strong the tint is. Both 0 = perfectly clear.
  set("--glass-tint", String((config.notch.glassTint ?? 100) / 100));
}

/** 12/24-hour clock: "system" follows the Windows time format the host reports. */
export function use24h(config: Config | undefined, systemIs24: boolean | undefined) {
  const f = config?.notch.clockFormat ?? "system";
  return f === "24" ? true : f === "12" ? false : systemIs24 ?? true;
}

export function formatTime(d: Date, h24: boolean) {
  return d.toLocaleTimeString(undefined, { hour: h24 ? "2-digit" : "numeric", minute: "2-digit", hour12: !h24 });
}

export function formatDate(d: Date) {
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
