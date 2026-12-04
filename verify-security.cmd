@echo off
rem Rebuilds, installs to Program Files, then runs the self-test on the installed copy.
rem Results land in artifacts\ (selftest-security.json, startup-task.xml, verify-log.txt).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
if not exist artifacts mkdir artifacts
set VLOG=%~dp0artifacts\verify-log.txt
call "%~dp0build-and-run.cmd"
echo --- verify %date% %time% > "%VLOG%"
type "%~dp0build-log.txt" >> "%VLOG%"
timeout /t 8 /nobreak >nul
tasklist /fi "imagename eq PulseNotch.exe" /v >> "%VLOG%" 2>&1
taskkill /im PulseNotch.exe /f >> "%VLOG%" 2>&1
timeout /t 2 /nobreak >nul
del "%TEMP%\pulsenotch-selftest.json" >nul 2>&1
start "" /wait "%ProgramFiles%\PulseNotch\PulseNotch.exe" --selftest
echo SELFTEST EXIT %ERRORLEVEL% >> "%VLOG%"
copy /y "%TEMP%\pulsenotch-selftest.json" "%~dp0artifacts\selftest-security.json" >> "%VLOG%" 2>&1
schtasks /query /tn PulseNotch /xml > "%~dp0artifacts\startup-task.xml" 2>&1
powershell -NoProfile -Command "(Get-Item \"$env:ProgramFiles\PulseNotch\PulseNotch.exe\").VersionInfo | Format-List CompanyName,ProductName,FileDescription,FileVersion,LegalCopyright; Get-Acl \"$env:ProgramFiles\PulseNotch\" | Format-List AccessToString" >> "%VLOG%" 2>&1
start "" "%ProgramFiles%\PulseNotch\PulseNotch.exe"
timeout /t 6 /nobreak >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0verify-data.ps1" >> "%VLOG%" 2>&1
echo DONE >> "%VLOG%"
