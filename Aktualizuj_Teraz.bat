@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Automatyczna Aktualizacja TVP-2-TEXT-BOT-2 (v1.0.0)
taskkill /F /IM TVP-2-TEXT-BOT-2.exe >nul 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0updater.ps1"
echo.
pause
