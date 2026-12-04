# Prints the Windows network profile and whether PulseNotch's data files are encrypted (first 7 chars only).
Get-NetConnectionProfile | ForEach-Object { "network: $($_.Name) = $($_.NetworkCategory)" }
foreach ($f in 'data.json', 'reminders.json', 'clipboard-pins.json') {
  $p = Join-Path $env:APPDATA "PulseNotch\$f"
  if (Test-Path $p) { $t = Get-Content $p -Raw; "$f starts: " + $t.Substring(0, [Math]::Min(7, $t.Length)) } else { "$f : not present" }
}
Get-Content (Join-Path $env:APPDATA 'PulseNotch\pulsenotch.log') -Tail 400 | Select-String 'Network|LAN server|data.json|reminders|pins' | Select-Object -Last 8 | ForEach-Object { "log: $_" }
