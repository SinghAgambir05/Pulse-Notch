import { MotionConfig } from "framer-motion";
import { useEffect } from "react";
import { isHosted } from "./bridge/bridge";
import { PREVIEW_DESKTOP } from "./bridge/previewDesktop";
import type { TileModule, View } from "./bridge/types";
import { Notch } from "./notch/Notch";
import { Settings } from "./settings/Settings";
import { Taskbar } from "./taskbar/Taskbar";
import { ClockView, TileView, WallpaperView } from "./views/DesktopViews";
import { startStore } from "./state/store";

const params = new URLSearchParams(location.search);
const view = ((): View => {
  const v = params.get("view");
  return v === "settings" || v === "taskbar" || v === "wallpaper" || v === "clock" || v === "tile" ? v : "notch";
})();
const tileModule = ((m) => (["media", "mic", "clipboard", "levels"].includes(m) || m.startsWith("widget:") ? m : "media"))(params.get("module") ?? "") as TileModule;

// Outside the host (dev/tests) there's no before-first-paint script; take ?material= so the first
// frame still uses the right material.
if (!isHosted() && !document.documentElement.dataset.material) {
  const m = params.get("material");
  document.documentElement.dataset.material = m === "acrylic" || m === "solid" ? m : "glass";
}

export function App() {
  useEffect(() => {
    document.documentElement.dataset.view = view;
    document.title = view === "settings" ? "PulseNotch Settings" : "PulseNotch";
    startStore(view);
  }, []);

  // reducedMotion="user": with the OS setting on, transforms drop and opacity fades remain.
  return (
    <MotionConfig reducedMotion="user">
      {view === "settings" ? (
        <Settings />
      ) : view === "taskbar" ? (
        <Taskbar />
      ) : view === "wallpaper" ? (
        <WallpaperView />
      ) : view === "clock" ? (
        <ClockView />
      ) : view === "tile" ? (
        <TileView module={tileModule} />
      ) : (
        <>
          {/* Outside the host there's no desktop behind the page; draw a stand-in so the glass reads. */}
          {!isHosted() && <div className="preview-desktop" aria-hidden style={{ backgroundImage: `url("${PREVIEW_DESKTOP}")` }} />}
          <Notch />
        </>
      )}
    </MotionConfig>
  );
}
