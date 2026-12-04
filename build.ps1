<#
  PulseNotch build: frontend → Playwright suite → single-file exe.
  Usage (PowerShell, from this folder):
    .\build.ps1              # build + test + publish  →  .\PulseNotch.exe
    .\build.ps1 -SkipTests   # skip Playwright
  Needs: Node 20+, .NET 8 SDK (or newer), Microsoft Edge WebView2 Runtime (preinstalled on Windows 11).
#>
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

Step 'Checking tools'
$node = (node --version) 2>$null
if (-not $node) { throw 'Node.js not found. Install Node 20+ from https://nodejs.org' }
$sdks = (dotnet --list-sdks) 2>$null
if (-not ($sdks | Where-Object { $_ -match '^(8|9|10)\.' })) { throw '.NET 8+ SDK not found. Install from https://dotnet.microsoft.com/download/dotnet/8.0' }
Write-Host "node $node; dotnet SDKs:`n$($sdks -join "`n")"

Step 'Frontend: install and build'
Push-Location "$root\frontend"
try {
  npm ci
  if ($LASTEXITCODE) { throw 'npm ci failed' }
  npm run build
  if ($LASTEXITCODE) { throw 'frontend build failed' }

  if (-not $SkipTests) {
    Step 'Frontend: Playwright (1920x1080 + 2560x1440, mocked native bridge)'
    npx playwright install chromium
    npx playwright test
    if ($LASTEXITCODE) { throw 'Playwright suite failed - see frontend\playwright-report\index.html' }
  }
} finally { Pop-Location }

Step 'Host: publish single-file exe'
$out = "$root\artifacts\publish"
dotnet publish "$root\src\PulseNotch.Host\PulseNotch.Host.csproj" -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o $out
if ($LASTEXITCODE) { throw 'dotnet publish failed' }

# A running PulseNotch locks PulseNotch.exe. Close it first; it runs as administrator (FPS counter),
# so from a normal PowerShell that can fail, and then say so plainly instead of a file-in-use error.
$running = Get-Process -Name PulseNotch -ErrorAction SilentlyContinue
if ($running) {
  Write-Host 'Closing the running PulseNotch so its exe can be replaced...'
  try { $running | Stop-Process -Force -ErrorAction Stop; $running | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue }
  catch { throw "PulseNotch is running as administrator and couldn't be closed from here. Quit it from the tray icon (or run this from an administrator PowerShell), then run build.ps1 again. The new build is ready in $out." }
}
Copy-Item "$out\PulseNotch.exe" "$root\PulseNotch.exe" -Force
$size = [math]::Round((Get-Item "$root\PulseNotch.exe").Length / 1MB, 1)
Write-Host "`nBuilt $root\PulseNotch.exe ($size MB). Next: .\verify.ps1" -ForegroundColor Green
