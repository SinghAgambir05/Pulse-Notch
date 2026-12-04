@echo off
cd /d "%~dp0"
if not exist artifacts mkdir artifacts
set LOG=%~dp0artifacts\build-full-log.txt
echo --- full build %date% %time% > "%LOG%"
echo [execution policy] >> "%LOG%"
powershell -NoProfile -Command "Get-ExecutionPolicy -List | Out-String" >> "%LOG%" 2>&1
echo [PulseNotch running?] >> "%LOG%"
tasklist /fi "imagename eq PulseNotch.exe" >> "%LOG%" 2>&1
echo [powershell version] >> "%LOG%"
powershell -NoProfile -Command "$PSVersionTable.PSVersion.ToString()" >> "%LOG%" 2>&1
echo [build.ps1 with tests] >> "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%~dp0build.ps1' *>&1 | Out-String -Width 300" >> "%LOG%" 2>&1
echo BUILD EXIT %ERRORLEVEL% >> "%LOG%"
echo DONE >> "%LOG%"
