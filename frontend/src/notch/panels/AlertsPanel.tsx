import { BellOff, Package, X } from "lucide-react";
import type { NativeApi, NotificationsState } from "../../bridge/types";
import { ago } from "../../lib/format";

export function AlertsPanel({ state, native }: { state: NotificationsState; native: NativeApi }) {
  if (state.access !== "ok") {
    const copy = {
      "needs-packaging": {
        title: "Notification mirroring needs packaging",
        body: "Windows only lets packaged (MSIX) apps read notifications. This copy of PulseNotch is a plain exe, so the panel stays off. Everything else works.",
      },
      denied: {
        title: "Notification access is off",
        body: "Turn it on in Settings › Privacy & security › Notifications, then reopen this panel.",
      },
      unsupported: {
        title: "Notification mirroring isn't available",
        body: "This version of Windows doesn't offer the notification listener API.",
      },
    }[state.access];
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="alerts-unavailable" data-access={state.access}>
        <Package size={22} className="text-ink-3" aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">{copy.title}</p>
        <p className="max-w-[46ch] text-xs text-ink-2">{copy.body}</p>
      </div>
    );
  }

  if (state.items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center" data-testid="alerts-empty">
        <BellOff size={22} className="text-ink-3" aria-hidden />
        <p className="text-md font-[var(--weight-medium)] text-ink-1">No notifications</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" data-testid="alerts-panel">
      <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-label="Notifications">
        {state.items.map((n) => (
          <li key={n.id} className="row group flex items-start gap-3 px-2 py-2" data-testid="alert-row">
            <div className="min-w-0 flex-1">
              <p className="flex justify-between gap-3 text-2xs text-ink-2">
                <span className="truncate">{n.app}</span>
                <span className="shrink-0 text-ink-3">{ago(n.time)}</span>
              </p>
              <p className="truncate text-sm font-[var(--weight-medium)] text-ink-0">{n.title}</p>
              <p className="line-clamp-2 text-xs text-ink-1">{n.body}</p>
            </div>
            <button className="icon-btn pressable shrink-0" aria-label={`Dismiss ${n.app} notification`} onClick={() => native.DismissNotification(n.id)} data-testid="alert-dismiss">
              <X size={15} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-end border-t border-hairline pt-2">
        <button className="pressable rounded-control border-0 bg-transparent px-3 py-1 text-xs text-ink-1 hover:bg-hover hover:text-ink-0" onClick={() => native.ClearNotifications()}>
          Clear all
        </button>
      </div>
    </div>
  );
}
