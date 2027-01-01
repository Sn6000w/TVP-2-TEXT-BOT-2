@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Wydaj Nowa Wersje na GitHub Releases (Sn6000w/TVP-2-TEXT-BOT-2)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0github_publish.ps1" -Mode release
echo.
pause
