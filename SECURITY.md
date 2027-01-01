# Polityka bezpieczeństwa i audyt 2×20 punktów (Security Policy)

Projekt **TVP-2-TEXT-BOT-2 (Pasek Życzeń PRO)** jest aplikacją lokalną (offline OCR PL `Tesseract 7` + `Electron 45` + `React 19`), bez własnego backendu, bez bazy danych i bez kont użytkowników.

---

## Pełna checklista bezpieczeństwa (oba zestawienia 20-punktowe)

| Wymaganie z checklisty | Status | Jak zostało zrealizowane w `TVP-2-TEXT-BOT-2` |
| :--- | :---: | :--- |
| **Hide API keys / Check env variables** | ✅ | Brak kluczy w kodzie i `.env` (`.env*` w `.gitignore`). Opcjonalny klucz Gemini użytkownika jest wysyłany wyłącznie w nagłówku HTTPS `x-goog-api-key` (nigdy w URL) i maskowany w logach/UI. |
| **Purge / Check Git secrets** | ✅ | Automatyczny skan sekretów (`AIza…`, `ghp_…`, `github_pat_…`, klucze prywatne) w `github_publish.ps1` i **GitHub Actions** przed każdym wydaniem. |
| **Encrypt sensitive data** | ✅ | Klucz Gemini API jest szyfrowany lokalnie przez **Windows DPAPI** (`safeStorage` → `gemini_key.enc`) w `.exe` lub **Web Crypto AES-GCM 256-bit** na Localhost. |
| **Enforce server-side auth & CSRF** | ✅ | `server.ps1`: kryptograficzny token per-sesję **`X-TVP2-Token`**, weryfikacja `Host` (`127.0.0.1:<port>`) i `Origin`. Electron IPC: `isTrustedSender` sprawdza `webContents` oraz `senderFrame.url`. |
| **Check CORS settings** | ✅ | Brak wildcard CORS (`*`). Wszystkie żądania z obcego `Origin` są odrzucane (`HTTP 403`). |
| **Check user permissions** | ✅ | Uprawnienia `media` (bez mikrofonu/audio) i `display-capture` są ograniczone wyłącznie do origin aplikacji; `geolocation`, `microphone` i `payment` są zablokowane. |
| **Block field tampering / Validate all input** | ✅ | Ścisła walidacja typów, długości i formatów wszystkich argumentów IPC i HTTP (`sourceId`, `repoSlug`, `filename`, nazwy zastrzeżone Windows `CON`/`PRN`/`NUL`/`COM1`–`LPT9`, rozmiary plików). Config zapisuje wyłącznie dozwolone pole `githubRepo`. |
| **Escape user content / XSS protection** | ✅ | Interfejs React auto-escapuje wszystkie dane, a cały moduł `dist/pro-addon.js` używa wyłącznie bezpiecznego DOM (`createElement`, `textContent`, zero `innerHTML`/`eval`). |
| **Restrict / Secure file uploads** | ✅ | Import `.txt` ogranicza rozszerzenie do `.txt`, rozmiar do **2 MB**, maks. **5000 linii** (i maks. 12 fraz do 80 znaków), pomija `#`. Auto-Updater weryfikuje **ZIP-Slip** (segmenty `..`, separator `\`, `null` byte, limit pobranego ZIP **45 MB** / po rozpakowaniu **85 MB**, podpis aplikacji `Pasek`/`TVP-2-TEXT-BOT-2`) oraz pobiera atomowo `.part` → `.zip`. Zapis wideo ≤ **600 MB**, PNG ≤ **25 MB** (z limitem strumieniowym). |
| **Rate limiting** | ✅ | Sliding-window Rate Limiter w lokalnym serwerze HTTP (`server.ps1`: 60 req / 10 s na `/api/`, `electron/main.cjs`: 600 req / 10 s na zasoby statyczne). |
| **Trim API responses** | ✅ | Limity odpowiedzi: GitHub JSON ≤ **2 MB**, paczka ZIP ≤ **45 MB**, JSON konfiguracji ≤ **4 KB**. `extractGeminiText()` odrzuca części wewnętrzne `thought: true` i przycina wynik. |
| **Add security headers** | ✅ | `Content-Security-Policy` (bez `'unsafe-eval'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`, `Cache-Control: no-store`. |
| **Force HTTPS** | ✅ | Zewnętrzne linki (`shell.openExternal`), API GitHub, pobieranie aktualizacji oraz Gemini API akceptują wyłącznie **`https://`** na jawnej allowliście hostów (brak downgrade do `http://`). |
| **Disable debug mode / Check prod settings** | ✅ | `devTools: !app.isPackaged`, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, brak serwowania source map `.map`, blokada dotfiles (`/.`), kontrola symlinków `fs.realpathSync`. |
| **Scan dependencies** | ✅ | **`npm audit --omit=dev --audit-level=high`** w GitHub Actions oraz **Dependabot** (`npm` + `github-actions`). |
| **Set spend cap** | ✅ | Wyraźna instrukcja w panelu Gemini AI i dokumentacji, aby ustawić darmowy tier lub limit wydatków (*Spend Cap*) w Google AI Studio dla własnego klucza API. |
| **Public DB key / Row-level security (RLS) / DB rules** | ➖ | *Nie dotyczy* — aplikacja nie posiada bazy danych ani backendu chmurowego. |
| **Parameterized queries / SQL injection** | ➖ | *Nie dotyczy* — brak SQL i brak bazy danych. |
| **Hash passwords / Secure session cookies / Admin routes / Bot protection / Rate limit login** | ➖ | *Nie dotyczy* — aplikacja desktopowa nie ma logowania, kont, haseł, cookies ani panelu administracyjnego. |

---

## Zgłaszanie podatności

Jeśli wykryjesz błąd bezpieczeństwa, utwórz zgłoszenie (bez podawania kluczy API ani danych osobowych) w zakładce **[Issues](https://github.com/Sn6000w/TVP-2-TEXT-BOT-2/issues)**.
