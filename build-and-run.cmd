@echo off
rem PulseNotch runs as administrator (FPS counter), so closing and installing it needs admin too: ask once, up front.
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
cd /d "%~dp0"
set LOG=%~dp0build-log.txt
set INSTALL=%ProgramFiles%\PulseNotch
echo --- build %date% %time% > "%LOG%"
taskkill /im PulseNotch.exe /f >> "%LOG%" 2>&1
rem wait until the old one has really exited, so its exe can be replaced
:wait
tasklist /fi "imagename eq PulseNotch.exe" | find /i "PulseNotch.exe" >nul && (timeout /t 1 /nobreak >nul & goto wait)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" -SkipTests >> "%LOG%" 2>&1
echo BUILD EXIT %ERRORLEVEL% >> "%LOG%"
rem Install into Program Files: only administrators can change files there, so the
rem "start at sign-in as administrator" task can't be hijacked by swapping the exe.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" >> "%LOG%" 2>&1
echo INSTALL EXIT %ERRORLEVEL% >> "%LOG%"
if exist "%INSTALL%\PulseNotch.exe" (start "" "%INSTALL%\PulseNotch.exe") else (start "" "%~dp0PulseNotch.exe")
