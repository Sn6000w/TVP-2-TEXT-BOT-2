@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Publikowanie na GitHub (Sn6000w/TVP-2-TEXT-BOT-2)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0github_publish.ps1" -Mode first
echo.
pause
