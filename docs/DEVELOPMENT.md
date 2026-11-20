# PulseNotch: developer notes

How PulseNotch is built, verified and laid out. For downloading and using it, see the [README](../README.md).

A dynamic-island utility for Windows: a glass pill docked top-centre that expands into a card for media, mic mute, clipboard history, a file shelf with phone handoff, notifications, and a fullscreen game strip. There's also an optional replacement taskbar. It's a personal build that ships as a single `PulseNotch.exe`.

> **Design read:** system utility overlay, power-user audience, precise/confident vibe, dark glass/HUD aesthetic. (Taste dials: variance 4, motion 7, density 5.)

## Build and run

```powershell
.\build.ps1        # npm ci → vite build → Playwright → dotnet publish → .\PulseNotch.exe
.\verify.ps1       # self-test + idle CPU/RAM + manual checklist
```

You need Node 20+, the .NET 8 SDK (or newer), and the WebView2 Runtime, which comes preinstalled on Windows 11.
Double-click `PulseNotch.exe` and it runs with no install step. To pin it, right-click the exe › **Pin to Start**. Run the exe a second time and it opens Settings instead.

## What's verified, and where

| Area | Status | How |
|---|---|---|
| Frontend (React/TS/Tailwind/Framer Motion, LiquidGL glass) | **Verified in the build sandbox** | `npm run build`, `tsc -b`, 18 Playwright tests |
| Playwright at 1920×1080 and 2560×1440 | **Green** | collapsed + expanded screenshots, zero console errors across expand → interact → collapse |
| Collapse snappier than expand | **Verified** | measured: collapse settles in roughly half the expand time (software-rendered Chrome) |
| Idle web layer: no animation frames when collapsed and paused | **Verified** | rAF counter test (it caught LiquidGL's perpetual scroll loop, which is now stopped) |
| Impeccable detector | **0 findings** | `impeccable detect` over all UI files |
| C# host | **Compiles cleanly** | `dotnet publish` for win-x64 with 0 errors and 0 warnings; CI also builds it on Windows, runs `--selftest`, and launches the exe |
| Win32 window, click-through, audio, clipboard, registry, taskbar, ETW | **Needs your PC** | `verify.ps1` automates what it can and lists the rest |
| CodeRabbit | **Yours to run** | needs your login, see below |

CI (`.github/workflows/build.yml`) runs the self-test and a launch smoke test on a Windows runner. Hardware-dependent features (audio devices, brightness, games, phone) still need a real PC: run `verify.ps1`.

## Architecture

```
frontend/                     Vite + React + TS + Tailwind 4 + Framer Motion + liquid-gl
  src/styles/tokens.css       OKLCH colours, radii, durations, springs, geometry; the single source of truth
  src/bridge/                 types.ts (contract) · bridge.ts (WebView2) · mock.ts (browser/tests)
  src/notch/                  pill, card, panels, game strip
  src/settings/ src/taskbar/  the other two windows (same bundle, ?view=…)
  tests/notch.spec.ts         Playwright suite
src/PulseNotch.Host/          .NET 8 WinForms host (net8.0-windows10.0.22621.0)
  Shell/NotchWindow.cs        layered top-most window, DirectComposition + WebView2 visual hosting
  Bridge/HostApi.cs           AddHostObjectToScript("pulse"): ToggleMicMute, GetNowPlaying, …
  Services/                   media, mic, hotkeys, clipboard, shelf, phone share, notifications, game, taskbar apps
  Web/                        frontend served from embedded resources at https://pulsenotch.app/
```

- **Bridge:** JS calls `chrome.webview.hostObjects.pulse.*` and the host pushes `{type, payload}` with `PostWebMessageAsJson`. The page reports the notch's rendered bounds on every change.
- **Click-through:** a 40 ms `GetCursorPos` poll toggles `WS_EX_TRANSPARENT`, so clicks outside the drawn bounds land on whatever is underneath. The poll makes one syscall and does nothing else.
- **Transparency:** in composition mode, WebView2 renders into a DirectComposition visual on a `WS_EX_NOREDIRECTIONBITMAP` window, so transparent pixels really are transparent. If DirectComposition fails on your machine, the host switches itself to `"renderMode": "windowed"` (an opaque view clipped with `SetWindowRgn`) and restarts once.
- **Memory:** WebView2 drops to `MemoryUsageTargetLevel.Low` while the pill is collapsed. The host trims its working set once, after startup. The <40 MB target covers the host process only, because WebView2's own browser processes add roughly 80–150 MB (`verify.ps1` reports both).
- **Idle:** the UI has no timers when nothing is happening. Media and hotkeys are event-driven. The mic "in use" check runs at 1 Hz, and game metrics at 1 Hz but only while a game is fullscreen.

## Live glass (UI overhaul)

A web page can't see behind its own window, which is why earlier builds showed tinted panels instead of real glass. Live glass fixes that in four steps:

1. **Capture.** The host captures the desktop pixels behind the notch window with a GDI BitBlt. The window is marked `WDA_EXCLUDEFROMCAPTURE`, so it never captures itself.
2. **Send.** The capture goes to the page as `backdrop` (a JPEG plus its brightness). Captures run every 350 ms while the card is open or hovered, every 2 s otherwise, and never during fullscreen games. If nothing behind the notch changed, nothing is sent.
3. **Show only inside the island.** The page displays the capture only within the island's footprint (`.notch-backdrop`, clipped). Outside it, your live desktop shows through.
4. **Apply the material.** **Glass** refracts the capture through LiquidGL (clear glass, bevel refraction, specular rim). **Acrylic** blurs it with CSS. **Solid** doesn't use it.

The rest of the overhaul:

- **Readability:** a dark tint scales with how bright the desktop behind is (`--glass-dye-alpha`), and the open card frosts its interior while the rim stays clear.
- **Smoothness:** the card is laid out once at its final size and revealed by the morph, so nothing reflows mid-animation. Fades use only opacity and transform, no blur filters. The glass is re-snapshotted only when new desktop pixels arrive, never during a morph.
- **Trade-off:** while live glass is on, PulseNotch doesn't appear in screenshots or recordings. Turn it off in Settings › Appearance › Live glass.

## v2 additions

| Feature | How it works | Verified here | Check on your PC |
|---|---|---|---|
| Volume & brightness HUD | Volume uses `IAudioEndpointVolume` on the default playback device. Its change event fires for the keyboard volume keys too, so the HUD shows next to the Windows flyout without a keyboard hook. Brightness uses WMI `WmiMonitorBrightness(Methods)`. External monitors usually report unsupported, and the UI says so. The brightness keys raise `WmiMonitorBrightnessEvent`, and there are configurable brightness hotkeys for desktops. The bridge pushes `volume-changed` / `brightness-changed`. | HUD shows and auto-dismisses (1.5 s token); Levels module; "unsupported on this display" state | Volume keys show the HUD; on a laptop, brightness works; on a desktop monitor you see "unsupported" |
| Phone as trackpad | A `/t/{token}/` route on the **same LAN server** as Send to phone. One shared server starts with the first route and stops with the last. The page (`trackpad.html`, embedded) streams touch deltas over a WebSocket, and the host injects them with `SendInput`. | Shelf shows the trackpad QR; the page loads and sends move/tap/right-click messages | Scan, move the cursor, tap to click, two-finger scroll. Windows ignores injected input over admin windows unless PulseNotch runs as admin |
| Video wallpaper | WorkerW handshake (`0x052C` to Progman). Windows 11 24H2+ uses a different layout, so the host parents into Progman below `SHELLDLL_DefView`. Playback is a muted, looping `<video>` in WebView2. It pauses on lock (`SessionSwitch`) and while any app is fullscreen, using the **same** `FullscreenDetector` the game strip uses. | Settings picker and toggle; view plays and pauses on host command | The video sits behind the icons, pauses on Win+L and in fullscreen games, and survives an Explorer restart |
| Desktop clock | A separate window on the same desktop layer, top-right of the primary work area. | View renders | It's visible on the desktop and stays behind your windows |
| Pop-out tiles | Drag a module's grip past the island's edge to open it as its own top-most window at the cursor. Drag the window by its grip and drop it on the island (or press ↩) to put it back. Saved in `config.json` › `detachedTiles`. | Detach and reattach; tiles read back from config at startup | Tiles survive quitting and relaunching PulseNotch |
| Appearance | Glass (LiquidGL), Acrylic (CSS blur only) or Solid (flat `--notch-bg`). The host injects `<html data-material>` with a document-created script before the first paint. LiquidGL only initializes for Glass, and switching away destroys its canvas. | Acrylic and Solid create **zero** WebGL/WebGPU contexts (counted); Glass → Solid removes the canvas | Task Manager › GPU for `msedgewebview2.exe` should drop with Acrylic or Solid |

**Shared code these depend on:** `FullscreenDetector` is now the single fullscreen check, used by both the game strip and the wallpaper, and the game strip keeps its game-only filter on top. Start with Windows is untouched; the self-test still checks it.

**Note on Acrylic:** WebView2 can't see the desktop behind its own window, so Acrylic blurs and tints the island's own surface rather than your wallpaper. True desktop blur would need DWM, which doesn't apply to this window type.

## Where the build differs from the spec

1. **Phone handoff uses `TcpListener`, not `HttpListener`.** `HttpListener` can't bind to a LAN address without an admin URL reservation (`netsh http add urlacl`). The rest matches the spec: LAN peers only, an unguessable URL, a QR code generated on the device, auto-stop after the first full download or 10 minutes. The first time, Windows Firewall asks you to allow the app: choose **Private networks**.
2. **Settings uses a second WebView2 window, not WinUI 3**, as in spec §3.8.
3. **Notifications** report `needs-packaging` on the plain exe, as in spec §3.5. The full listener code path is in place for an MSIX build.
4. **FPS** counts DXGI and D3D9 Present events. Vulkan and OpenGL titles that don't present through DXGI show `FPS --` with reason `no-present`. GPU load comes from LibreHardwareMonitorLib with GPU sensors only, so no CPU/motherboard kernel driver is loaded.
5. **Taskbar tray:** the tray button sends Win+B. Re-hosting other apps' tray icons inside a custom bar isn't something Windows supports cleanly. Start sends Win and quick settings sends Win+A. The native taskbar is restored when you toggle the bar off, quit, or after a crash (via a recovery marker on next start).
6. **Game detection:** any fullscreen foreground app that isn't a browser, video player or shell window counts as a game. Rules per process (full / slim / hidden) override that.

## Verify on your PC

`verify.ps1` runs the `PulseNotch.exe --selftest` checks automatically:
- the embedded UI is present
- the Start-with-Windows Run key gets added and then removed, and your original setting is restored
- config round-trips through JSON
- hotkey parsing works
- package identity is detected
- idle CPU and the host's working set are measured

After that, check these by hand:

- [ ] Click-through works over a game, a video, and the desktop, right beside the pill.
- [ ] Media: Spotify or a browser tab shows artwork; play/pause, next and scrub work.
- [ ] `Ctrl+Alt+M` mutes the default mic system-wide (the Sound settings level meter goes flat). The pill shows *Mic muted*, and the call timer runs while Discord or Teams uses the mic.
- [ ] Clipboard: pin, re-copy, and block an app all work. Password-manager copies are skipped.
- [ ] Shelf: a file dragged onto the pill can be dragged back out into a folder. Send to phone works: scan the QR, the file downloads, the link closes.
- [ ] The Notifications tab shows "needs packaging".
- [ ] Game strip: CPU, GPU and RAM show in a borderless game. FPS shows numbers only when you run as administrator.
- [ ] Taskbar on/off: the native taskbar comes back exactly as before.
- [ ] Start with Windows: Settings › Apps › Startup lists PulseNotch when the toggle is on, and drops it when the toggle is off.

**Playwright speed:** tests use your GPU. On a machine without one, set `$env:PW_SOFTWARE_GL=1` before `npx playwright test`. `$env:PW_CPU_THROTTLE=6` runs a stress pass.

**If something fails:** the log is at `%AppData%\PulseNotch\pulsenotch.log`. To debug the UI live, run `npm run dev` in `frontend`, set `PULSENOTCH_DEV_URL=http://localhost:5173`, and start the exe. That loads the dev server and enables DevTools.

## CodeRabbit

```powershell
irm https://cli.coderabbit.ai/install.ps1 | iex
coderabbit auth login
coderabbit review
```

Resolve each flag, or write down why it stays.

## Design notes

The design skills are installed: Taste Skill, Impeccable, and Emil Kowalski's skills. `skills-lock.json` pins them. Reinstall with `npx skills add Leonxlnx/taste-skill --skill design-taste-frontend`, `npx skills add pbakaus/impeccable`, and `npx skills add emilkowalski/skills`. The optional `d-wwei/tasteful-frontend` installed too.

- **Motion (from Emil's standards):**
  - Expand is a spring at 0.36 s with bounce 0.14. Collapse is a spring at 0.22 s with no bounce, so it's always snappier.
  - Panel crossfades are 180 ms on the strong ease-out curve, with a 2 px blur, and exits run at about ⅔ of that.
  - Press feedback is scale 0.97 over 140 ms.
  - The mute hotkey changes the pill's width instantly, because keyboard actions don't animate.
  - Reduced motion is respected through tokens and `MotionConfig`.
- **Impeccable:** Operate mode. Eyebrow labels were removed (craft-floor ban). Selection, caret, scrollbar and focus ring all use the palette. Numbers use tabular figures.
- **Taste Skill:** its gate and checker target marketing websites (photographs, sections per screen), so they don't apply to a system overlay. The parts that do apply are met: no violet, a real icon library, hover and press on every control, reduced-motion support, one radius scale, one button system, and visible labels.
- **Layering:** LiquidGL hides its target and draws the element's content into a canvas, so `.notch-pill` is an empty glass shape. The live UI sits in a matching `.notch-shell` above it, and both animate with the same spring. Artwork glow behind the glass is registered with `registerDynamic`. LiquidGL frames are only rendered while something changes.
