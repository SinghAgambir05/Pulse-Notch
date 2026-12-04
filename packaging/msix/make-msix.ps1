<#
  Builds PulseNotch.msix for the Microsoft Store. The Store re-signs it with Microsoft's own
  certificate, which is what removes the "Windows protected your PC" warning for everyone.

  One-time setup:
    1. Create a free individual developer account: https://developer.microsoft.com/store/register
    2. Partner Center > Apps and games > New product > MSIX or PWA app > reserve "PulseNotch".
    3. Product identity page: copy Package/Identity/Name, Package/Identity/Publisher and
       Package/Properties/PublisherDisplayName into the parameters below.
    4. Install the Windows SDK (it provides makeappx.exe):  winget install Microsoft.WindowsSDK.10.0.26100

  Then:
    .\build.ps1
    .\packaging\msix\make-msix.ps1 -IdentityName "1234Agambir.PulseNotch" -Publisher "CN=..." -PublisherDisplayName "Agambir Singh Jammu"
  and upload artifacts\PulseNotch.msix in a new submission.
#>
param(
  [Parameter(Mandatory)] [string] $IdentityName,
  [Parameter(Mandatory)] [string] $Publisher,
  [Parameter(Mandatory)] [string] $PublisherDisplayName,
  [string] $Version = '1.0.0.0'
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = Resolve-Path "$here\..\.."
$exe = Join-Path $root 'PulseNotch.exe'
if (-not (Test-Path $exe)) { throw "No $exe - run .\build.ps1 first." }
if ($Version -notmatch '^\d+\.\d+\.\d+\.0$') { throw 'Store versions look like 1.2.3.0 (the last number must be 0).' }

$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $makeappx) { throw 'makeappx.exe not found. Install the Windows SDK: winget install Microsoft.WindowsSDK.10.0.26100' }

$stage = Join-Path $root 'artifacts\msix-stage'
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$stage\Images" | Out-Null
Copy-Item $exe $stage
Copy-Item "$here\Images\*" "$stage\Images"
(Get-Content "$here\AppxManifest.xml" -Raw) `
  -replace '__IDENTITY_NAME__', [Security.SecurityElement]::Escape($IdentityName) `
  -replace '__PUBLISHER_DISPLAY__', [Security.SecurityElement]::Escape($PublisherDisplayName) `
  -replace '__PUBLISHER__', [Security.SecurityElement]::Escape($Publisher) `
  -replace '__VERSION__', $Version |
  Set-Content "$stage\AppxManifest.xml" -Encoding UTF8

$out = Join-Path $root 'artifacts\PulseNotch.msix'
& $makeappx.FullName pack /d $stage /p $out /o
if ($LASTEXITCODE) { throw 'makeappx failed' }
Write-Host "`nBuilt $out - upload it in Partner Center (it is signed by the Store)." -ForegroundColor Green
