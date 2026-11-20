import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";

/*
 * Phone trackpad, served by PulseNotch's LAN server at /t/{token}/ and talking to ./ws.
 * One finger: move. Tap: left click. Two-finger tap: right click. Two-finger drag: scroll.
 * Hold the Left button and drag with another finger to drag on the PC.
 * Messages: {t:"m",x,y} move · {t:"c",b:"l"|"r"} click · {t:"s",x,y} scroll · {t:"d",down} hold left.
 */

type Status = "connecting" | "connected" | "closed";
type Msg = { t: "m"; x: number; y: number } | { t: "c"; b: "l" | "r" } | { t: "s"; x: number; y: number } | { t: "d"; down: boolean };

const TAP_MS = 220;
const TAP_SLOP = 8;

function useSocket() {
  const [status, setStatus] = useState<Status>("connecting");
  const ws = useRef<WebSocket | null>(null);
  const connect = () => {
    const url = new URL("ws", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const s = new WebSocket(url);
    ws.current = s;
    setStatus("connecting");
    s.onopen = () => setStatus("connected");
    s.onclose = () => setStatus("closed");
    s.onerror = () => setStatus("closed");
  };
  useEffect(() => {
    connect();
    return () => ws.current?.close();
  }, []);
  const send = (m: Msg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
  };
  return { status, send, reconnect: connect };
}

function Trackpad() {
  const { status, send, reconnect } = useSocket();
  const pointers = useRef(new Map<number, { x: number; y: number; t0: number; ts: number; x0: number; y0: number }>());
  const pending = useRef({ mx: 0, my: 0, sx: 0, sy: 0 });
  const raf = useRef<number | null>(null);
  const maxTouches = useRef(0);
  const [holding, setHolding] = useState(false);

  // Batch deltas to one message per frame.
  const flush = () => {
    raf.current = null;
    const p = pending.current;
    if (p.mx || p.my) send({ t: "m", x: Math.round(p.mx * 10) / 10, y: Math.round(p.my * 10) / 10 });
    if (p.sx || p.sy) send({ t: "s", x: Math.round(p.sx), y: Math.round(p.sy) });
    pending.current = { mx: 0, my: 0, sx: 0, sy: 0 };
  };
  const queue = () => {
    if (raf.current === null) raf.current = requestAnimationFrame(flush);
  };

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), ts: e.timeStamp });
    maxTouches.current = Math.max(maxTouches.current, pointers.current.size);
  };
  const onMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const dt = Math.max(1, e.timeStamp - p.ts);
    p.ts = e.timeStamp;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.current.size >= 2) {
      // Two fingers: scroll (average of both fingers ≈ half each).
      pending.current.sx += dx / 2;
      pending.current.sy += dy / 2;
    } else {
      // Pointer acceleration: faster swipes travel further.
      const speed = Math.hypot(dx, dy) / Math.max(dt, 8); // px per ms
      const gain = 1.6 + Math.min(speed, 3) * 0.9;
      pending.current.mx += dx * gain;
      pending.current.my += dy * gain;
    }
    queue();
  };
  const onUp = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (!p) return;
    const quick = performance.now() - p.t0 < TAP_MS && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < TAP_SLOP;
    if (pointers.current.size === 0) {
      if (quick) send({ t: "c", b: maxTouches.current >= 2 ? "r" : "l" });
      maxTouches.current = 0;
    }
  };

  const label = status === "connected" ? "Connected to your PC" : status === "connecting" ? "Connecting…" : "Disconnected";

  return (
    <main className="flex h-dvh flex-col gap-3 bg-surface-0 p-3 text-ink-0" style={{ paddingTop: "max(12px, env(safe-area-inset-top))", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
      <header className="flex items-center justify-between px-1">
        <p className="text-sm">
          <span className={`mr-2 inline-block size-2 rounded-control ${status === "connected" ? "bg-ok" : status === "connecting" ? "bg-warn" : "bg-danger"}`} aria-hidden />
          <span data-testid="trackpad-status">{label}</span>
        </p>
        {status === "closed" && (
          <button className="pressable rounded-control border border-hairline-strong bg-transparent px-3 py-1 text-xs text-ink-0" onClick={reconnect}>
            Reconnect
          </button>
        )}
      </header>

      <div
        className="relative flex-1 touch-none select-none rounded-[var(--radius-card)] border border-hairline bg-surface-1"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="application"
        aria-label="Trackpad surface"
        data-testid="trackpad-surface"
      >
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-xs text-ink-3">Move with one finger. Tap to click. Scroll with two.</p>
      </div>

      <div className="grid h-16 grid-cols-2 gap-3">
        <button
          className={`pressable touch-none rounded-[var(--radius-panel)] border-0 text-sm ${holding ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-0"}`}
          onPointerDown={() => {
            setHolding(true);
            send({ t: "d", down: true });
          }}
          onPointerUp={() => {
            setHolding(false);
            send({ t: "d", down: false });
          }}
          onPointerCancel={() => {
            setHolding(false);
            send({ t: "d", down: false });
          }}
          data-testid="trackpad-left"
        >
          Left
        </button>
        <button className="pressable rounded-[var(--radius-panel)] border-0 bg-surface-2 text-sm text-ink-0" onClick={() => send({ t: "c", b: "r" })} data-testid="trackpad-right">
          Right
        </button>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Trackpad />
  </StrictMode>,
);
