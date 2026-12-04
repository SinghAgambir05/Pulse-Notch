@echo off
cd /d "%~dp0"
if not exist artifacts mkdir artifacts
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diag-startup.ps1" > "%~dp0artifacts\startup-report.txt" 2>&1
