<div align="center">

# PulseNotch

**A glass island at the top of your Windows screen for music, AI agent alerts, widgets, clipboard history, files and game stats.**

[![Build](https://github.com/SinghAgambir05/Pulse-Notch/actions/workflows/build.yml/badge.svg)](https://github.com/SinghAgambir05/Pulse-Notch/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/SinghAgambir05/Pulse-Notch?label=download)](https://github.com/SinghAgambir05/Pulse-Notch/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f)](LICENSE)
![Windows 10 2004+ / 11](https://img.shields.io/badge/Windows-10%202004%2B%20%7C%2011-0078D4)

<img src="docs/images/demo.gif" alt="PulseNotch opening from a small pill into a card showing the current song, then switching to clipboard history and the file shelf" width="800">

</div>

PulseNotch sits as a small pill at the top centre of your screen. Hover it and it opens into a card with whatever you need right now. Move away and it folds back. When it's closed, clicks pass straight through to the window underneath, so it never gets in your way.

## Download and run

1. Go to [**Releases**](https://github.com/SinghAgambir05/Pulse-Notch/releases/latest) and download `PulseNotch.exe`.
2. Double-click it. There's no installer, and you don't need to install .NET or anything else.
   For **Start with Windows as administrator** (needed for the FPS counter), put it in `C:\Program Files\PulseNotch\` first. PulseNotch only creates an administrator startup task from there, because only administrators can change files in that folder.
3. Hover the top centre of your screen.

That's it. To change anything, run `PulseNotch.exe` again while it's already running, or use the PulseNotch icon in the system tray. Either one opens Settings.

**First launch, things you might see:**

- **"Windows protected your PC" (SmartScreen).** The exe isn't code-signed yet, so Windows doesn't recognise it. Click **More info › Run anyway**. A Microsoft Store version, signed by Microsoft, is being prepared so this warning goes away.
- **"PulseNotch needs the Microsoft Edge WebView2 Runtime."** Windows 11 already has it. Some Windows 10 PCs don't, and PulseNotch offers to open Microsoft's download page. Install it, then start PulseNotch again.
- **A Windows Firewall prompt the first time you send a file to your phone.** Allow **Private networks** only. The phone features only talk to devices on your own Wi-Fi.

**Start with Windows:** Settings › General › Start with Windows.

## What it does

<table>
<tr>
<td width="50%"><img src="docs/images/media.png" alt="Now playing card with artwork, progress and playback controls"></td>
<td width="50%"><img src="docs/images/clipboard.png" alt="Clipboard history with pinned items"></td>
</tr>
<tr>
<td><b>Now playing.</b> Artwork, progress, play/pause, next and previous for any app that shows up in Windows' media controls: Spotify, browser tabs, Apple Music and more.</td>
<td><b>Clipboard history.</b> Your last 50 copies, one click to copy any of them again. Pin the ones you reuse. Copies from password managers are skipped, and you can block any other app.</td>
</tr>
<tr>
<td><img src="docs/images/shelf.png" alt="File shelf holding two files"></td>
<td><img src="docs/images/phone.png" alt="Send to phone with a QR code"></td>
</tr>
<tr>
<td><b>File shelf.</b> Drop files on the island to hold them while you switch windows, then drag them out wherever they need to go.</td>
<td><b>Send to phone.</b> Scan the QR code and the file downloads on your phone over your own Wi-Fi. The link expires after one download or 10 minutes. The same QR flow turns your phone into a <b>trackpad</b>.</td>
</tr>
<tr>
<td><img src="docs/images/mic.png" alt="Pill showing the mic muted with a call timer"></td>
<td><img src="docs/images/game-strip.png" alt="Slim strip with FPS, CPU, GPU and RAM"></td>
</tr>
<tr>
<td><b>Mic mute.</b> <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd> mutes your mic for every app at once, even inside a fullscreen game. The pill shows it's muted and how long the mic has been in use.</td>
<td><b>Game strip.</b> In a fullscreen game the island shrinks into a strip with FPS, CPU and GPU load and temperatures, and RAM. FPS appears when PulseNotch runs as administrator. Set per game: full, slim or hidden. The strip stays out of the game's way, so NVIDIA's background frame limit never kicks in.</td>
</tr>
<tr>
<td><img src="docs/images/alert.png" alt="Alert reading Claude Code finished, PulseNotch, all 120 tests pass"></td>
<td><img src="docs/images/raindrops.png" alt="Raindrop ripples spreading across the glass card"></td>
</tr>
<tr>
<td><b>AI agent alerts.</b> Claude Code, Codex, Antigravity or any app: when it finishes or needs you, the island slides out and tells you. Click to jump to it.</td>
<td><b>Raindrops.</b> Drops fall on the open glass card and ripple out, and every press makes its own ripple. Turn it off with the cloud button in the card, or tune amount and strength in Settings › Appearance.</td>
</tr>
</table>

<img src="docs/images/widgets.png" alt="Widgets tab in edit mode with remove, settings and resize handles on each tile" width="640">

**Widgets.** The Widgets tab holds the tiles you pick, and any of them can be pinned to the desktop. Press **Edit** (or hold a tile) to:
- **Move** a tile by dragging it, and **resize** it from its corner (1×1 up to 3×2, or with the arrow keys).
- **Restyle** it: glass, tinted, clear or solid, with an accent colour, opacity and its own title.
- **Schedule** it: show a tile only between the times you set, say 9 to 12 for a morning to-do list.
- **Add or remove** tiles right there, without opening Settings.

The tiles:
- **Time:** clock and world clock.
- **Outdoors:** weather, air quality, and sun & moon.
- **Notes and lists:** to-do list, quick note, countdown and reminders.
- **Tools:** focus timer and calculator.
- **Readouts:** day & year progress, PC stats, battery, ping, website check, currency rates and uptime.

**Reminders.** Set a time and a repeat (once, daily, weekdays or weekly). When it's due, the island slides out with the reminder over whatever you're doing, fullscreen games included. Press **Snooze 10 min** or **Done**.

**Alerts from anything.** When an agent finishes or an app needs you, the island slides out with a two-line alert. Click it to jump to that window. The bell tab keeps the history. Set it up in Settings › Connections:
- **Claude Code and Codex CLI:** one click each, after a preview of the exact line it adds to their config. You get "Claude Code finished · your-project" with the first line of the reply, and "needs you" when it's waiting for permission.
- **Any app asking for attention:** when Claude, Antigravity, a chat app or an installer flashes its taskbar button, you see "<App> needs you".
- **Finished downloads and exports:** downloads from any browser, plus folders you choose for renders and builds.
- **Scripts and other tools:** run `PulseNotch.exe notify "Render finished" "final_cut.mp4" --source Resolve`. Add `--kind progress --progress 0.4 --id job1` to show a live progress bar.

**Now playing.** Works with Spotify, YouTube and Netflix in a browser, VLC, Apple Music, and anything else that shows up in Windows' own media controls.
- **Closed:** the artwork and an equaliser in the album's colour.
- **Open:** big artwork (click it to bring the player forward), a draggable progress bar with elapsed and remaining time, and large controls that respond the moment you click.
- **Volume:** scroll over the card to change that app's volume.
- **Several players:** when more than one app is playing, choose which one to show.

**Lyrics.** Turn on Settings › Media › Lyrics and the song's lyrics follow along on the Now playing card. They come from [LRCLIB](https://lrclib.net), a free lyrics database. You can also hide media from apps you don't want on the island, and choose a line, bar or dotted progress bar.

**Also included**

- **Volume and brightness HUD.** It shows when you press the volume keys. Brightness works on laptop screens, with <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>PgUp</kbd>/<kbd>PgDn</kbd> as shortcuts.
- **Pop-out tiles.** Drag a module's grip off the island to give it its own small window anywhere on screen. Drop it back on the island to put it away.
- **Video wallpaper and desktop clock.** A looping video behind your desktop icons. It pauses when you lock the PC or play something fullscreen.
- **Optional taskbar.** A matching replacement taskbar. Turn it off and your normal taskbar comes back exactly as it was.

## Make it yours

Everything below is in **Settings › Island**:

- **Shape:** a floating island, or a notch that hangs from the top edge.
- **Position:** left, centre or right, on any screen, with an adjustable distance from the top.
- **Corners:** round, soft or square.
- **Open with:**
  - **Smart** (default): hover the pill. When a maximized app is under it, push the cursor to the top edge instead, so that app's tabs stay clickable.
  - **Hover:** rest on the pill. Clicks still pass through until it opens.
  - **Top edge:** push the cursor against the top of the screen.
  - **Click:** click the pill.
- **Hover delay:** 0 to 1000 ms.
- **When closed, show:** the song, time, date, battery, CPU use, CPU temperature or nothing.
- **Clock:** like Windows, 12-hour or 24-hour.
- **Tabs:** reorder or hide them. The card reopens on the last tab you used.
- **Shortcuts:** <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> opens or closes the card, <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>H</kbd> hides the island, and <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd> plays or pauses. All three can be changed.

**Themes** (Settings › Appearance): Liquid glass, Candy glass, Acrylic, Black, Graphite, Pure white, Rosé, Lavender, Peach and Sakura.

**Glass options:** Windows live blur (the system's own backdrop, the smoothest), tint, background blur on or off, and raindrops.

## Three materials

<img src="docs/images/materials.png" alt="The same card in Glass, Acrylic and Solid">

Every theme uses one of three materials:

| | What you get | Cost |
|---|---|---|
| **Glass** | Clear glass that bends whatever is behind it, with a bright rim. | Uses the GPU (WebGL). |
| **Acrylic** | Your desktop behind the island, softly blurred. | Light. |
| **Solid** | Plain dark island. | Lightest. |

Glass and Acrylic show your real desktop through the island. To do that, PulseNotch takes a small picture of the screen behind itself and keeps it on your PC. This is called **live glass**. One side effect: while it's on, PulseNotch doesn't appear in your own screenshots or screen recordings. You can turn live glass off in Settings › Appearance.

<details>
<summary><b>Settings</b> (screenshot)</summary>
<br>
<img src="docs/images/settings.png" alt="Settings window">
</details>

## Requirements

- Windows 10 version 2004 (build 19041) or newer, or Windows 11, 64-bit.
- Microsoft Edge WebView2 Runtime. It's built into Windows 11, and PulseNotch tells you if it's missing.

## Privacy

Everything stays on your PC. There's no account and no telemetry. PulseNotch only goes online for features you turn on:
- **Weather, air quality and sun times:** [Open-Meteo](https://open-meteo.com).
- **Currency rates:** [Frankfurter](https://frankfurter.dev).
- **Lyrics:** [LRCLIB](https://lrclib.net).
- **Ping and website checks:** the hosts you choose.

The alert API listens on 127.0.0.1 only, needs a token from `%AppData%\PulseNotch\api.json` that changes every launch, and refuses requests from web pages, so nothing else can send you alerts.

- Clipboard history lives in memory. Only items you pin are saved to disk, and copies from password managers are never kept.
- Your pins, notes, to-dos and reminders are **encrypted** on disk with Windows' own data protection for your account.
- Live glass pictures of your screen are used immediately and never saved or sent anywhere.
- Send to phone and the trackpad only work on networks Windows marks as **Private** (never café or hotel Wi-Fi), only accept devices on the same network, and use a one-time link. The trackpad locks to the first phone that connects.
- When PulseNotch runs as administrator, links, files and apps it opens still start with your normal rights.

Details, and how to report a security problem: [SECURITY.md](SECURITY.md).

Your settings, pins, to-dos, notes, reminders and log are in `%AppData%\PulseNotch`.

## Good to know

- **Notifications tab:** Windows only lets packaged (MSIX) apps read notifications, so the tab explains this instead of mirroring them. Everything else works from the plain exe.
- **FPS needs administrator.** Without it the strip shows `FPS --`. CPU, GPU and RAM always work.
- **CPU temperature** needs a small signed driver (PawnIO). Settings › Game strip › CPU temperature › **Set up** installs it with winget. PulseNotch can also read HWiNFO's shared memory if you already run it.
- **Raindrops need a graphics card.** On PCs without one (or over remote desktop) they stay off so the island stays smooth.
- **Brightness on external monitors:** most desktop monitors don't let Windows change their brightness, and PulseNotch says so instead of failing silently.
- **Phone trackpad and admin windows:** Windows blocks injected input to windows running as administrator unless PulseNotch also runs as administrator.

## Uninstall

1. Turn off **Start with Windows** in Settings, then right-click the PulseNotch icon in the system tray › **Quit PulseNotch**.
2. Delete `PulseNotch.exe` (and `C:\Program Files\PulseNotch` if you put it there).
3. Optionally, delete `%AppData%\PulseNotch` to remove your settings.

## Build it yourself

You need [Node.js 20+](https://nodejs.org) and the [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0).

```powershell
git clone https://github.com/SinghAgambir05/Pulse-Notch.git
cd Pulse-Notch
.\build.ps1             # builds the UI, runs the tests, produces .\PulseNotch.exe
.\build.ps1 -SkipTests  # same, without the browser tests
.\verify.ps1            # self-test, idle CPU and RAM, and a checklist to try by hand
.\build-and-run.cmd     # build, install to Program Files and start (asks for admin once)
.\verify-security.cmd   # same, then the self-test on the installed copy
```

**How it's built:**

- The app is a .NET 8 WinForms host that draws a transparent, always-on-top window.
- The UI is React, TypeScript, Tailwind and Framer Motion, rendered in WebView2 and embedded in the exe.
- Glass is [liquidGL](https://github.com/naughtyduk/liquidGL).
- Every push builds and tests the exe on Windows with GitHub Actions. Pushing a `v*` tag publishes a release.
- `packaging/msix/` builds the Microsoft Store package (`make-msix.ps1`).

Architecture, the native bridge, test details and design notes are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

```
frontend/            React UI: notch, settings, taskbar, phone trackpad; Playwright tests
src/PulseNotch.Host/ .NET 8 host: windows, WebView2, media, audio, clipboard, phone server
build.ps1            one-command build
verify.ps1           checks on your own PC
```

## Credits

PulseNotch was inspired by NotchPixel and by the Dynamic Island idea from Apple's iPhone. It is an independent project, written from scratch, and isn't affiliated with or endorsed by NotchPixel or Apple. Dynamic Island is a trademark of Apple Inc.

Glass rendering uses [liquidGL](https://github.com/naughtyduk/liquidGL) by NaughtyDuk. All open-source components and their licenses are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

[MIT](LICENSE) © 2026 Agambir Singh Jammu
