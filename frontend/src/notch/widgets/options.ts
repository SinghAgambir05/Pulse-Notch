import type { WidgetKind } from "../../bridge/types";

/** What each kind of widget lets you set (shared by Settings › Widgets and the widget editor in the card). */
export const OPTIONS: Partial<Record<WidgetKind, { key: string; label: string; placeholder: string; type?: string }[]>> = {
  clock: [
    { key: "seconds", label: "Seconds (on/off)", placeholder: "off" },
    { key: "zone", label: "Time zone (blank = this PC)", placeholder: "Asia/Kolkata" },
  ],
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
