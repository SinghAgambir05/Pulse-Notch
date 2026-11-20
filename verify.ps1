<#
  PulseNotch local verification. Run after build.ps1.
  Automated:  self-test (embedded UI, Start-with-Windows add/remove, config, hotkey parsing),
              launch, host-process idle CPU and RAM, Run key visible to Windows.
  Then prints the manual checklist for what only a person at the PC can confirm.
#>
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'PulseNotch.exe'
if (-not (Test-Path $exe)) { throw 'PulseNotch.exe not found. Run .\build.ps1 first.' }
$fail = 0
function Result($ok, $msg) { if ($ok) { Write-Host "  PASS  $msg" -ForegroundColor Green } else { Write-Host "  FAIL  $msg" -ForegroundColor Red; $script:fail++ } }

Write-Host "`n1. Self-test" -ForegroundColor Cyan
Get-Process PulseNotch -ErrorAction SilentlyContinue | Stop-Process -Force
$p = Start-Process $exe -ArgumentList '--selftest' -PassThru -Wait
$report = Get-Content "$env:TEMP\pulsenotch-selftest.json" -Raw | ConvertFrom-Json
foreach ($r in $report.results) { Result $r.ok "$($r.name)$(if ($r.detail) { " ($($r.detail))" })$(if ($r.error) { " - $($r.error)" })" }

Write-Host "`n2. Launch and idle cost (host process only; WebView2 processes listed separately)" -ForegroundColor Cyan
$proc = Start-Process $exe -PassThru
Start-Sleep -Seconds 15   # startup + the host's one-time working-set trim at ~8 s
$proc.Refresh()
Result (-not $proc.HasExited) 'PulseNotch is running'
$cpu0 = $proc.TotalProcessorTime; Start-Sleep -Seconds 10; $proc.Refresh(); $cpu1 = $proc.TotalProcessorTime
$cpuPct = (($cpu1 - $cpu0).TotalMilliseconds / (10000 * [Environment]::ProcessorCount)) * 100
$wsMb = [math]::Round($proc.WorkingSet64 / 1MB, 1)
$privMb = [math]::Round($proc.PrivateMemorySize64 / 1MB, 1)
Result ($cpuPct -lt 0.5) ("idle CPU {0:N2}% over 10 s (target ~0%)" -f $cpuPct)
Result ($wsMb -lt 40) "host working set $wsMb MB (target < 40 MB; private bytes $privMb MB)"
$wv = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match 'PulseNotch' }
$wvMb = [math]::Round((($wv | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).WorkingSet64 } | Measure-Object -Sum).Sum) / 1MB, 1)
Write-Host "  INFO  WebView2 processes: $(@($wv).Count), $wvMb MB combined (expected overhead, see README)"

Write-Host "`n3. Start with Windows, as Windows sees it" -ForegroundColor Cyan
$run = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name PulseNotch -ErrorAction SilentlyContinue
Write-Host "  INFO  Run key now: $(if ($run) { $run.PulseNotch } else { '(absent)' })"
Write-Host '  Toggle it in Settings, then open Settings > Apps > Startup and confirm PulseNotch appears/disappears.'

Write-Host "`n4. Manual checks (see README > Verify on your PC)" -ForegroundColor Cyan
@(
  'Click-through: with the pill collapsed, click a desktop icon / video / game right beside it - the click lands underneath.',
  'Media: play something in Spotify or a browser tab - artwork, play/pause, next, scrub all work.',
  'Mic: Ctrl+Alt+M mutes the default mic system-wide (check Sound settings level meter); pill shows Mic muted; call timer shows while a call app uses the mic.',
  'Clipboard: copy text/files/images; pin, re-copy, block an app; KeePass-style copies are skipped.',
  'Shelf: drag a file onto the pill, then drag it out into a folder (it moves/copies and leaves the shelf).',
  'Phone: Send to phone, scan the QR on the same Wi-Fi, file downloads, link closes. Allow the firewall prompt (Private).',
  'Notifications panel shows "needs packaging" on this plain exe.',
  'Game strip: borderless/fullscreen game shows CPU/GPU/RAM; FPS shows -- unless PulseNotch runs as administrator.',
  'Taskbar: turn on in Settings -> custom bar docks at the bottom; turn off -> native taskbar returns exactly as before.',
  'Pin to Start: right-click PulseNotch.exe > Pin to Start.',
  'v2 HUD: press the volume keys - the island shows the level for ~1.5 s. Laptop: brightness keys too.',
  'v2 Trackpad: Shelf > Use phone as trackpad, scan, move/tap/scroll from the phone.',
  'v2 Wallpaper: Settings > Desktop > Choose video, then Win+L and a fullscreen game should pause it.',
  'v2 Clock: Settings > Desktop > Desktop clock shows at the top right, behind windows.',
  'v2 Tiles: drag a grip out of the island, quit and relaunch PulseNotch - the tile comes back where you left it.',
  'v2 Appearance: switch to Solid, then compare GPU use for msedgewebview2.exe in Task Manager against Glass.'
) | ForEach-Object { Write-Host "  [ ] $_" }

if ($fail) { Write-Host "`n$fail automated check(s) failed. Log: $env:APPDATA\PulseNotch\pulsenotch.log" -ForegroundColor Red; exit 1 }
Write-Host "`nAutomated checks passed. PulseNotch is still running for the manual checks." -ForegroundColor Green
