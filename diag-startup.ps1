# Startup diagnostics for PulseNotch: what Windows has registered, whether it ran it at logon, and any crash.
$ErrorActionPreference = 'Continue'
$since = (Get-Date).AddDays(-7)
"=== Boots / logons (last 7 days) ==="
Get-WinEvent -FilterHashtable @{LogName='System'; Id=12; StartTime=$since} -ErrorAction SilentlyContinue | Select-Object -First 10 TimeCreated, Id, Message | Format-Table -AutoSize -Wrap | Out-String -Width 250
"Last boot: " + (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
"Fast startup (HiberbootEnabled): " + (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -ErrorAction SilentlyContinue).HiberbootEnabled
"=== HKCU Run ==="
Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' | Format-List | Out-String -Width 250
"=== HKLM Run (PulseNotch only) ==="
(Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).PSObject.Properties | Where-Object { $_.Value -like '*PulseNotch*' } | Format-List Name, Value | Out-String -Width 250
"=== StartupApproved (HKCU Run) ==="
$a = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' -ErrorAction SilentlyContinue
if ($a) { $a.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { "{0} = {1}" -f $_.Name, (($_.Value | ForEach-Object { '{0:X2}' -f $_ }) -join ' ') } }
"=== Startup folder ==="
Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup" -ErrorAction SilentlyContinue | Format-Table Name, Length, LastWriteTime | Out-String -Width 250
"=== Scheduled tasks mentioning PulseNotch ==="
Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { ($_.Actions | ForEach-Object { $_.Execute + ' ' + $_.Arguments }) -match 'PulseNotch' } | ForEach-Object {
  $t = $_; $i = $t | Get-ScheduledTaskInfo
  "Task: {0}{1}  State: {2}  LastRun: {3}  LastResult: 0x{4:X}" -f $t.TaskPath, $t.TaskName, $t.State, $i.LastRunTime, $i.LastTaskResult
  "  Action: " + (($t.Actions | ForEach-Object { $_.Execute + ' ' + $_.Arguments + ' (in ' + $_.WorkingDirectory + ')' }) -join '; ')
  "  Triggers: " + (($t.Triggers | ForEach-Object { $_.CimClass.CimClassName + ' enabled=' + $_.Enabled + ' delay=' + $_.Delay + ' user=' + $_.UserId }) -join '; ')
  "  RunLevel: " + $t.Principal.RunLevel + '  LogonType: ' + $t.Principal.LogonType + '  User: ' + $t.Principal.UserId
  "  OnlyOnAC: " + $t.Settings.DisallowStartIfOnBatteries + '  StopOnBattery: ' + $t.Settings.StopIfGoingOnBatteries + '  ExecLimit: ' + $t.Settings.ExecutionTimeLimit + '  OnlyIfIdle: ' + $t.Settings.RunOnlyIfIdle + '  NetworkOnly: ' + $t.Settings.RunOnlyIfNetworkAvailable
}
"=== Shell startup processing (Run key) ==="
Get-WinEvent -LogName 'Microsoft-Windows-Shell-Core/Operational' -MaxEvents 4000 -ErrorAction SilentlyContinue |
  Where-Object { $_.TimeCreated -gt $since -and $_.Id -in 9705,9706,9707,9708 -and ($_.Id -in 9705,9706 -or $_.Message -match 'PulseNotch') } |
  Select-Object -First 40 TimeCreated, Id, Message | Format-Table -AutoSize -Wrap | Out-String -Width 250
"=== Crashes (Application log) ==="
Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=$since; Id=1000,1001,1026} -ErrorAction SilentlyContinue |
  Where-Object { $_.Message -match 'PulseNotch' } | Select-Object -First 10 TimeCreated, Id, Message | Format-List | Out-String -Width 250
"=== Task Scheduler history for PulseNotch ==="
Get-WinEvent -LogName 'Microsoft-Windows-TaskScheduler/Operational' -MaxEvents 3000 -ErrorAction SilentlyContinue |
  Where-Object { $_.TimeCreated -gt $since -and $_.Message -match 'PulseNotch' } | Select-Object -First 20 TimeCreated, Id, Message | Format-Table -AutoSize -Wrap | Out-String -Width 250
"=== Exe ==="
Get-Item 'D:\Projects\PulseNotch\PulseNotch.exe' | Format-List FullName, Length, LastWriteTime | Out-String
"Zone.Identifier (downloaded mark): " + [bool](Get-Item 'D:\Projects\PulseNotch\PulseNotch.exe' -Stream Zone.Identifier -ErrorAction SilentlyContinue)
