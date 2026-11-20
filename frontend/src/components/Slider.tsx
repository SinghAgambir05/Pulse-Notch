import { useRef, useState } from "react";

/** Horizontal level slider (0..1). Pointer drag + arrow keys; reports while dragging and on release. */
export function Slider({
  value,
  onChange,
  label,
  valueText,
  disabled,
  testId,
}: {
  value: number;
  onChange: (v: number, final: boolean) => void;
  label: string;
  valueText: string;
  disabled?: boolean;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const v = drag ?? value;
  const at = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      aria-valuetext={valueText}
      aria-disabled={disabled}
      data-testid={testId}
      className={`group relative flex h-6 items-center ${disabled ? "opacity-50" : ""}`}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const n = at(e.clientX);
        setDrag(n);
        onChange(n, false);
      }}
      onPointerMove={(e) => {
        if (drag === null) return;
        const n = at(e.clientX);
        setDrag(n);
        onChange(n, false);
      }}
      onPointerUp={(e) => {
        if (drag === null) return;
        onChange(at(e.clientX), true);
        setDrag(null);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const step = e.shiftKey ? 0.1 : 0.02;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(1, value + step), true);
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(0, value - step), true);
      }}
    >
      <div className="h-1.5 w-full overflow-hidden rounded-control bg-hairline-strong">
        <div className="h-full rounded-control bg-ink-0" style={{ width: `${v * 100}%` }} />
      </div>
      <div
        className="pointer-events-none absolute size-3.5 -translate-x-1/2 rounded-control bg-ink-0 shadow-[var(--shadow-pill)]"
        style={{ left: `${v * 100}%` }}
      />
    </div>
  );
}
