import { AppWindow, Bot, CheckCircle2, Download, Hand, Orbit, Sparkles, SquareTerminal, X } from "lucide-react";
import type { Alert, NativeApi } from "../bridge/types";
import { ago } from "../lib/format";

/** Source icon + tint. Generic glyphs, not product logos. */
export const ALERT_ICONS: Record<string, { Icon: typeof Bot; tint: string; label: string }> = {
  claude: { Icon: Sparkles, tint: "oklch(0.78 0.12 50)", label: "Claude" },
  codex: { Icon: Bot, tint: "oklch(0.8 0.08 160)", label: "Codex" },
  antigravity: { Icon: Orbit, tint: "oklch(0.78 0.12 250)", label: "Antigravity" },
  download: { Icon: Download, tint: "oklch(0.8 0.12 200)", label: "Download" },
  terminal: { Icon: SquareTerminal, tint: "oklch(0.85 0.03 255)", label: "Script" },
  app: { Icon: AppWindow, tint: "oklch(0.85 0.03 255)", label: "App" },
};
export const iconFor = (a: Alert) => ALERT_ICONS[a.icon] ?? ALERT_ICONS.app;

export function AlertBadge({ alert, size = 32 }: { alert: Alert; size?: number }) {
  const { Icon, tint } = iconFor(alert);
  const Mark = alert.kind === "needs-input" ? Hand : alert.kind === "done" ? CheckCircle2 : null;
  return (
    <span className="relative grid shrink-0 place-items-center rounded-[10px]" style={{ width: size, height: size, background: `color-mix(in oklch, ${tint} 22%, transparent)`, color: tint }}>
      <Icon size={size * 0.5} aria-hidden />
      {Mark && (
        <span className={`absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-control ${alert.kind === "needs-input" ? "bg-warn text-[var(--notch-bg)]" : "bg-ok text-[var(--notch-bg)]"}`}>
          <Mark size={10} aria-hidden />
        </span>
      )}
    </span>
  );
}

/** What slides out of the island: two lines for done/needs-input, a live line for progress. */
export function AlertStrip({ alert, native, onDone }: { alert: Alert; native: NativeApi; onDone: () => void }) {
  const run = () => {
    if (alert.action) void native.AlertRun(alert.id);
    onDone();
  };
  if (alert.kind === "progress") {
    const pct = Math.round((alert.progress ?? 0) * 100);
    return (
      <div className="flex size-full items-center gap-3 pl-3 pr-4" data-testid="alert-progress" role="status" aria-label={`${alert.title} ${pct}%`}>
        <AlertBadge alert={alert} size={26} />
        <span className="min-w-0 flex-1">
          <span className="flex justify-between gap-2 text-xs">
            <span className="truncate text-ink-0">{alert.title}</span>
            <span className="num shrink-0 text-ink-2">{pct}%</span>
          </span>
          <span className="mt-1 block h-1 overflow-hidden rounded-control bg-[var(--fill-track)]">
            <span className="block h-full rounded-control bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </span>
        </span>
      </div>
    );
  }
  return (
    <div className="flex size-full items-center gap-3 pl-3 pr-2" data-testid="agent-alert" data-kind={alert.kind}>
      <button className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-left" onClick={run} aria-label={`${alert.title}. ${alert.body}`}>
        <AlertBadge alert={alert} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-[var(--weight-semibold)] text-ink-0">{alert.title}</span>
          {alert.body && <span className="block truncate text-xs text-ink-2">{alert.body}</span>}
        </span>
      </button>
      {alert.kind === "needs-input" && alert.action && (
        <button className="pressable h-8 shrink-0 rounded-control border-0 bg-accent px-3 text-xs text-accent-ink" onClick={run} data-testid="alert-open">
          Open
        </button>
      )}
      <button className="icon-btn size-8 shrink-0" aria-label="Dismiss" onClick={onDone} data-testid="alert-dismiss">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/** Bell tab: everything that's happened, newest first. */
export function ActivityList({ alerts, native }: { alerts: Alert[]; native: NativeApi }) {
  return (
    <div className="flex h-full flex-col" data-testid="activity">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs text-ink-2">Activity</p>
        <button className="pressable h-7 rounded-control border-0 bg-transparent px-2 text-xs text-ink-1 hover:bg-hover" onClick={() => void native.AlertClear()}>
          Clear
        </button>
      </div>
      <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto">
        {alerts.map((a) => (
          <li key={a.id} className="row group flex items-center gap-3 px-1 py-1.5" data-testid="activity-item">
            <button className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-left" onClick={() => a.action && void native.AlertRun(a.id)} disabled={!a.action}>
              <AlertBadge alert={a} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-ink-0">{a.title}</span>
                {a.body && <span className="block truncate text-2xs text-ink-2">{a.body}</span>}
              </span>
            </button>
            <span className="num shrink-0 text-2xs text-ink-2">{ago(a.at)}</span>
            <button className="icon-btn size-6 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={`Clear ${a.title}`} onClick={() => void native.AlertDismiss(a.id)}>
              <X size={12} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
