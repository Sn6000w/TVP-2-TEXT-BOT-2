@echo off
cd /d "%~dp0"
chcp 65001 >nul
title Pasek Zyczen PRO - TVP-2-TEXT-BOT-2 v1.0.0 (Localhost)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
