# Co nowego — TVP-2-TEXT-BOT-2

Lista zmian dla aplikacji **Pasek Życzeń PRO (`TVP-2-TEXT-BOT-2`)**. Najnowszą wersję zawsze pobierzesz w zakładce **[Releases](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest)**.

---

## v1.0.5 — 2027-01-01
- **Oczyszczenie repozytorium i ciche automatyczne aktualizacje:**
  - Usunięto zbędne skrypty pomocnicze z repozytorium (`Opublikuj_Na_GitHub.bat`, `Wydaj_Nowa_Wersje_GitHub.bat`, `github_publish.ps1`, `Aktualizuj_Teraz.bat`, `updater.ps1`, `Zbuduj_EXE.bat`, `INSTRUKCJA.txt`) — w repozytorium i paczce zostają wyłącznie potrzebne pliki aplikacji i launcher `Uruchom_Teraz_Bez_Budowania.bat`.
  - Przełączono lokalny folder aktualizacji na **`Pobrane\TVP 2 #2 - Updates`** — bez tworzenia dodatkowych folderów ani zbędnych katalogów.
  - Wdrożono **w pełni automatyczną aktualizację w tle** (sprawdzenie 4 s po starcie + co 15 min oraz nasłuchiwanie `TVP 2 #2 - Updates` co 4 s) wraz z dynamicznym **hot-reloadem** `live_dist` w Electron (`startStaticServer` rozwiązuje aktywny katalog per żądanie) oraz pobieraniem z GitHub Releases wyłącznie do katalogu tymczasowego systemu (`os.tmpdir()` / `GetTempPath()`).

## v1.0.0 — 2027-01-01
- **Pierwsze wydanie `TVP-2-TEXT-BOT-2` (Pasek Życzeń PRO):**
  - Bazuje na silniku **`Pasek Życzeń`** (`React 19` + **`Electron 45.8.3`** + w 100% **offline Tesseract.js 7.0.0** z wbudowanymi rdzeniami WASM SIMD/RelaxedSIMD, polskim modelem `pol.traineddata.gz` oraz lokalnymi fontami *Manrope* i *Sora*).
  - **Pełny audyt i wzmocnienie bezpieczeństwa (checklisty 2×20 punktów):**
    - Dodano ścisłe nagłówki **CSP**, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin` oraz `Permissions-Policy`.
    - Wzmocniono wbudowany serwer `127.0.0.1` (`Host`/`Origin`, wyłącznie `GET`/`HEAD`, Rate Limiting, blokada `.map` i plików ukrytych `/.`, `fs.realpathSync` przeciwko symlink traversal).
    - Wymuszono **`https://`** (z allowlistą hostów) dla `shell.openExternal`, GitHub Updater i Gemini API; wyłączono `devTools` w wersji produkcyjnej (`!app.isPackaged`); włączono `webSecurity: true`, `allowRunningInsecureContent: false`, `sandbox: true` i `contextIsolation: true`.
    - Wzmocniono walidację IPC (`isTrustedSender` sprawdza także `senderFrame.url`), sanityzację nazw plików Windows oraz limity rozmiaru (`TXT ≤ 2 MB`, `PNG ≤ 25 MB`, `MP4 ≤ 600 MB`, `ZIP ≤ 45 MB`, `API JSON ≤ 2 MB`).
  - **Funkcje PRO przeniesione z `TVP-2-TEXT-BOT` (`dist/pro-addon.js` — 100% czysty DOM bez `innerHTML`):**
    - Wbudowany **FFmpeg (`ffmpeg-static 5.3.0`)**: automatyczny zapis nagranych klipów jako **`.mp4` (H.264/AAC)** do `Wideo\TVP2TextBot2`.
    - **Zrzut ekranu `.png`** jednym kliknięciem prosto z kamery, ekranu TVP VOD lub próbki.
    - **Import / Eksport list `.TXT`** (UTF-8 / Windows-1250, maks. 2 MB, pomijanie komentarzy `#`) z bezpośrednim dodawaniem do listy React.
    - **Opcjonalny Gemini 3.x Vision AI** (`gemini-flash-lite-latest`, `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`) z szyfrowanym kluczem (**Windows DPAPI** / **AES-GCM 256-bit**), nagłówkiem `x-goog-api-key`, `thinkingLevel: "low"`, filtrowaniem `thought: true` i maskowaniem sekretów.
    - **Auto-Updater** (GitHub Releases przez HTTPS + lokalny folder `Pobrane\TVP 2 Bot 2 Update`, atomowe `.part` → `.zip`, ochrona **ZIP-Slip**) oraz skrypty `Uruchom_Teraz_Bez_Budowania.bat`, `Zbuduj_EXE.bat`, `Aktualizuj_Teraz.bat`, `Opublikuj_Na_GitHub.bat` i `Wydaj_Nowa_Wersje_GitHub.bat`.
  - **Nowa ikona i oprawa wizualna (styl `YT-Nexus-Hub`):**
    - Wygenerowano nową ikonę Liquid Glass (bursztyn → koral → indygo z celownikiem i gwiazdką: `assets/icon.png`, `electron/icon.png`, 7-warstwowe `assets/tvp2_bot2.ico` i `build/icon.ico`), baner `assets/banner.png` (`2560×720`), zestaw badge'y Retina (`assets/badges/*.png`), gradientowy przycisk pobierania oraz `version.json`.
  - **Automatyczny pipeline GitHub Actions (`build-windows.yml`):** walidacja UTF-8 bez BOM, `node --check`, parser PowerShell, skan sekretów, `npm audit --omit=dev --audit-level=high` oraz 3-stopniowy build Windows portable `.EXE` z wbudowaną ikoną.
