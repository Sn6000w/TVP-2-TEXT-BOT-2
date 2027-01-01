@echo off
setlocal EnableExtensions
cd /d "%~dp0"
chcp 65001 >nul
title Budowanie TVP-2-TEXT-BOT-2.exe (v1.0.0)
echo ==================================================================
echo   TVP-2-TEXT-BOT-2 (v1.0.0) - BUDOWANIE PLIKU .EXE
echo ==================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [BLAD] Nie znaleziono Node.js! Zainstaluj Node.js LTS (v22 lub v24): https://nodejs.org/
    echo LUB uruchom bez budowania: Uruchom_Teraz_Bez_Budowania.bat
    pause
    exit /b 1
)

taskkill /F /IM TVP-2-TEXT-BOT-2.exe >nul 2>nul
set NODE_ENV=
set CSC_IDENTITY_AUTO_DISCOVERY=false
set WIN_CSC_LINK=
set FORCE_CODE_SIGN=false

if exist "dist_build" rmdir /s /q "dist_build" >nul 2>nul

echo [1/2] Instalowanie Electron 45, FFmpeg-static i electron-builder 26...
call npm install --include=dev --no-audit --no-fund
if %errorlevel% neq 0 (
    echo [BLAD] npm install nie powiodl sie.
    pause
    exit /b 1
)

echo.
echo [2/2] Kompilowanie TVP-2-TEXT-BOT-2.exe (x64)...
call npx --no-install electron-builder --win portable --x64 --publish never
if exist "dist_build\TVP-2-TEXT-BOT-2.exe" (
    echo [SUKCES] Gotowy plik: dist_build\TVP-2-TEXT-BOT-2.exe
    start "" "dist_build"
    pause
    exit /b 0
)

echo [INFO] Probuje tryb bez edycji zasobow (signAndEditExecutable=false)...
if exist "dist_build" rmdir /s /q "dist_build" >nul 2>nul
call npx --no-install electron-builder --win portable --x64 --publish never -c.win.signAndEditExecutable=false
if exist "dist_build\TVP-2-TEXT-BOT-2.exe" (
    echo [SUKCES] Gotowy plik: dist_build\TVP-2-TEXT-BOT-2.exe
    start "" "dist_build"
    pause
    exit /b 0
)

echo [INFO] Probuje tryb zapasowy (@electron/packager)...
call npx --yes @electron/packager . TVP-2-TEXT-BOT-2 --platform=win32 --arch=x64 --out=dist_build/packaged --overwrite --icon=build\icon.ico --ignore="^/(dist_build|assets/banner\.png|assets/badges|\.github)"
if exist "dist_build\packaged\TVP-2-TEXT-BOT-2-win32-x64\TVP-2-TEXT-BOT-2.exe" (
    echo [SUKCES] Gotowy plik: dist_build\packaged\TVP-2-TEXT-BOT-2-win32-x64\TVP-2-TEXT-BOT-2.exe
    start "" "dist_build\packaged\TVP-2-TEXT-BOT-2-win32-x64"
    pause
    exit /b 0
)

echo [BLAD] Budowa nie powiodla sie. Pobierz gotowy .EXE z GitHub Releases!
pause
exit /b 1
