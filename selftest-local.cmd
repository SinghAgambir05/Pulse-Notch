@echo off
cd /d "%~dp0"
if not exist artifacts mkdir artifacts
set LOG=%~dp0artifacts\selftest-log.txt
echo --- selftest %date% %time% > "%LOG%"
rem 1) current exe, before the fix
start "" /wait "%~dp0PulseNotch.exe" --selftest
echo BEFORE EXIT %ERRORLEVEL% >> "%LOG%"
copy /y "%TEMP%\pulsenotch-selftest.json" "%~dp0artifacts\selftest-before.json" >> "%LOG%" 2>&1
rem 2) rebuild with the fix
taskkill /im PulseNotch.exe /f >> "%LOG%" 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" -SkipTests >> "%LOG%" 2>&1
echo BUILD EXIT %ERRORLEVEL% >> "%LOG%"
rem 3) new exe, after the fix
start "" /wait "%~dp0PulseNotch.exe" --selftest
echo AFTER EXIT %ERRORLEVEL% >> "%LOG%"
copy /y "%TEMP%\pulsenotch-selftest.json" "%~dp0artifacts\selftest-after.json" >> "%LOG%" 2>&1
start "" "%~dp0PulseNotch.exe"
echo DONE >> "%LOG%"
