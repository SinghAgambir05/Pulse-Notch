import { defineConfig, devices } from "@playwright/test";

// Runs against the production build (vite preview) with the mocked native bridge.
// PW_CHROME lets a sandbox without `npx playwright install` point at a system Chrome.
const executablePath = process.env.PW_CHROME || undefined;
// Use the real GPU by default. PW_SOFTWARE_GL=1 forces SwiftShader for machines with no GPU
// (CI containers); forcing it on a desktop makes the full-screen glass shader very slow at 1440p.
const gpuArgs = process.env.PW_SOFTWARE_GL === "1"
  ? ["--ignore-gpu-blocklist", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
  : ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]; // software only as a fallback

// Its own port, and never "reuse" whatever already answers there: 4173 is Vite's default preview port,
// so another project's preview (a portfolio site, say) could be running on it and get tested instead.
const port = Number(process.env.PW_PORT || 47173);

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: false,
  workers: 1,
  // On CI: GitHub annotations name each failing test on the run page (readable without signing in),
  // and one retry separates a slow runner from a real failure (retried passes are reported as flaky).
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  retries: process.env.CI ? 1 : 0,
  // WebGL glass at 2560x1440 can render slowly on busy or GPU-less machines; waits are generous,
  // assertions stay strict.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    launchOptions: {
      executablePath,
      args: gpuArgs,
    },
  },
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: "1080p", use: { ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } },
    { name: "1440p", use: { ...devices["Desktop Chrome"], viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 } },
  ],
});
