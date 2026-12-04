// Refreshes the README screenshots in docs/images from the production build with the mock bridge.
// Usage (from frontend/):  npm run build && npx vite preview --port 47173 &  then  node scripts/capture-docs.mjs
import { chromium } from "@playwright/test";
import path from "node:path";

const base = process.env.DOCS_URL || "http://127.0.0.1:47173";
const out = path.resolve(import.meta.dirname, "../../docs/images");
const browser = await chromium.launch({
  executablePath: process.env.PW_CHROME || undefined,
  args: ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
});

const settle = (page, ms = 900) => page.waitForTimeout(ms);
async function shotOf(page, testId, file, pad = 14) {
  const b = await page.getByTestId(testId).boundingBox();
  await page.screenshot({ path: path.join(out, file), clip: { x: b.x - pad, y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 } });
  console.log("wrote", file);
}
async function openOn(query) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(base + query);
  await page.waitForFunction(() => !!window.__pulseMock);
  await settle(page);
  return page;
}
async function openCard(query) {
  const page = await openOn(query);
  await page.getByTestId("notch").hover();
  await page.getByTestId("card").waitFor();
  await settle(page, 1200);
  return page;
}

// Now playing, clipboard (rain off so the content reads cleanly).
let p = await openCard("/?notch.rain=false&notch.lastTab=media");
await shotOf(p, "card", "media.png");
await p.getByTestId("tab-clipboard").click(); await settle(p);
await shotOf(p, "card", "clipboard.png");
await p.close();

// Raindrops on the glass: a few drops so the ripples show in a still picture.
p = await openCard("/?rainOnSoftware&notch.lastTab=media");
await p.evaluate(() => {
  const c = document.querySelector('[data-testid="rain"]');
  const r = c.getBoundingClientRect();
  [[0.2, 0.3], [0.55, 0.6], [0.8, 0.35], [0.35, 0.8]].forEach(([x, y]) => c.__rainDrop?.(x * r.width, y * r.height, 18, 1));
});
await settle(p, 450);
await shotOf(p, "card", "raindrops.png");
await p.close();

// Widgets in edit mode: resize handles, settings and remove chips.
p = await openCard("/?notch.rain=false&notch.lastTab=widgets&widgets=clock,weather,todo,calculator,progress");
await p.getByTestId("widgets-edit").click(); await settle(p, 1200);
await shotOf(p, "card", "widgets.png");
await p.close();

// An AI agent alert sliding out of the island.
p = await openOn("/?notch.rain=false");
await p.evaluate(() => window.__pulseMock.alert({ source: "Claude Code", title: "Claude Code finished · PulseNotch", body: "All 120 tests pass. Ready to push.", kind: "done", icon: "claude" }));
await settle(p, 1200);
await shotOf(p, "agent-alert", "alert.png", 18);
await p.close();

// Game strip with FPS and temperatures.
p = await openOn("/");
await p.evaluate(() => window.__pulseMock.setGame(true, "full", true));
await settle(p, 1200);
await shotOf(p, "game-strip", "game-strip.png", 10);
await p.close();

await browser.close();
