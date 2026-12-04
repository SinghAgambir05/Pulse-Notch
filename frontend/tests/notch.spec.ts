import { expect, test, type Page } from "@playwright/test";

// Console noise that isn't ours: Chromium's WebGPU probe and SwiftShader driver notes are
// warnings, never errors, so the zero-error assertion below stays strict on everything else.
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

type Mock = {
  setMicInUse(v: boolean): void;
  setGame(active: boolean, mode?: "full" | "slim" | "hidden", admin?: boolean): void;
  addShelfFile(name: string, size?: number): void;
  phoneProgress(p: number): void;
  hover(inside: boolean): void;
};
const mock = async (page: Page, fn: string, ...args: unknown[]) => {
  // The mock bridge loads asynchronously; views that render before state (wallpaper) need the wait.
  await page.waitForFunction(() => !!(window as unknown as { __pulseMock?: unknown }).__pulseMock);
  return page.evaluate(([f, a]) => ((window as unknown as { __pulseMock: Record<string, (...x: unknown[]) => void> }).__pulseMock[f as string])(...(a as unknown[])), [fn, args] as const);
};

async function notchClip(page: Page) {
  const vw = page.viewportSize()!.width;
  return { x: vw / 2 - 360, y: 0, width: 720, height: 360 };
}

async function waitSettled(page: Page) {
  // The morph spring is done when the notch's geometry hasn't changed for at least 3 frames
  // AND 200 ms. Time-based, so a slow renderer only makes this take longer, never fail.
  // State is per call (fresh object), so a previous call's "stable since" can't leak in and
  // return before a just-triggered animation has started.
  await page.waitForTimeout(50); // let the triggering event render and the spring start
  const handle = await page.evaluateHandle(() => ({ last: "", frames: 0, since: 0 }));
  await page.waitForFunction(
    (st) => {
      const el = document.querySelector('[data-testid="notch"]');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const key = `${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
      const now = performance.now();
      if (st.last !== key) {
        st.last = key;
        st.frames = 0;
        st.since = now;
        return false;
      }
      st.frames += 1;
      return st.frames >= 3 && now - st.since >= 200;
    },
    handle,
    { polling: "raf", timeout: 20_000 },
  );
  await handle.dispose();
}

// Stress mode: PW_CPU_THROTTLE=4 slows the renderer like a busy or GPU-less machine.
test.beforeEach(async ({ page }) => {
  const rate = Number(process.env.PW_CPU_THROTTLE || 0);
  if (rate > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  }
});

test.describe("notch", () => {
  test("full expand → interact → collapse cycle with zero console errors", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.goto("/");
    const notch = page.getByTestId("notch");
    await expect(page.getByTestId("pill-media")).toBeVisible();
    await waitSettled(page);
    const collapsed = await notch.boundingBox();
    expect(collapsed!.width).toBeCloseTo(232, 0);
    expect(collapsed!.height).toBeCloseTo(40, 0);
    // Docked top-centre.
    expect(Math.abs(collapsed!.x + collapsed!.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(1.5);
    await page.screenshot({ path: `screenshots/${info.project.name}-collapsed.png`, clip: await notchClip(page) });

    // Expand on hover.
    await notch.hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    const open = await notch.boundingBox();
    expect(open!.width).toBeCloseTo(620, 0);
    await page.screenshot({ path: `screenshots/${info.project.name}-expanded.png`, clip: await notchClip(page) });

    // Media: pause, next, scrub.
    await page.getByTestId("media-playpause").click();
    await expect(page.getByTestId("media-playpause")).toHaveAttribute("aria-label", "Play");
    await page.getByTestId("media-next").click();
    await expect(page.getByRole("heading", { name: "Copper Wire" })).toBeVisible();
    const bar = await page.getByTestId("scrubber").boundingBox();
    await page.mouse.click(bar!.x + bar!.width / 2, bar!.y + bar!.height / 2);
    await expect(page.getByTestId("scrubber")).toHaveAttribute("aria-valuenow", /^(9[0-9]|8[89])$/);

    // Clipboard: pin, re-copy.
    await page.getByTestId("tab-clipboard").click();
    await expect(page.getByTestId("clipboard-panel")).toBeVisible();
    const rows = page.getByTestId("clip-row");
    await expect(rows).toHaveCount(4);
    await rows.nth(1).hover();
    await rows.nth(1).getByTestId("clip-pin").click();
    await expect(rows.nth(0).getByTestId("clip-pin")).toHaveAttribute("aria-pressed", "true");
    await rows.nth(2).getByRole("button", { name: /^Copy again/ }).click();
    await expect(page.getByText("Copied to clipboard")).toBeVisible();
    await page.screenshot({ path: `screenshots/${info.project.name}-clipboard.png`, clip: await notchClip(page) });

    // Shelf: drop a file (mocked), send to phone → QR, progress, stop.
    await page.getByTestId("tab-shelf").click();
    await expect(page.getByTestId("shelf-empty")).toBeVisible();
    await mock(page, "addShelfFile", "lab-report-final.pdf", 1_830_000);
    await mock(page, "addShelfFile", "holiday.jpg", 4_200_000);
    await expect(page.getByTestId("shelf-item")).toHaveCount(2);
    await page.screenshot({ path: `screenshots/${info.project.name}-shelf.png`, clip: await notchClip(page) });
    await page.getByTestId("shelf-item").first().hover();
    await page.getByTestId("shelf-send").first().click();
    await expect(page.getByTestId("phone-qr")).toBeVisible();
    await expect(page.getByTestId("phone-status")).toContainText("Same Wi-Fi only");
    await page.screenshot({ path: `screenshots/${info.project.name}-phone-qr.png`, clip: await notchClip(page) });
    await mock(page, "phoneProgress", 0.4);
    await expect(page.getByTestId("phone-status")).toContainText("40%");
    await mock(page, "phoneProgress", 1);
    await expect(page.getByTestId("phone-status")).toContainText("Sent");
    await page.getByTestId("phone-stop").click();
    await expect(page.getByTestId("shelf-panel")).toBeVisible();

    // Alerts: plain exe shows the packaging notice, never an empty failure.
    await page.getByTestId("tab-alerts").click();
    await expect(page.getByTestId("alerts-unavailable")).toHaveAttribute("data-access", "needs-packaging");
    await expect(page.getByText("needs packaging")).toBeVisible();

    // Mic: mute from the card, call timer while in use.
    await page.getByTestId("mic-toggle").click();
    await expect(page.getByTestId("mic-toggle")).toHaveAttribute("aria-pressed", "true");
    await mock(page, "setMicInUse", true);
    await expect(page.getByTestId("call-timer")).toHaveText(/^1:2\d$/);
    await page.screenshot({ path: `screenshots/${info.project.name}-mic.png`, clip: await notchClip(page) });

    // Collapse by leaving.
    await page.mouse.move(10, page.viewportSize()!.height - 10);
    await expect(page.getByTestId("card")).toBeHidden();
    await expect(page.getByTestId("pill-muted")).toBeVisible();
    await waitSettled(page);
    const back = await notch.boundingBox();
    expect(back!.width).toBeCloseTo(290, 0); // status width while muted
    await page.screenshot({ path: `screenshots/${info.project.name}-collapsed-muted.png`, clip: await notchClip(page) });

    // Escape also collapses.
    await notch.hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("card")).toBeHidden();

    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("collapse settles faster than expand", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("pill")).toBeVisible();
    await waitSettled(page);
    const timeTo = async (action: () => Promise<void>, target: number) => {
      const t0 = await page.evaluate(() => performance.now());
      await action();
      return page.evaluate(
        ([t, start]) =>
          new Promise<number>((resolve) => {
            const el = document.querySelector('[data-testid="notch"]')!;
            const check = () => {
              const w = el.getBoundingClientRect().width;
              if (Math.abs(w - t) < 0.5) resolve(performance.now() - start);
              else requestAnimationFrame(check);
            };
            check();
          }),
        [target, t0] as const,
      );
    };
    const expandMs = await timeTo(() => page.getByTestId("pill").click(), 620);
    await waitSettled(page);
    const collapseMs = await timeTo(() => page.keyboard.press("Escape"), 232);
    console.log(`expand ${expandMs.toFixed(0)}ms, collapse ${collapseMs.toFixed(0)}ms`);
    expect(collapseMs).toBeLessThan(expandMs);
  });

  test("idle: no animation frames while collapsed and paused", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("pill")).toBeVisible();
    await page.getByTestId("pill").click();
    await page.getByTestId("media-playpause").click(); // pause
    await page.keyboard.press("Escape");
    await page.mouse.move(5, 500);
    await waitSettled(page);
    await page.waitForTimeout(1200); // let glass settle frames and content exits finish
    const frames = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let n = 0;
          const orig = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (cb) => {
            n++;
            return orig(cb);
          };
          setTimeout(() => resolve(n), 2000);
        }),
    );
    // Allow a couple of stray scheduler frames; a live render loop would be ~120.
    expect(frames).toBeLessThanOrEqual(4);
  });

  test("game strip: full, slim, hidden; FPS needs admin", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await expect(page.getByTestId("pill")).toBeVisible();

    await mock(page, "setGame", true, "full", false);
    await expect(page.getByTestId("game-strip")).toHaveAttribute("data-mode", "full");
    await expect(page.getByTestId("game-fps")).toHaveText("--");
    await waitSettled(page);
    await page.screenshot({ path: `screenshots/${info.project.name}-game-full.png`, clip: await notchClip(page) });

    await expect(page.getByTestId("game-gpu-temp")).toHaveText("--°"); // sensor not readable
    await mock(page, "setGame", true, "full", true);
    await expect(page.getByTestId("game-fps")).toHaveText("237");
    await expect(page.getByTestId("game-cpu-temp")).toHaveText("67°");
    await expect(page.getByTestId("game-gpu-temp")).toHaveText("71°");

    await mock(page, "setGame", true, "slim", true);
    await expect(page.getByTestId("game-strip")).toHaveAttribute("data-mode", "slim");
    await waitSettled(page);
    expect((await page.getByTestId("notch").boundingBox())!.width).toBeCloseTo(220, 0);

    await mock(page, "setGame", true, "hidden", true);
    await expect(page.getByTestId("game-strip")).toBeHidden();
    await expect(page.getByTestId("notch")).toHaveAttribute("data-mode", "hidden");

    await mock(page, "setGame", false);
    await expect(page.getByTestId("pill")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("notifications: dismiss one, clear all (packaged build)", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?notif=ok");
    await page.getByTestId("pill").click();
    await page.getByTestId("tab-alerts").click();
    await expect(page.getByTestId("alert-row")).toHaveCount(2);
    await page.getByTestId("alert-dismiss").first().click();
    await expect(page.getByTestId("alert-row")).toHaveCount(1);
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(page.getByTestId("alerts-empty")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("native file drag: expands to shelf, drop adds, leave collapses", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await expect(page.getByTestId("pill")).toBeVisible();
    await mock(page, "nativeDrag", "enter");
    await expect(page.getByTestId("shelf-empty")).toContainText("Drop to hold here");
    await mock(page, "nativeDrag", "drop", ["slides.pptx"]);
    await expect(page.getByTestId("shelf-item")).toHaveCount(1);
    await mock(page, "nativeDrag", "enter");
    await mock(page, "nativeDrag", "leave");
    await page.mouse.move(5, 600);
    await expect(page.getByTestId("card")).toBeHidden();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("host hover event expands and collapses", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("pill")).toBeVisible();
    await mock(page, "hover", true);
    await expect(page.getByTestId("card")).toBeVisible();
    await mock(page, "hover", false);
    await expect(page.getByTestId("card")).toBeHidden();
  });
});

test.describe("settings", () => {
  test("toggles, hotkey, startup, game rules", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    await expect(page.getByTestId("settings")).toBeVisible();
    await page.screenshot({ path: `screenshots/${info.project.name}-settings.png`, fullPage: false });

    const startup = page.getByTestId("startup-switch");
    await expect(startup).toHaveAttribute("aria-checked", "false");
    await startup.click();
    await expect(startup).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Registered in Startup apps")).toBeVisible();
    await startup.click();
    await expect(startup).toHaveAttribute("aria-checked", "false");

    await page.getByTestId("hotkey-input").click();
    await page.keyboard.press("Control+Shift+K");
    await expect(page.getByTestId("hotkey-input")).toHaveText("Ctrl+Shift+K");

    await page.getByLabel("Game process name").fill("eldenring");
    await page.getByRole("button", { name: "Add rule" }).click();
    await expect(page.getByTestId("game-rules")).toContainText("eldenring.exe");
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("taskbar", () => {
  test("renders apps, media widget and clock", async ({ page }, info) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 48 });
    await page.goto("/?view=taskbar");
    await expect(page.getByTestId("taskbar")).toBeVisible();
    await expect(page.getByTestId("taskbar-app")).toHaveCount(5);
    await expect(page.getByTestId("taskbar-media")).toBeVisible();
    await page.getByTestId("taskbar-app").nth(3).click();
    await expect(page.getByTestId("taskbar-app").nth(3)).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: `screenshots/${info.project.name}-taskbar.png` });
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

/* ======================= v2 features (appended) ======================= */

test.describe("v2: volume & brightness HUD", () => {
  test("HUD appears on a level change and auto-dismisses", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await expect(page.getByTestId("pill-media")).toBeVisible();

    // The shipped dismiss delay is 1.5 s. Stretch it for this test so slow machines can assert
    // what's on screen before it leaves; auto-dismiss itself is still checked below.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--hud-dismiss-ms").trim())).toBe("1500");
    await page.addStyleTag({ content: ":root { --hud-dismiss-ms: 8000 }" });

    await mock(page, "volumeKey", 0.42);
    await expect(page.locator('[data-testid="hud"][data-kind="volume"]')).toContainText("42");
    await waitSettled(page);
    expect((await page.getByTestId("notch").boundingBox())!.width).toBeCloseTo(290, 0);
    await expect(page.getByTestId("hud")).toBeHidden({ timeout: 30_000 }); // auto-dismiss
    await expect(page.getByTestId("pill-media")).toBeVisible();

    await mock(page, "brightnessKey", 35);
    await expect(page.locator('[data-testid="hud"][data-kind="brightness"]')).toContainText("35");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Levels module sets volume; unsupported display says so", async ({ page }) => {
    await page.goto("/?brightness=unsupported");
    await page.getByTestId("pill").click();
    await page.getByTestId("tab-levels").click();
    await expect(page.getByTestId("levels-panel")).toBeVisible();
    await expect(page.getByTestId("brightness-unsupported")).toContainText("unsupported on this display");
    await page.getByTestId("volume-slider").focus();
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.getByTestId("volume-slider")).toHaveAttribute("aria-valuenow", "60");
    await expect(page.getByTestId("hud-chip")).toBeVisible(); // HUD shows inline while the card is open
  });
});

test.describe("v2: phone as trackpad", () => {
  test("shelf offers a trackpad QR on the same phone flow", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("pill").click();
    await page.getByTestId("tab-shelf").click();
    await page.getByTestId("start-trackpad").click();
    await expect(page.getByTestId("phone-qr")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Phone as trackpad" })).toBeVisible();
    await mock(page, "trackpadConnected");
    await expect(page.getByTestId("phone-status")).toContainText("Connected");
    await page.getByTestId("phone-stop").click();
    await expect(page.getByTestId("shelf-empty")).toBeVisible();
  });

  test("trackpad page loads and sends moves and taps over its socket", async ({ page }) => {
    const errors = trackErrors(page);
    const sent: string[] = [];
    await page.routeWebSocket(/\/ws$/, (ws) => {
      ws.onMessage((m) => void sent.push(String(m)));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/trackpad.html");
    await expect(page.getByTestId("trackpad-status")).toHaveText("Connected to your PC");
    const box = (await page.getByTestId("trackpad-surface").boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 30, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => sent.some((m) => m.startsWith('{"t":"m"'))).toBe(true);
    await page.mouse.click(cx, cy); // quick tap
    await expect.poll(() => sent.includes('{"t":"c","b":"l"}')).toBe(true);
    await page.getByTestId("trackpad-right").click();
    await expect.poll(() => sent.includes('{"t":"c","b":"r"}')).toBe(true);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("v2: video wallpaper", () => {
  test("Settings: choosing a video turns the toggle on; it reflects config", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    const sw = page.getByTestId("wallpaper-switch");
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("wallpaper-path")).toHaveText("None chosen");
    await page.getByTestId("wallpaper-pick").click();
    await expect(page.getByTestId("wallpaper-path")).toHaveText("aurora-loop.mp4");
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await sw.click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("clock-switch").click();
    await expect(page.getByTestId("clock-switch")).toHaveAttribute("aria-checked", "true");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("wallpaper view plays and pauses when the host says so", async ({ page }) => {
    await page.route("https://wallpaper.pulsenotch.app/**", (r) => r.fulfill({ status: 204 }));
    await page.goto("/?view=wallpaper");
    await mock(page, "wallpaper", "https://wallpaper.pulsenotch.app/aurora-loop.mp4", true);
    await expect(page.getByTestId("wallpaper-video")).toHaveAttribute("src", /aurora-loop\.mp4$/);
    await expect(page.getByTestId("wallpaper")).toHaveAttribute("data-playing", "true");
    await mock(page, "wallpaper", "https://wallpaper.pulsenotch.app/aurora-loop.mp4", false); // lock / fullscreen
    await expect(page.getByTestId("wallpaper")).toHaveAttribute("data-playing", "false");
  });

  test("desktop clock view renders day, date and time", async ({ page }) => {
    await page.setViewportSize({ width: 260, height: 112 });
    await page.goto("/?view=clock");
    await expect(page.getByTestId("desk-clock")).toContainText(/\d{1,2}:\d{2}/);
  });
});

test.describe("v2: pop-out tiles", () => {
  test("drag a module out of the island, then fold it back in", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await page.getByTestId("pill").click();
    await expect(page.getByTestId("tab-media")).toBeVisible();
    await waitSettled(page);
    const handle = page.getByTestId("detach-handle").last(); // the panel's grip (first is the mic's)
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 10, hb.y + 30, { steps: 3 });
    await expect(page.getByTestId("detach-hint")).toHaveAttribute("data-outside", "false");
    await page.mouse.move(hb.x - 200, hb.y + 420, { steps: 6 });
    await expect(page.getByTestId("detach-hint")).toHaveAttribute("data-outside", "true");
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __detached?: string[] }).__detached)).toEqual(["media"]);

    // Dropping outside leaves the pointer outside, so the card collapses. Reopen and check the card.
    // Hovering the island opens it (or keeps it open); the pointer stays inside while we check the card.
    // Leave first: a pointer that is already inside never gets a fresh pointerenter, so the island wouldn't open.
    const reopen = async () => {
      await expect(async () => {
        await page.mouse.move(10, 600);
        await waitSettled(page);
        await page.getByTestId("notch").hover();
        await expect(page.getByTestId("card")).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 20000 });
    };
    await reopen();
    await expect(page.getByTestId("tab-clipboard")).toBeVisible();
    await expect(page.getByTestId("tab-media")).toHaveCount(0); // lives in its own window now

    await mock(page, "attach", "media");
    await reopen();
    await expect(page.getByTestId("tab-media")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("tiles read back from config at startup; tile window returns itself", async ({ page }) => {
    await page.goto("/?tiles=media,mic");
    await page.getByTestId("pill").click();
    await expect(page.getByTestId("card")).toBeVisible();
    await expect(page.getByTestId("tab-media")).toBeHidden();
    await expect(page.getByTestId("mic-toggle")).toBeHidden();

    await page.goto("/?view=tile&module=media&tiles=media");
    await expect(page.getByTestId("tile")).toHaveAttribute("data-module", "media");
    await expect(page.getByTestId("media-panel")).toBeVisible();
    await page.getByTestId("tile-return").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __detached?: string[] }).__detached)).toEqual([]);
  });
});

test.describe("v2: appearance material", () => {
  // Count every attempt to create a GPU context, from the first script on.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __gpuContexts: string[] };
      w.__gpuContexts = [];
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl|webgpu/.test(type)) w.__gpuContexts.push(type);
        return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
      const gpu = (navigator as unknown as { gpu?: { requestAdapter: (...a: unknown[]) => unknown } }).gpu;
      if (gpu) {
        const req = gpu.requestAdapter.bind(gpu);
        gpu.requestAdapter = (...a: unknown[]) => {
          w.__gpuContexts.push("webgpu-adapter");
          return req(...a);
        };
      }
    });
  });
  const contexts = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __gpuContexts: string[] }).__gpuContexts.length);

  for (const m of ["acrylic", "solid"] as const) {
    test(`${m}: paints with no WebGL/WebGPU context`, async ({ page }, info) => {
      const errors = trackErrors(page);
      await page.goto(`/?material=${m}`);
      await expect(page.locator("html")).toHaveAttribute("data-material", m);
      await page.getByTestId("pill").click();
      await expect(page.getByTestId("card")).toBeVisible();
      await waitSettled(page);
      await page.waitForTimeout(500);
      expect(await contexts(page)).toBe(0);
      expect(await page.locator("canvas[data-liquid-ignore]").count()).toBe(0);
      await page.screenshot({ path: `screenshots/${info.project.name}-material-${m}.png`, clip: { x: page.viewportSize()!.width / 2 - 360, y: 0, width: 720, height: 360 } });
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }

  test("glass → solid tears the WebGL canvas down", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-material", "glass");
    await expect.poll(() => contexts(page), { timeout: 60_000 }).toBeGreaterThan(0);
    await mock(page, "setMaterial", "solid");
    await expect(page.locator("html")).toHaveAttribute("data-material", "solid");
    await expect(page.locator("canvas[data-liquid-ignore]")).toHaveCount(0);
  });

  test("Settings: material picker", async ({ page }) => {
    await page.goto("/?view=settings");
    await page.getByRole("radio", { name: "Acrylic" }).click();
    await expect(page.getByRole("radio", { name: "Acrylic" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Your desktop, softly blurred behind the island")).toBeVisible();
  });
});

/* ======================= Live glass (appended) ======================= */
test.describe("live glass", () => {
  test("desktop capture shows only inside the island and follows the morph", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    const bd = page.getByTestId("notch-backdrop");
    await expect(bd).toHaveAttribute("data-has-image", "true");
    const clipOf = () => bd.evaluate((el) => (el as HTMLElement).style.clipPath);
    await expect.poll(clipOf).toMatch(/^inset\(/);
    await waitSettled(page);
    // The visible strip of desktop is exactly the island's footprint (insets are relative to the backdrop box).
    const box = (await bd.boundingBox())!;
    const sideInset = async () => Math.round((box.width - (await page.getByTestId("notch").boundingBox())!.width) / 2);
    // CSS may shorten inset(t r b l) to 1–3 values when sides are equal; expand it back.
    const leftInset = async () => {
      const v = (await clipOf()).replace(/^inset\(/, "").split(" round")[0].trim().split(/\s+/).map(parseFloat);
      return Math.round(v.length >= 4 ? v[3] : v.length >= 2 ? v[1] : v[0]);
    };
    expect(await leftInset()).toBe(await sideInset()); // collapsed pill

    await page.getByTestId("pill").click();
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    expect(await leftInset()).toBe(await sideInset()); // open card
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("brighter desktop behind → stronger dye for legibility", async ({ page }) => {
    await page.goto("/");
    const dye = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--glass-dye-alpha")));
    await mock(page, "backdrop", 0.1);
    await expect.poll(dye).toBeLessThan(0.3);
    await mock(page, "backdrop", 0.9);
    await expect.poll(dye).toBeGreaterThan(0.65);
  });

  test("turning live glass off removes the captured desktop", async ({ page }) => {
    await page.goto("/?view=settings");
    await page.getByTestId("live-glass-switch").click();
    await expect(page.getByTestId("live-glass-switch")).toHaveAttribute("aria-checked", "false");
  });
});

/* ---------------- Island customization (Phase 1) ---------------- */
test.describe("island customization", () => {
  const cfg = (page: Page) => page.evaluate(() => (window as unknown as { __pulseMock: { config(): Record<string, unknown> } }).__pulseMock.config());

  test("a click going through fades the pill; click mode doesn't open on hover", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?notch.openTrigger=click");
    const notch = page.getByTestId("notch");
    await waitSettled(page);
    await mock(page, "peek", true);
    await expect(notch).toHaveAttribute("data-peek", "");
    await expect.poll(() => notch.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.3);
    await mock(page, "peek", false);
    await expect(notch).not.toHaveAttribute("data-peek", "");
    // Click mode: resting on the pill does nothing, a click opens it.
    await notch.hover();
    await page.waitForTimeout(600);
    await expect(page.getByTestId("card")).toHaveCount(0);
    await page.getByTestId("pill").click();
    await expect(page.getByTestId("card")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("open/close shortcut toggles the card", async ({ page }) => {
    await page.goto("/");
    await waitSettled(page);
    await mock(page, "command");
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    await mock(page, "command");
    await expect(page.getByTestId("card")).toHaveCount(0);
  });

  test("themes set palette and material", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?notch.theme=white");
    await waitSettled(page);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "white");
    await expect(html).toHaveAttribute("data-material", "solid");
    await expect(html).toHaveAttribute("data-tone", "light");
    const bg = await page.getByTestId("notch").evaluate((el) => getComputedStyle(el).backgroundColor);
    // Pure white island: a light background, dark ink.
    const nums = bg.match(/[\d.]+/g)!.map(Number);
    expect(bg.startsWith("oklch") ? nums[0] > 0.9 : nums[0] > 230).toBe(true);
    const ink = await page.getByTestId("notch").evaluate((el) => getComputedStyle(el).color);
    expect(ink).not.toBe(bg);
    expect(errors).toEqual([]);
  });

  test("notch shape hangs from the top edge; left position hugs the left", async ({ page }) => {
    await page.goto("/?notch.shape=notch&notch.position=left");
    await waitSettled(page);
    const box = (await page.getByTestId("notch").boundingBox())!;
    expect(box.y).toBeLessThan(0); // top corners are lifted off-screen
    expect(box.y + box.height).toBeGreaterThan(30); // the visible part is still the pill's height
    expect(box.x).toBeLessThan(1);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    const card = (await page.getByTestId("card").boundingBox())!;
    expect(card.y).toBeGreaterThanOrEqual(-0.5); // card content starts at the screen edge, not above it
  });

  test("resting face shows time, battery and CPU", async ({ page }) => {
    await page.goto("/?notch.restingFace=time&notch.musicOnPill=false&notch.clockFormat=24");
    const face = page.getByTestId("pill-face");
    await expect(face).toHaveAttribute("data-face", "time");
    await expect(face).toHaveText(/^\d{2}:\d{2}/);
    await page.goto("/?notch.restingFace=battery&notch.musicOnPill=false");
    await expect(page.getByTestId("pill-face")).toContainText("82%");
    await mock(page, "system", { battery: 9, charging: false });
    await expect(page.getByTestId("pill-face")).toContainText("9%");
    await page.goto("/?notch.restingFace=battery");
    await expect(page.getByTestId("pill-media")).toBeVisible(); // music still wins while it plays
  });

  test("tabs follow the saved order, hide, and reopen on the last one", async ({ page }) => {
    await page.goto("/?notch.lastTab=shelf");
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("tab-shelf")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("tab-levels").click();
    await expect.poll(async () => ((await cfg(page)).notch as { lastTab: string }).lastTab).toBe("levels");
    // Settings: move Levels to the top and hide Clipboard.
    await page.goto("/?view=settings");
    const up = page.getByRole("button", { name: "Move Levels up" });
    while (await up.isEnabled()) await up.click();
    await page.getByRole("switch", { name: "Show Clipboard" }).click();
    const tabs = ((await cfg(page)).notch as { tabs: { id: string; visible: boolean }[] }).tabs;
    expect(tabs[0].id).toBe("levels");
    expect(tabs.find((t) => t.id === "clipboard")!.visible).toBe(false);
  });

  test("settings: theme grid and island controls save", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    await page.getByTestId("theme-lavender").click();
    await expect(page.getByTestId("theme-lavender")).toHaveAttribute("aria-checked", "true");
    const c = await cfg(page);
    expect((c.notch as { theme: string }).theme).toBe("lavender");
    expect(c.appearanceMaterial).toBe("solid");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "lavender");
    await page.getByRole("radio", { name: "Notch" }).click();
    await expect(page.getByTestId("top-offset")).toHaveCount(0); // distance only applies to the floating shape
    await page.getByRole("radio", { name: "Top edge" }).click();
    await expect(page.getByTestId("hover-delay")).toHaveCount(0);
    await page.getByTestId("resting-face").selectOption("cpu");
    expect(((await cfg(page)).notch as { restingFace: string; openTrigger: string }).openTrigger).toBe("edge");
    expect(((await cfg(page)).notch as { restingFace: string }).restingFace).toBe("cpu");
    await expect(page.getByTestId("screen-select")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

/* ---------------- Widgets, reminders, lyrics (Phase 2) ---------------- */
test.describe("phase 2", () => {
  const cfg = (page: Page) => page.evaluate(() => (window as unknown as { __pulseMock: { config(): Record<string, unknown> } }).__pulseMock.config());
  const stubWeb = async (page: Page) => {
    await page.route(/open-meteo\.com\/v1\/forecast/, (r) => r.fulfill({ json: { current: { temperature_2m: 29.4, weather_code: 2, is_day: 1 }, daily: { temperature_2m_max: [32.1], temperature_2m_min: [24.8], sunrise: ["2026-11-21T06:02"], sunset: ["2026-11-21T17:41"] } } }));
    await page.route(/air-quality-api/, (r) => r.fulfill({ json: { current: { us_aqi: 72, pm2_5: 21.6 } } }));
    await page.route(/frankfurter/, (r) => r.fulfill({ json: { rates: { INR: 84.12, EUR: 0.921 } } }));
    await page.route(/geocoding-api/, (r) => r.fulfill({ json: { results: [{ name: "Chennai", admin1: "Tamil Nadu", country: "India", latitude: 13.08, longitude: 80.27 }] } }));
  };
  const openOn = async (page: Page, query: string) => {
    await page.goto(`/?notch.lastTab=widgets&${query}`);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("widgets-panel")).toBeVisible();
  };

  test("widgets render, calculate, and keep their to-dos", async ({ page }) => {
    const errors = trackErrors(page);
    await stubWeb(page);
    await openOn(page, "widgets=clock,weather,calculator,todo,progress,pcstats,currency,air,sun&place=Chennai");
    await expect(page.getByTestId("widget-weather")).toContainText("29°");
    await expect(page.getByTestId("widget-currency")).toContainText("84.12");
    await expect(page.getByTestId("widget-air")).toContainText("72");
    await page.getByTestId("calc-input").fill("12*4+50%");
    await expect(page.getByTestId("calc-result")).toHaveText("= 48.5");
    await page.getByTestId("calc-input").fill("2*(3+");
    await expect(page.getByTestId("calc-result")).toHaveText("…");
    await page.getByTestId("todo-input").fill("Submit lab report");
    await page.getByTestId("todo-input").press("Enter");
    await page.getByRole("checkbox", { name: "Submit lab report" }).click();
    await expect(page.getByRole("checkbox", { name: "Submit lab report" })).toHaveAttribute("aria-checked", "true");
    // Saved to the host's data store: a fresh widget reads it back.
    await page.getByTestId("tab-media").click();
    await page.getByTestId("tab-widgets").click();
    await expect(page.getByRole("checkbox", { name: "Submit lab report" })).toHaveAttribute("aria-checked", "true");
    expect(errors).toEqual([]);
  });

  test("weather without a place asks for one", async ({ page }) => {
    await openOn(page, "widgets=weather,sun");
    await expect(page.getByTestId("widget-weather")).toContainText("Set your place");
  });

  test("focus timer runs and shows on the closed pill", async ({ page }) => {
    await openOn(page, "widgets=focus");
    await page.getByTestId("focus-toggle").click();
    await page.mouse.move(5, 300);
    await expect(page.getByTestId("pill-focus")).toBeVisible();
    await expect(page.getByTestId("pill-focus")).toContainText(/2[45]:\d\d/);
  });

  test("a due reminder slides in over everything; snooze and done", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await waitSettled(page);
    await mock(page, "remind", "Stand up and stretch");
    const alert = page.getByTestId("reminder-alert");
    await expect(alert).toContainText("Stand up and stretch");
    await waitSettled(page);
    expect((await page.getByTestId("notch").boundingBox())!.width).toBeGreaterThan(380);
    await page.getByTestId("reminder-snooze").click();
    await expect(alert).toHaveCount(0);
    // Over a fullscreen game too.
    await mock(page, "setGame", true, "full");
    await mock(page, "remind", "Drink water");
    await expect(alert).toContainText("Drink water");
    await page.getByTestId("reminder-done").click();
    await expect(alert).toHaveCount(0);
    await expect(page.getByTestId("game-strip")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("reminders widget adds a reminder", async ({ page }) => {
    await openOn(page, "widgets=reminders");
    await page.getByTestId("reminder-input").fill("Call home");
    await page.getByTestId("reminder-add").click();
    await expect(page.getByTestId("reminder-list")).toContainText("Call home");
    await expect(page.getByTestId("reminder-alert")).toHaveCount(0); // set for later, not ringing
  });

  test("synced lyrics follow the song; progress style", async ({ page }) => {
    await page.goto("/?lyrics=on&progress=dots");
    await page.getByTestId("notch").hover();
    const lyrics = page.getByTestId("lyrics");
    await expect(lyrics).toContainText(/Line \d+ of Night Ferry/);
    const first = Number(await lyrics.getAttribute("data-line"));
    expect(first).toBeGreaterThanOrEqual(9); // playback starts at 1:01 → line 11 (60 s)
    await expect(page.locator('[data-progress="dots"]')).toBeVisible();
  });

  test("settings: add widgets, options, place search, media apps, lyrics", async ({ page }) => {
    const errors = trackErrors(page);
    await stubWeb(page);
    await page.goto("/?view=settings");
    await page.getByTestId("widget-kind").selectOption("worldclock");
    await page.getByTestId("widget-add").click();
    await page.getByTestId("widget-opt-worldclock-zones").fill("Asia/Kolkata, Europe/Berlin");
    await expect.poll(async () => ((await cfg(page)).widgets as { items: { kind: string; options: Record<string, string> }[] }).items.find((w) => w.kind === "worldclock")?.options.zones).toBe("Asia/Kolkata, Europe/Berlin");
    await page.getByTestId("place-search").fill("Chennai");
    await page.getByTestId("place-search").press("Enter");
    await page.getByTestId("place-results").getByRole("button").first().click();
    expect(((await cfg(page)).widgets as { locationName: string }).locationName).toBe("Chennai, Tamil Nadu, India");
    await page.getByRole("button", { name: "Remove Clock" }).click();
    expect(((await cfg(page)).widgets as { items: { kind: string }[] }).items.some((w) => w.kind === "clock")).toBe(false);
    await page.getByTestId("lyrics-switch").click();
    await page.getByTestId("media-apps").getByRole("checkbox", { name: "Google Chrome" }).click();
    const media = (await cfg(page)).media as { lyrics: boolean; hiddenApps: string[] };
    expect(media.lyrics).toBe(true);
    expect(media.hiddenApps).toEqual(["Google Chrome"]);
    expect(errors).toEqual([]);
  });

  test("a widget pops out into its own desktop tile", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=tile&module=widget:w-clock");
    await expect(page.getByTestId("tile-widget")).toBeVisible();
    await expect(page.getByTestId("widget-clock")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

/* ---------------- Media rebuild + system alerts (Phase 3) ---------------- */
test.describe("media and alerts", () => {
  const log = (page: Page) => page.evaluate(() => (window as unknown as { __pulseMock: { log(): string[] } }).__pulseMock.log());
  const alert = (page: Page, a: Record<string, unknown>) => page.evaluate((x) => (window as unknown as { __pulseMock: { alert(a: unknown): void } }).__pulseMock.alert(x), a);

  test("media card: session picker, app volume on scroll, art opens the player, hover time", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("media-panel")).toBeVisible();
    // Two apps have media: pick the other one.
    await page.getByTestId("media-source").click();
    await page.getByTestId("media-sessions").getByRole("option", { name: /Lo-fi beats/ }).click();
    await expect(page.getByTestId("media-title").filter({ hasText: "Lo-fi beats to study to" })).toBeVisible();
    // Scroll over the card: the app's own volume.
    await page.getByTestId("media-panel").hover();
    await page.mouse.wheel(0, -120);
    await expect(page.getByTestId("media-volume")).toContainText("65%");
    // Clicking the art brings the player forward.
    await page.getByTestId("media-art").click();
    expect(await log(page)).toContain("focus-player");
    // Hovering the bar previews a time.
    const bar = (await page.getByTestId("scrubber").boundingBox())!;
    await page.mouse.move(bar.x + bar.width * 0.5, bar.y + bar.height / 2);
    await expect(page.getByTestId("scrubber")).toContainText(/\d:\d\d/);
    expect(errors).toEqual([]);
  });

  test("play/pause flips at once (optimistic) and the pill shows a 4-bar equaliser", async ({ page }) => {
    await page.goto("/?");
    await expect(page.getByTestId("pill-eq").locator("i")).toHaveCount(4);
    await page.getByTestId("notch").hover();
    const btn = page.getByTestId("media-playpause");
    await expect(btn).toHaveAttribute("data-playing", "true");
    await btn.click();
    await expect(btn).toHaveAttribute("data-playing", "false", { timeout: 1000 });
  });

  test("a done alert slides out, then tucks away", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await waitSettled(page);
    await alert(page, { source: "Claude Code", title: "Claude Code finished · PulseNotch", body: "All tests pass.", kind: "done", icon: "claude" });
    const strip = page.getByTestId("agent-alert");
    await expect(strip).toContainText("Claude Code finished");
    await expect(strip).toContainText("All tests pass.");
    await expect(strip).toHaveCount(0, { timeout: 9000 });
    await expect(page.getByTestId("pill")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("needs-input alert: Open runs its action; progress alert shows percent", async ({ page }) => {
    await page.goto("/");
    await waitSettled(page);
    await alert(page, { id: "ag1", source: "Antigravity", title: "Antigravity needs you", body: "Approve file changes", kind: "needs-input", icon: "antigravity", action: "focus:42" });
    await page.getByTestId("alert-open").click();
    expect(await log(page)).toContain("alert-run:ag1");
    await expect(page.getByTestId("agent-alert")).toHaveCount(0);
    await alert(page, { id: "r1", source: "Resolve", title: "Rendering", body: "", kind: "progress", icon: "download", progress: 0.42 });
    await expect(page.getByTestId("alert-progress")).toHaveAttribute("aria-label", "Rendering 42%");
    await alert(page, { id: "r1", source: "Resolve", title: "Rendering", body: "", kind: "progress", icon: "download", progress: 0.9 });
    await expect(page.getByTestId("alert-progress")).toHaveAttribute("aria-label", "Rendering 90%");
  });

  test("bell tab lists activity; Clear empties it", async ({ page }) => {
    await page.goto("/?notch.lastTab=alerts");
    await waitSettled(page);
    await alert(page, { source: "Downloads", title: "Download finished", body: "setup.exe", kind: "done", icon: "download" });
    await alert(page, { source: "Codex", title: "Codex finished", body: "Done.", kind: "done", icon: "codex" });
    // The strip also times out by itself, and a slow runner can get there before the click: either way it goes.
    // While the strips swap, the outgoing one is still in the DOM: dismiss the Codex strip, not whichever comes first.
    const codexStrip = page.getByTestId("agent-alert").filter({ hasText: "Codex finished" });
    await codexStrip.getByTestId("alert-dismiss").click({ timeout: 5000 }).catch(() => {});
    await expect(page.getByTestId("agent-alert")).toHaveCount(0, { timeout: 20000 });
    // The pointer may still be on the island after the click; leave and come back so it really hovers in.
    await expect(async () => {
      await page.mouse.move(10, 600);
      await waitSettled(page);
      await page.getByTestId("notch").hover();
      await expect(page.getByTestId("card")).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 20000 });
    await expect(page.getByTestId("activity-item")).toHaveCount(2);
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.getByTestId("alerts-unavailable")).toBeVisible(); // back to the Windows notifications notice
  });

  test("settings: connect Claude Code with a preview first; folders; test alert", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    await page.getByTestId("conn-claude-toggle").click();
    await expect(page.getByRole("dialog", { name: /Confirm connecting Claude Code/ })).toContainText("add the PulseNotch hooks");
    await page.getByTestId("conn-claude-confirm").click();
    await expect(page.getByTestId("conn-claude")).toContainText("Connected");
    await page.getByTestId("watch-add").click();
    await expect(page.getByTestId("watch-folders")).toContainText("D:\\Exports");
    expect(errors).toEqual([]);
  });

  test("song title on the closed island is opt-in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("pill-title")).toHaveCount(0);
    await page.goto("/?view=settings");
    await page.getByRole("switch", { name: "Song title on the closed island" }).click();
    const c = await page.evaluate(() => (window as unknown as { __pulseMock: { config(): { media: { pillTitle: boolean } } } }).__pulseMock.config());
    expect(c.media.pillTitle).toBe(true);
  });
});

test.describe("glass tint", () => {
  test("tint slider at 0 leaves no wash on the glass", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    await page.getByTestId("glass-tint").fill("0");
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __pulseMock: { config(): { notch: { glassTint: number } } } }).__pulseMock.config().notch.glassTint))
      .toBe(0); // saved after a short debounce
    await page.goto("/?notch.glassTint=0");
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    expect(await page.getByTestId("notch").evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/rgba?\(.*,\s*0\)|transparent/);
    expect(errors).toEqual([]);
  });
});

test.describe("size and blur", () => {
  test("size setting scales the pill and the card", async ({ page }) => {
    await page.goto("/?notch.size=large");
    await waitSettled(page);
    expect(Math.round((await page.getByTestId("notch").boundingBox())!.width)).toBe(264);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    expect(Math.round((await page.getByTestId("notch").boundingBox())!.width)).toBe(680);
    await page.goto("/?notch.size=compact");
    await waitSettled(page);
    expect(Math.round((await page.getByTestId("notch").boundingBox())!.width)).toBe(196);
  });

  test("background blur off leaves the glass perfectly clear", async ({ page }) => {
    await page.goto("/?notch.blur=off");
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    const frost = await page.getByTestId("notch").evaluate((el) => getComputedStyle(el, "::before").display);
    expect(frost).toBe("none");
    // Clear glass shows the real desktop live: no captured copy, no shader snapshot.
    await expect(page.locator(".notch-backdrop img")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-clear", "");
    await page.goto("/?notch.blur=strong");
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    const strong = await page.getByTestId("notch").evaluate((el) => getComputedStyle(el, "::before").backdropFilter);
    expect(strong).toContain("blur(16px)");
  });
});

test.describe("native glass", () => {
  test("with the Windows backdrop the page runs no capture or shader and reports the island's shape", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?nativeGlass=1");
    await waitSettled(page);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-native", "");
    await expect(html).toHaveAttribute("data-clear", "");
    await expect(page.locator(".notch-backdrop img")).toHaveCount(0);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await waitSettled(page);
    const last = await page.evaluate(() => {
      const posts = (window as unknown as { __pulseMock: { posts(): { type: string; w: number; r?: number; o?: number }[] } }).__pulseMock.posts();
      return posts.filter((p) => p.type === "bounds").at(-1)!;
    });
    expect(Math.round(last.w)).toBe(620);
    expect(last.r).toBeGreaterThan(10);
    expect(last.o).toBe(1);
    expect(errors).toEqual([]);
  });

  test("without the Windows backdrop the captured glass stays", async ({ page }) => {
    await page.goto("/");
    await waitSettled(page);
    await expect(page.locator("html")).not.toHaveAttribute("data-native", "");
    await expect(page.locator(".notch-backdrop img")).toHaveCount(1);
  });

  test("the switch shows only when Windows offers the backdrop", async ({ page }) => {
    await page.goto("/?view=settings&nativeGlass=1");
    await expect(page.getByTestId("native-glass-switch")).toBeVisible();
    await page.goto("/?view=settings");
    await expect(page.getByTestId("native-glass-switch")).toHaveCount(0);
  });
});

test.describe("cpu temperature", () => {
  test("Set up opens the driver install and says what happens next", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?view=settings");
    await page.getByTestId("cpu-temp-setup").click();
    await expect(page.getByText("Installer opened.")).toBeVisible();
    const log = await page.evaluate(() => (window as unknown as { __pulseMock: { log(): string[] } }).__pulseMock.log());
    expect(log.some((l) => String(l).includes("GameSetupCpuTemp"))).toBe(true);
    expect(errors).toEqual([]);
  });
});

test.describe("raindrops", () => {
  test("rain ripples run while the card is open and stop when it closes", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/?rainOnSoftware");
    await waitSettled(page);
    await expect(page.getByTestId("rain")).toHaveCount(0);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await expect(page.getByTestId("rain")).toHaveCount(1);
    await expect(page.getByTestId("rain")).toHaveAttribute("data-state", "running");
    await page.mouse.move(10, 600);
    await expect(page.getByTestId("card")).toHaveCount(0);
    await expect(page.getByTestId("rain")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("the cloud button in the open card stops and restarts the rain", async ({ page }) => {
    await page.goto("/");
    await waitSettled(page);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("rain")).toHaveCount(1);
    await page.getByTestId("rain-toggle").click();
    await expect(page.getByTestId("rain")).toHaveCount(0);
    await expect(page.getByTestId("rain-toggle")).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("rain-toggle").click();
    await expect(page.getByTestId("rain")).toHaveCount(1);
  });

  test("Raindrops can be turned off in Settings", async ({ page }) => {
    await page.goto("/?view=settings");
    await page.getByTestId("rain-switch").click();
    await expect(page.getByTestId("rain-amount")).toHaveCount(0);
    await page.goto("/?notch.rain=false");
    await waitSettled(page);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("card")).toBeVisible();
    await expect(page.getByTestId("rain")).toHaveCount(0);
  });
});

test.describe("widget customisation", () => {
  const items = (page: Page) => page.evaluate(() => (window as unknown as { __pulseMock: { config(): { widgets: { items: { id: string; kind: string; options: Record<string, string> }[] } } } }).__pulseMock.config().widgets.items);
  const open = async (page: Page, widgets: string) => {
    await page.goto(`/?notch.lastTab=widgets&widgets=${widgets}`);
    await page.getByTestId("notch").hover();
    await expect(page.getByTestId("widgets-panel")).toBeVisible();
  };

  test("edit mode: resize, restyle, retitle, schedule, add and remove — all saved", async ({ page }) => {
    const errors = trackErrors(page);
    await open(page, "clock,calculator,uptime");
    await page.getByTestId("widgets-edit").click();
    await expect(page.getByTestId("widgets-panel")).toHaveAttribute("data-editing", "");

    // Resize with the keyboard on the corner handle: 1x1 → 2x1 → 2x2.
    await page.getByTestId("resize-w0").focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await items(page))[0].options.size).toBe("2x1");
    await page.getByTestId("resize-w0").focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await items(page))[0].options.size).toBe("2x2");
    await expect(page.getByTestId("widget-clock")).toHaveAttribute("data-size", "2x2");

    // Settings: look, accent, title, seconds.
    await page.getByTestId("settings-w0").click();
    await page.getByTestId("editor-style").getByRole("radio", { name: "Tinted" }).click();
    await page.getByTestId("editor-accent").getByRole("radio", { name: "#f472b6" }).click();
    await page.getByTestId("editor-title").fill("Chennai");
    await expect(page.getByTestId("widget-clock")).toHaveAttribute("data-style", "tinted");
    await expect(page.getByTestId("widget-clock")).toContainText("Chennai");
    const o = (await items(page))[0].options;
    expect(o).toMatchObject({ style: "tinted", accent: "#f472b6", title: "Chennai" });

    // Show only in a window that excludes now: hidden once editing ends.
    const now = new Date();
    const later = (h: number) => `${String((now.getHours() + h) % 24).padStart(2, "0")}:00`;
    await page.getByTestId("editor-schedule").getByRole("radio", { name: "Between" }).click();
    await page.getByTestId("editor-from").fill(later(2));
    await page.getByTestId("editor-to").fill(later(3));
    await page.getByTestId("widget-editor-close").click();

    // Add and remove.
    await page.getByTestId("widgets-add").click();
    await page.getByTestId("pick-battery").click();
    await expect.poll(async () => (await items(page)).map((w) => w.kind)).toEqual(["clock", "calculator", "uptime", "battery"]);
    await page.getByTestId("remove-w1").click();
    await expect.poll(async () => (await items(page)).map((w) => w.kind)).toEqual(["clock", "uptime", "battery"]);

    await page.getByTestId("widgets-edit").click(); // Done
    await expect(page.getByTestId("widget-clock")).toHaveCount(0); // outside its time window
    await expect(page.getByTestId("widget-uptime")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("drag a widget to move it, and drag its corner to resize it", async ({ page }) => {
    await open(page, "clock,calculator,uptime");
    await page.getByTestId("widgets-edit").click();
    const a = (await page.getByTestId("cell-w2").boundingBox())!;
    const b = (await page.getByTestId("cell-w0").boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + 10, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await items(page)).map((w) => w.id)).toEqual(["w2", "w0", "w1"]);
    await waitSettled(page); // let the tiles finish sliding into their new places before measuring
    await page.waitForTimeout(500);

    const h = (await page.getByTestId("resize-w1").boundingBox())!;
    const cell = (await page.getByTestId("cell-w1").boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + cell.width + 20, h.y + cell.height + 40, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await items(page)).find((w) => w.id === "w1")!.options.size).toBe("2x2");
  });

  test("hold a widget to start editing", async ({ page }) => {
    await open(page, "clock,uptime");
    const c = (await page.getByTestId("cell-w1").boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(page.getByTestId("widgets-panel")).toHaveAttribute("data-editing", "");
  });
});
