import { useCallback, useRef, useState } from "react";
import type { TileModule } from "../bridge/types";
import { px } from "../lib/motion";

export interface DetachDragState {
  module: TileModule;
  x: number;
  y: number;
  outside: boolean;
}

/**
 * Drag a module's handle past the island's edge to pop it out into its own window.
 * Pointer capture keeps events flowing outside the window (the host keeps the notch interactive
 * while a button is held). On release outside → onDetach(module); the host spawns the tile at the cursor.
 */
export function useDetachDrag(getIsland: () => DOMRect | null, onDetach: (m: TileModule) => void) {
  const [drag, setDrag] = useState<DetachDragState | null>(null);
  const active = useRef<DetachDragState | null>(null);

  const outsideOf = useCallback(
    (x: number, y: number) => {
      const r = getIsland();
      if (!r) return false;
      const t = px("--detach-threshold") || 24;
      return x < r.left - t || x > r.right + t || y < r.top - t || y > r.bottom + t;
    },
    [getIsland],
  );

  const handleProps = useCallback(
    (module: TileModule) => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        active.current = { module, x: e.clientX, y: e.clientY, outside: false };
        setDrag(active.current);
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        if (!active.current) return;
        active.current = { module, x: e.clientX, y: e.clientY, outside: outsideOf(e.clientX, e.clientY) };
        setDrag(active.current);
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        const d = active.current;
        active.current = null;
        setDrag(null);
        if (d && outsideOf(e.clientX, e.clientY)) onDetach(module);
      },
      onPointerCancel: () => {
        active.current = null;
        setDrag(null);
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        // Keyboard alternative to dragging.
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onDetach(module);
        }
      },
    }),
    [onDetach, outsideOf],
  );

  return { drag, handleProps };
}
