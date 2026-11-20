// LiquidGL glass for the notch, with an on-demand render loop.
//
// liquidGL normally renders every animation frame forever. For an always-on overlay that breaks
// "idle ≈ 0% CPU", so we hand it an external ticker (its syncWith() GSAP-ticker path, satisfied by
// a tiny shim) and only pump frames while something is actually changing: a morph, hover, or
// registered dynamic content. When nothing changes the last frame stays on screen.
import liquidGL from "liquid-gl";

type Tick = (time: number) => void;

const ticks = new Set<Tick>();
let rafId: number | null = null;
let liveUntil = 0;
let pinnedLive = 0;

function loop(t: number) {
  rafId = null;
  ticks.forEach((fn) => fn(t / 1000));
  if (pinnedLive > 0 || performance.now() < liveUntil) rafId = requestAnimationFrame(loop);
}

function ensureRunning() {
  if (rafId === null) rafId = requestAnimationFrame(loop);
}

/** Render frames for the next `ms` milliseconds (extends any running window). */
export function wakeGlass(ms = 600) {
  liveUntil = Math.max(liveUntil, performance.now() + ms);
  ensureRunning();
}

/** Keep rendering until the returned release function is called. */
export function holdGlass(): () => void {
  pinnedLive++;
  ensureRunning();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pinnedLive = Math.max(0, pinnedLive - 1);
    wakeGlass(120); // settle frame
  };
}

const tickerShim = {
  ticker: {
    add: (fn: Tick) => void ticks.add(fn),
    remove: (fn: Tick) => void ticks.delete(fn),
    lagSmoothing: () => {},
  },
};

// liquidGL polls window.scrollY in a perpetual rAF loop (to pause recapture while scrolling).
// The notch window can't scroll (overflow: hidden), so that loop only burns frames at idle.
// Verified by tests/notch.spec.ts "idle: no animation frames…".
function stopScrollWatch() {
  const r = (window as unknown as { __liquidGLRenderer__?: { _scrollRaf?: number } }).__liquidGLRenderer__;
  if (r?._scrollRaf != null) cancelAnimationFrame(r._scrollRaf);
}

let initialised = false;
let lenses: { destroy?: () => void }[] = [];

/** Only called when the Glass material is active: Acrylic and Solid never create a WebGL/WebGPU context. */
export function initGlass(opts: { target: string; snapshot?: string; dynamic?: string[] }): boolean {
  if (initialised) return true;
  try {
    // Clear glass over the real desktop: the host captures what's behind the notch into
    // .notch-backdrop (clipped to the island), and liquidGL refracts only that.
    const created = liquidGL({
      target: opts.target,
      snapshot: opts.snapshot ?? "body",
      resolution: 2.0,
      refraction: 0.018,
      aberration: 0.03,
      bevelDepth: 0.09,
      bevelWidth: 0.16,
      frost: 0,
      shadow: false, // depth comes from the token shadow, declared once
      specular: true,
      reveal: "none",
      tint: null, // tint is the adaptive dye on .notch-shell, which can change per backdrop
    });
    lenses = (Array.isArray(created) ? created : [created]) as { destroy?: () => void }[];
    for (const sel of opts.dynamic ?? []) liquidGL.registerDynamic(sel);
    liquidGL.syncWith({ gsap: tickerShim, ScrollTrigger: {}, lenis: false, locomotiveScroll: false });
    stopScrollWatch();
    setTimeout(stopScrollWatch, 1000);
    initialised = true;
    wakeGlass(800);
    return true;
  } catch (err) {
    console.warn("PulseNotch: liquidGL unavailable, using token glass", err);
    return false;
  }
}

/** Re-rasterise the snapshot (new desktop capture, or the backdrop clip changed). */
export async function refreshGlass(): Promise<void> {
  if (!initialised) return;
  const r = (window as unknown as { __liquidGLRenderer__?: { captureSnapshot?: () => Promise<void> | void } }).__liquidGLRenderer__;
  await Promise.resolve(r?.captureSnapshot?.());
  wakeGlass(200);
}

/** Switching away from Glass: tear the lens down so its canvas and GPU context go away. */
export function destroyGlass() {
  if (!initialised) return;
  for (const l of lenses) {
    try {
      l.destroy?.();
    } catch (err) {
      console.warn("PulseNotch: liquidGL destroy failed", err);
    }
  }
  lenses = [];
  // liquidGL destroys its renderer (and canvas) when the last lens goes; sweep anything left behind.
  // Never call getContext here: on a context-less canvas that would create one.
  document.querySelectorAll("canvas[data-liquid-ignore]").forEach((c) => c.remove());
  initialised = false;
}
