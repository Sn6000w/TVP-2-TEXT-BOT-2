<div align="center">

<img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/banner.png" alt="TVP-2-TEXT-BOT-2 — Pasek Życzeń PRO" width="100%"/>

<br/><br/>

<a href="https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/version.png" alt="Wersja v1.0.0" height="32"/></a>
<a href="https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/windows.png" alt="Windows 10 / 11" height="32"/></a>
<a href="https://www.electronjs.org/"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/electron.png" alt="Electron v45 + Tesseract 7" height="32"/></a>
<a href="https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/releases.png" alt="GitHub Releases" height="32"/></a>
<a href="LICENSE"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/license.png" alt="Licencja MIT" height="32"/></a>

<br/><br/>

**Pasek Życzeń PRO (`TVP-2-TEXT-BOT-2`) — nowoczesny bot offline do odczytu przewijanych pozdrowień z telewizora i TVP VOD dla Windows.**<br/>
Wbudowany **polski OCR offline (`Tesseract 7` + WASM)**, automatyczne nagrywanie klipów do **MP4 (FFmpeg H.264)**, zrzuty `.png`, import `.txt`, opcjonalny **Gemini 3.x AI** oraz wzmocnione bezpieczeństwo.

<br/>

<a href="https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest"><img src="https://raw.githubusercontent.com/Sn6000w/TVP-2-TEXT-BOT-2/main/assets/badges/download-btn.png" alt="Pobierz najnowszą wersję" height="48"/></a>

<br/>

[Lista zmian](CHANGELOG.md)
&nbsp;&nbsp;•&nbsp;&nbsp;
[Wszystkie wydania](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases)
&nbsp;&nbsp;•&nbsp;&nbsp;
[Polityka bezpieczeństwa](SECURITY.md)
&nbsp;&nbsp;•&nbsp;&nbsp;
[Zgłoś problem](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/issues)

</div>

---

## Co potrafi aplikacja?

- **100% offline OCR PL (`Tesseract 7` + WASM + `pol.traineddata.gz`)** — nie wymaga pobierania modeli z internetu ani kluczy API. Skleja kolejne odczyty w ciągły tekst i wykrywa frazy nawet przy drobnych literówkach OCR (`DUŻE` = `małe`, bez wrażliwości na polskie znaki).
- **3 źródła obrazu na żywo** — **Kamera** (skierowana na telewizor), **Ekran** (okno z TVP VOD / cały monitor) oraz wbudowana **Próbka** testowa z animowanym paskiem życzeń.
- **Auto-nagrywanie i zapis do MP4 (FFmpeg H.264)** — po trafieniu frazy aplikacja automatycznie nagrywa moment, a wbudowany **FFmpeg** zapisuje klip jako `.mp4` w folderze `Wideo\TVP2TextBot2`. Obok możesz zapisać zrzut `.png` jednym kliknięciem.
- **Funkcje PRO przeniesione z [TVP-2-TEXT-BOT](https://github.com/Sn6000w/TVP-2-TEXT-BOT)** — import/eksport list fraz `.TXT` (UTF-8 / Windows-1250), dolny pasek narzędzi PRO, szyfrowany **Gemini 3.x Vision AI** (opcjonalny pomocniczy odczyt klatki) oraz **Auto-Updater z GitHub Releases**.
- **Utwardzone bezpieczeństwo (audyt 2×20 punktów)** — ścisłe **CSP**, nagłówki bezpieczeństwa (`nosniff`, `DENY`, `CORP`, `Permissions-Policy`), wyłącznie `HTTPS`, szyfrowanie klucza (**Windows DPAPI** / **AES-GCM 256-bit**), `Host`/`Origin`/CSRF (`X-TVP2-Token`), Rate Limiting, ochrona **ZIP-Slip**, blokada `.map`/dotfiles/symlinków i wyłączone DevTools w produkcji. Szczegóły w **[SECURITY.md](SECURITY.md)**.
- **Działa lokalnie i prywatnie** — obraz, nagrania, frazy i odczytany tekst zostają wyłącznie na Twoim komputerze.

---

## Skrypty i narzędzia w paczce

| Plik | Funkcja | Co robi |
| :--- | :--- | :--- |
| `Uruchom_Teraz_Bez_Budowania.bat` | **Start na Localhost** | Uruchamia aplikację bez instalacji Node.js (z CSRF, CSP, FFmpeg i updaterem) |
| `Zbuduj_EXE.bat` | **Budowa `.exe`** | Buduje przenośny plik `TVP-2-TEXT-BOT-2.exe` z ikoną i FFmpeg |
| `Aktualizuj_Teraz.bat` | **Auto-Updater 1-klik** | Pobiera najnowszą wersję z GitHub Releases lub `Pobrane\TVP 2 Bot 2 Update` |
| `Opublikuj_Na_GitHub.bat` | **Publikacja GitHub** | Skanuje sekrety i wysyła kod (UTF-8 bez BOM) na repozytorium |
| `Wydaj_Nowa_Wersje_GitHub.bat` | **Nowe wydanie** | Podbija wersję w plikach i uruchamia automatyczny Release (`.exe` + `.zip`) |

**Obsługiwane źródła transmisji:** Kamera / telefon / laptop, TVP VOD (Chrome, Edge, Opera, Firefox, cały ekran Windows 10/11), wbudowana Próbka.

---

## Jak zainstalować?

1. Pobierz najnowszą wersję ze strony **[Releases](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest)**:
   - gotowy plik **`TVP-2-TEXT-BOT-2.exe`** (zawiera offline Tesseract 7 PL, FFmpeg i ikonę — wystarczy uruchomić), **albo**
   - pełną paczkę **`TVP-2-TEXT-BOT-2-v1.0.0.zip`** (rozpakuj i uruchom **`Uruchom_Teraz_Bez_Budowania.bat`**).
2. Wybierz źródło (**Kamera**, **Ekran** z TVP VOD albo **Próbka**) i dopasuj ramkę do przewijanego paska.
3. Dodaj frazy ręcznie lub kliknij **Import .TXT** w dolnym pasku PRO i uruchom bota.

> **Wymagania:** Windows 10 lub Windows 11. Opcjonalny podgląd klatki przez **Gemini 3.x Vision AI** wymaga własnego klucza z [Google AI Studio](https://aistudio.google.com/apikey) (zalecane ustawienie darmowego tieru lub limitu wydatków *Spend Cap*).

---

## Nowe wersje i aktualizacje

- **Nowe wersje:** zawsze dostępne w zakładce **[Releases](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/releases/latest)**. Kliknij **PRO & Bezpieczeństwo** w dolnym pasku aplikacji albo uruchom **`Aktualizuj_Teraz.bat`** — pobierze paczkę przez `HTTPS`, zweryfikuje ją (`ZIP-Slip`, atomowe `.part` → `.zip`) i zaktualizuje aplikację.
- **Aktualizacja offline:** wrzuć pobrany plik `.zip` do folderu `Pobrane\TVP 2 Bot 2 Update`.

<details>
<summary><b>Chcesz samodzielnie zbudować plik <code>.exe</code> na swoim komputerze?</b></summary>

<br/>

1. Zainstaluj bezpłatny **[Node.js LTS](https://nodejs.org/)** (v22 lub v24).
2. Rozpakuj paczkę i uruchom **`Zbuduj_EXE.bat`**.
3. Gotowy plik pojawi się w `dist_build\TVP-2-TEXT-BOT-2.exe` (lub w trybie zapasowym `dist_build\packaged\TVP-2-TEXT-BOT-2-win32-x64\TVP-2-TEXT-BOT-2.exe`).

</details>

---

## Najczęstsze pytania (FAQ)

<details>
<summary><b>Dlaczego antywirus czasem ostrzega przed niepodpisanym plikiem <code>.exe</code> lub <code>.bat</code>?</b></summary>

<br/>

Ponieważ projekt jest darmowym oprogramowaniem open-source bez płatnego certyfikatu EV/OV Code Signing, Windows SmartScreen lub heurystyczne skanery mogą wyświetlić ostrzeżenie przed nieznanym wydawcą. Cały kod (`electron/`, `dist/pro-addon.js`, `server.ps1`, `updater.ps1`) jest jawny — możesz też uruchamiać aplikację przez `Uruchom_Teraz_Bez_Budowania.bat` albo zbudować `.exe` samodzielnie.

</details>

<details>
<summary><b>Czym różni się <code>TVP-2-TEXT-BOT-2</code> od <code>TVP-2-TEXT-BOT</code>?</b></summary>

<br/>

- **[TVP-2-TEXT-BOT](https://github.com/Sn6000w/TVP-2-TEXT-BOT)** (*Sylwester Ticker Hunter PRO*) to bot wyspecjalizowany w górnym pasku TVP2 (detekcja złotych logo `[2]…[2]`, bufor Pre-Roll 5 s wstecz, zrzut dokładnie na `X = 50%`, hybryda 3-torowa).
- **`TVP-2-TEXT-BOT-2`** (*Pasek Życzeń PRO*) bazuje na nowoczesnym UI `React 19` + **`Electron 45`** z wbudowanym **100% offline Tesseract 7 PL** (działa także z kamerą skierowaną na telewizor bez internetu), wzbogacony o FFmpeg MP4, import `.TXT`, szyfrowany Gemini 3.x AI oraz Auto-Update z GitHub Releases.

</details>

---

## Licencja

Projekt udostępniany na licencji **[MIT](LICENSE)** — możesz go swobodnie używać, modyfikować i rozwijać.
