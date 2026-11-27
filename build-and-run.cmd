@echo off
cd /d "%~dp0"
set LOG=%~dp0build-log.txt
echo --- build %date% %time% > "%LOG%"
taskkill /im PulseNotch.exe /f >> "%LOG%" 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" -SkipTests >> "%LOG%" 2>&1
echo BUILD EXIT %ERRORLEVEL% >> "%LOG%"
start "" "%~dp0PulseNotch.exe"
