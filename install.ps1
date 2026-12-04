<#
  Installs the freshly built PulseNotch.exe into "C:\Program Files\PulseNotch" (run elevated;
  build-and-run.cmd does this for you). Program Files is writable only by administrators, which
  is what makes it safe for PulseNotch to start itself as administrator when you sign in.

  Also adds a Start menu shortcut, and carries over the "Run as administrator" compatibility
  setting if you had set it on the old copy.
#>
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$src = Join-Path $root 'PulseNotch.exe'
if (-not (Test-Path $src)) { throw "No $src - run build.ps1 first." }
$dir = Join-Path $env:ProgramFiles 'PulseNotch'
$dst = Join-Path $dir 'PulseNotch.exe'
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item $src $dst -Force
foreach ($f in 'README.md', 'LICENSE', 'SECURITY.md') { if (Test-Path "$root\$f") { Copy-Item "$root\$f" $dir -Force } }
Write-Host "Installed $dst"

# Keep the "Run this program as an administrator" choice the user made on the old copy.
$layers = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers'
$old = (Get-ItemProperty $layers -ErrorAction SilentlyContinue).$src
if ($old -and $old -match 'RUNASADMIN') {
  if (-not (Test-Path $layers)) { New-Item $layers -Force | Out-Null }
  Set-ItemProperty $layers -Name $dst -Value $old
  Write-Host "Carried over compatibility flags: $old"
}

# Start menu shortcut, for this user.
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'PulseNotch.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $dst
$s.WorkingDirectory = $dir
$s.Description = 'PulseNotch - a dynamic island for Windows'
$s.Save()
Write-Host "Start menu shortcut: $lnk"
