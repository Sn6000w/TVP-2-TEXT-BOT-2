'use strict';

/*
 * Pasek Życzeń PRO (TVP-2-TEXT-BOT-2 v1.0.5) — Moduł rozszerzeń PRO
 * - 100% czysty DOM (zero innerHTML / zero eval / zero dynamic HTML)
 * - Import / Eksport .TXT (UTF-8 / Windows-1250, maks. 2 MB, pomija komentarze #)
 * - Auto-Zapis nagrań jako MP4 (FFmpeg H.264) + Zrzut ekranu PNG jednym kliknięciem
 * - Szyfrowany klucz Gemini 3.x AI (Windows DPAPI / AES-GCM 256-bit, x-goog-api-key)
 * - Auto-Update z GitHub Releases (HTTPS + ochrona ZIP-Slip + lokalny folder aktualizacji)
 * - Podgląd statusu bezpieczeństwa aplikacji
 */
(() => {
  const APP_VERSION = '1.0.5';
  const DEFAULT_REPO = 'Sn6000w/TVP-2-TEXT-BOT-2';
  const REPO_SLUG_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
  const MAX_TXT_BYTES = 2 * 1024 * 1024;
  const MAX_TXT_LINES = 5000;
  const MAX_PHRASES_UI = 12;
  const MAX_PHRASE_LEN = 80;

  const isElectron = Boolean(window.tvp2Pro && window.tvp2Pro.isDesktop);
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  const hasLocalServer = !isElectron && window.location.protocol === 'http:' && (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');

  const GEMINI_MODELS = [
    { value: 'models/gemini-flash-lite-latest', label: 'gemini-flash-lite-latest (najszybszy)' },
    { value: 'models/gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite' },
    { value: 'models/gemini-3.6-flash', label: 'gemini-3.6-flash' },
    { value: 'models/gemini-3.8-flash', label: 'gemini-3.8-flash' },
    { value: 'models/gemini-flash-latest', label: 'gemini-flash-latest' },
  ];

  let autoSaveMp4 = true;
  let lastVideoBlob = null;
  let lastVideoMime = '';
  let cachedRepo = DEFAULT_REPO;
  let hasFfmpeg = false;
  let toastTimer = null;

  try {
    const savedAuto = localStorage.getItem('tvp2pro_autosave_mp4');
    if (savedAuto === '0') autoSaveMp4 = false;
  } catch { /* ignore */ }

  function getCsrfHeaders() {
    const meta = document.querySelector('meta[name="tvp2-csrf"]');
    return meta && meta.content ? { 'X-TVP2-Token': meta.content } : {};
  }

  function sanitizeError(msg) {
    let out = String(msg || 'Nieznany błąd');
    const keyInput = document.getElementById('tvp2pro-gemini-key');
    const curKey = keyInput ? keyInput.value.trim() : '';
    if (curKey && curKey.length >= 8) out = out.split(curKey).join('[UKRYTY_KLUCZ]');
    out = out.replace(/AIza[0-9A-Za-z_-]{15,}/g, '[UKRYTY_KLUCZ]');
    out = out.replace(/([?&]key=)[^&\s]+/gi, '$1[UKRYTY_KLUCZ]');
    return out;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === 'string') node.textContent = text;
    return node;
  }

  function makeBtn(label, className, onClick, title) {
    const b = el('button', `tvp2pro-btn ${className || ''}`.trim(), label);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  function getTimestamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  }

  function assertHttps(urlStr) {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') throw new Error('Dozwolone są wyłącznie szyfrowane połączenia HTTPS.');
    return u.toString();
  }

  function openHttpsLink(urlStr) {
    try {
      const safe = assertHttps(urlStr);
      if (isElectron && window.tvp2Pro.openExternalHttps) {
        window.tvp2Pro.openExternalHttps(safe);
      } else {
        window.open(safe, '_blank', 'noopener,noreferrer');
      }
    } catch { /* ignore */ }
  }

  // ========= Szyfrowany magazyn klucza Gemini (DPAPI / AES-GCM 256-bit) =========
  async function getBrowserCryptoKey() {
    let rawSeed = localStorage.getItem('tvp2pro_vault_seed');
    if (!rawSeed) {
      const buf = new Uint8Array(32);
      crypto.getRandomValues(buf);
      rawSeed = btoa(String.fromCharCode(...buf));
      localStorage.setItem('tvp2pro_vault_seed', rawSeed);
    }
    const keyBytes = Uint8Array.from(atob(rawSeed), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }

  async function saveGeminiKey(keyText) {
    const clean = String(keyText || '').trim().slice(0, 256);
    if (isElectron && window.tvp2Pro.saveSecureKey) {
      const res = await window.tvp2Pro.saveSecureKey(clean);
      try { localStorage.removeItem('tvp2pro_enc_key'); } catch { /* ignore */ }
      return res;
    }
    if (!clean) {
      try { localStorage.removeItem('tvp2pro_enc_key'); } catch { /* ignore */ }
      return { ok: true, encrypted: true };
    }
    if (window.crypto && window.crypto.subtle) {
      const ck = await getBrowserCryptoKey();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const enc = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, ck, new TextEncoder().encode(clean));
      localStorage.setItem('tvp2pro_enc_key', JSON.stringify({
        iv: btoa(String.fromCharCode(...iv)),
        ct: btoa(String.fromCharCode(...new Uint8Array(enc))),
      }));
      return { ok: true, encrypted: true };
    }
    sessionStorage.setItem('tvp2pro_sess_key', clean);
    return { ok: true, encrypted: false };
  }

  async function loadGeminiKey() {
    try {
      if (isElectron && window.tvp2Pro.loadSecureKey) {
        const k = await window.tvp2Pro.loadSecureKey();
        if (k) return k;
      }
      const packed = localStorage.getItem('tvp2pro_enc_key');
      if (packed && window.crypto && window.crypto.subtle) {
        const obj = JSON.parse(packed);
        const iv = Uint8Array.from(atob(obj.iv), (c) => c.charCodeAt(0));
        const ct = Uint8Array.from(atob(obj.ct), (c) => c.charCodeAt(0));
        const ck = await getBrowserCryptoKey();
        const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, ck, ct);
        return new TextDecoder().decode(dec);
      }
      return sessionStorage.getItem('tvp2pro_sess_key') || '';
    } catch {
      return '';
    }
  }

  // ========= Powiadomienia Toast =========
  let toastEl = null;
  function showToast(msg, kind = '') {
    if (!toastEl) return;
    toastEl.textContent = sanitizeError(msg);
    toastEl.className = `tvp2pro-toast is-show ${kind ? `is-${kind}` : ''}`.trim();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-show');
    }, 5200);
  }

  // ========= Zrzut ekranu PNG & zapis MP4 =========
  function getActiveMediaElement() {
    const vid = document.querySelector('video.stage-video');
    if (vid && vid.videoWidth > 0 && vid.videoHeight > 0) return { el: vid, w: vid.videoWidth, h: vid.videoHeight };
    const cvs = document.querySelector('canvas.stage-canvas');
    if (cvs && cvs.width > 0 && cvs.height > 0) return { el: cvs, w: cvs.width, h: cvs.height };
    return null;
  }

  function dataUrlToBlob(dataUrl) {
    const idx = String(dataUrl || '').indexOf(',');
    if (idx === -1) throw new Error('Nieprawidłowy obraz PNG.');
    const binStr = atob(dataUrl.slice(idx + 1));
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) bytes[i] = binStr.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  }

  async function saveScreenshotPng() {
    const media = getActiveMediaElement();
    if (!media) {
      showToast('Włącz najpierw kamerę, ekran TVP VOD lub próbkę.', 'err');
      return;
    }
    const c = document.createElement('canvas');
    c.width = media.w;
    c.height = media.h;
    const ctx = c.getContext('2d');
    ctx.drawImage(media.el, 0, 0, media.w, media.h);
    const dataUrl = c.toDataURL('image/png');
    const filename = `TVP2Bot2_${getTimestamp()}.png`;

    if (isElectron && window.tvp2Pro.saveImagePng) {
      const res = await window.tvp2Pro.saveImagePng(filename, dataUrl.split(',')[1]);
      if (res && res.ok) showToast(`Zapisano zrzut PNG: ${res.path}`, 'ok');
      else showToast(`Błąd zapisu PNG: ${res?.error || 'nieznany'}`, 'err');
      return;
    }
    if (hasLocalServer) {
      try {
        const resp = await fetch('/api/save-image-png', {
          method: 'POST',
          headers: { ...getCsrfHeaders(), 'Content-Type': 'application/octet-stream', 'X-TVP2-Filename': filename },
          body: dataUrlToBlob(dataUrl),
        });
        const res = resp.ok ? await resp.json() : null;
        if (res && res.ok) {
          showToast(`Zapisano zrzut PNG: ${res.path}`, 'ok');
          return;
        }
      } catch { /* fallback to download */ }
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Pobrano zrzut ekranu: ${filename}`, 'ok');
  }

  async function saveVideoBlobAsMp4(blob, mimeType, silentIfDisabled = false) {
    if (!blob || blob.size < 1024) return;
    if (silentIfDisabled && !autoSaveMp4) return;
    const isNativeMp4 = /mp4/i.test(mimeType || blob.type || '');
    const ext = (isElectron || hasFfmpeg || isNativeMp4) ? 'mp4' : 'webm';
    const filename = `TVP2Bot2_${getTimestamp()}.${ext}`;

    if (isElectron && window.tvp2Pro.saveVideoMp4) {
      showToast('Zapisuję nagranie na dysku (FFmpeg H.264 MP4)...');
      try {
        const arr = new Uint8Array(await blob.arrayBuffer());
        const res = await window.tvp2Pro.saveVideoMp4(filename, arr, isNativeMp4);
        if (res && res.ok) {
          showToast(`Zapisano nagranie${res.converted ? ' (MP4 H.264)' : ''}: ${res.path}`, 'ok');
        } else {
          showToast(`Błąd zapisu nagrania: ${res?.error || 'nieznany'}`, 'err');
        }
      } catch (err) {
        showToast(`Błąd zapisu MP4: ${err.message}`, 'err');
      }
      return;
    }

    if (hasLocalServer) {
      showToast('Zapisuję nagranie przez lokalny serwer...');
      try {
        const resp = await fetch('/api/save-video-mp4', {
          method: 'POST',
          headers: {
            ...getCsrfHeaders(),
            'Content-Type': 'application/octet-stream',
            'X-TVP2-Filename': filename,
            'X-TVP2-Native-Mp4': isNativeMp4 ? '1' : '0',
          },
          body: blob,
        });
        const res = resp.ok ? await resp.json() : null;
        if (res && res.ok) {
          showToast(`Zapisano na dysku (${String(res.ext || 'mp4').toUpperCase()}): ${res.path}`, 'ok');
          return;
        }
      } catch { /* ignore */ }
    }

    if (!silentIfDisabled) {
      showToast('Uruchom wersję .EXE lub Uruchom_Teraz_Bez_Budowania.bat, aby zapisać bezpośrednio do MP4.', 'err');
    }
  }

  // Bezpieczne przechwycenie nowo utworzonych klipów wideo (Blob video/*) dla auto-zapisu MP4
  const origCreateObjectURL = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (obj) => {
    const out = origCreateObjectURL(obj);
    try {
      if (obj instanceof Blob && String(obj.type || '').startsWith('video/') && obj.size >= 1024) {
        lastVideoBlob = obj;
        lastVideoMime = obj.type || '';
        setTimeout(() => {
          if (autoSaveMp4 && (isElectron || hasLocalServer)) {
            saveVideoBlobAsMp4(obj, lastVideoMime, true);
          }
        }, 250);
      }
    } catch { /* ignore */ }
    return out;
  };

  // ========= Import / Eksport .TXT z bezpośrednim wstrzyknięciem do pola React =========
  function pushPhraseToReactInput(phraseText) {
    const input = document.getElementById('phrase');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (!setter) return false;
    setter.call(input, phraseText);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    return true;
  }

  function importLinesToApp(lines, label) {
    const clean = [];
    const seen = new Set();
    for (const raw of lines.slice(0, MAX_TXT_LINES)) {
      const line = String(raw || '')
        .replace(/^\uFEFF/, '')
        .replace(/[\x00-\x1F\x7F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_PHRASE_LEN);
      if (!line || line.length < 2 || line.startsWith('#')) continue;
      const key = line.toLocaleLowerCase('pl-PL');
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(line);
      if (clean.length >= MAX_PHRASES_UI) break;
    }
    if (!clean.length) {
      showToast('Plik nie zawiera żadnych prawidłowych fraz (min. 2 znaki, bez #).', 'err');
      return;
    }
    let idx = 0;
    const addNext = () => {
      if (idx >= clean.length) {
        showToast(`Zaimportowano ${clean.length} fraz (${label}).`, 'ok');
        return;
      }
      pushPhraseToReactInput(clean[idx]);
      idx += 1;
      setTimeout(addNext, 70);
    };
    addNext();
  }

  function handleTxtImport(file) {
    if (!file) return;
    if (!String(file.name || '').toLowerCase().endsWith('.txt')) {
      showToast('Dozwolone są wyłącznie pliki tekstowe (.txt).', 'err');
      return;
    }
    if (file.size > MAX_TXT_BYTES) {
      showToast('Maksymalny rozmiar pliku .txt to 2 MB.', 'err');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const txt = String(ev.target?.result || '');
      if (txt.includes('\uFFFD')) {
        const r2 = new FileReader();
        r2.onload = (ev2) => importLinesToApp(String(ev2.target?.result || '').split(/\r?\n/), `${file.name}, Win-1250`);
        r2.onerror = () => showToast('Błąd odczytu pliku .txt (Win-1250).', 'err');
        r2.readAsText(file, 'windows-1250');
        return;
      }
      importLinesToApp(txt.split(/\r?\n/), file.name);
    };
    reader.onerror = () => showToast('Błąd odczytu pliku .txt.', 'err');
    reader.readAsText(file, 'UTF-8');
  }

  function exportPhrasesToTxt() {
    const items = [...document.querySelectorAll('.phrase-item-text')].map((n) => n.textContent.trim()).filter(Boolean);
    if (!items.length) {
      showToast('Lista fraz jest pusta.', 'err');
      return;
    }
    const blob = new Blob([items.join('\r\n')], { type: 'text/plain;charset=utf-8' });
    const url = origCreateObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'moje_pozdrowienia_tvp2.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Wyeksportowano ${items.length} fraz do pliku .TXT.`, 'ok');
  }

  // ========= Gemini 3.x Vision AI (opcjonalny odczyt klatki z szyfrowanym kluczem) =========
  function extractGeminiText(data) {
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    return parts
      .filter((p) => p && !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join(' ')
      .trim();
  }

  async function runGeminiFrameRead(outputEl) {
    const media = getActiveMediaElement();
    if (!media) {
      outputEl.textContent = 'Włącz najpierw kamerę, ekran TVP VOD lub próbkę.';
      return;
    }
    const apiKey = document.getElementById('tvp2pro-gemini-key')?.value.trim() || '';
    if (!apiKey) {
      outputEl.textContent = 'Wklej najpierw własny klucz API z aistudio.google.com/apikey.';
      return;
    }
    const modelSel = document.getElementById('tvp2pro-gemini-model')?.value || 'models/gemini-flash-lite-latest';
    outputEl.textContent = '⏳ Odczytuję aktualną klatkę przez Gemini Vision AI (HTTPS)...';

    const scale = Math.min(1.0, 1280 / media.w);
    const c = document.createElement('canvas');
    c.width = Math.max(64, Math.round(media.w * scale));
    c.height = Math.max(36, Math.round(media.h * scale));
    c.getContext('2d').drawImage(media.el, 0, 0, c.width, c.height);
    const b64 = c.toDataURL('image/jpeg', 0.78).split(',')[1];

    const payload = {
      contents: [{
        parts: [
          { text: 'Odczytaj wyłącznie tekst z przewijanego paska życzeń/pozdrowień widocznego na obrazie (z zachowaniem polskich znaków ĄĆĘŁŃÓŚŹŻ i wykrzykników). Jeśli nie widzisz paska, napisz krótko: Brak paska.' },
          { inlineData: { mimeType: 'image/jpeg', data: b64 } },
        ],
      }],
      generationConfig: {
        maxOutputTokens: 512,
        thinkingConfig: { thinkingLevel: 'low' },
      },
    };

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 14000);
    try {
      const url = assertHttps(`https://generativelanguage.googleapis.com/v1beta/${modelSel}:generateContent`);
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        let msg = `HTTP ${resp.status}`;
        try {
          const j = await resp.json();
          if (j?.error?.message) msg += `: ${j.error.message}`;
        } catch { /* ignore */ }
        outputEl.textContent = `❌ Błąd Gemini: ${sanitizeError(msg)}`;
        return;
      }
      const data = await resp.json();
      const text = extractGeminiText(data);
      outputEl.textContent = text ? `✅ Gemini (${modelSel.replace('models/', '')}): ${text}` : 'Brak odczytanego tekstu.';
    } catch (err) {
      outputEl.textContent = `❌ ${sanitizeError(err?.name === 'AbortError' ? 'Przekroczono czas odpowiedzi (14 s).' : err.message)}`;
    } finally {
      clearTimeout(timer);
    }
  }

  // ========= Auto-Update GitHub Releases =========
  async function checkGithubUpdate(statusEl, installBtn, silent) {
    const repoInput = document.getElementById('tvp2pro-repo-input');
    const repoVal = repoInput ? repoInput.value.trim() : cachedRepo;
    if (!silent && statusEl) statusEl.textContent = '⏳ Sprawdzam wydania GitHub (HTTPS)...';
    if (installBtn) installBtn.disabled = true;

    try {
      let info = null;
      if (isElectron && window.tvp2Pro.checkGithubUpdate) {
        info = await window.tvp2Pro.checkGithubUpdate(repoVal);
      } else if (hasLocalServer) {
        const qs = repoVal ? `?repo=${encodeURIComponent(repoVal)}` : '';
        const resp = await fetch(`/api/github-check${qs}`, { headers: getCsrfHeaders(), cache: 'no-store' });
        info = await resp.json();
      } else if (isHttp && REPO_SLUG_RE.test(repoVal)) {
        const resp = await fetch(assertHttps(`https://api.github.com/repos/${repoVal}/releases/latest`), { cache: 'no-store' });
        if (resp.ok) {
          const rel = await resp.json();
          info = {
            ok: true,
            repo: repoVal,
            currentVersion: APP_VERSION,
            latestTag: rel.tag_name || '',
            hasUpdate: String(rel.tag_name || '').replace(/^v/, '') !== APP_VERSION,
            htmlUrl: rel.html_url || `https://github.com/${repoVal}/releases`,
          };
        }
      }

      if (!info || !info.ok) {
        if (!silent && statusEl) statusEl.textContent = `❌ ${sanitizeError(info?.error || 'Nie udało się sprawdzić wydań GitHub.')}`;
        return;
      }

      if (info.hasUpdate) {
        const msg = `🎉 Dostępna nowa wersja: ${info.latestTag} (obecna: v${info.currentVersion})`;
        if (statusEl) statusEl.textContent = msg;
        if (installBtn && (isElectron || hasLocalServer)) installBtn.disabled = false;
        if (silent && (isElectron || hasLocalServer)) {
          showToast(`🔄 Aktualizuję automatycznie do ${info.latestTag}...`, 'ok');
          await installGithubUpdate(statusEl, installBtn, true);
          return;
        }
        showToast(msg, 'ok');
      } else if (!silent && statusEl) {
        statusEl.textContent = `✅ Masz najnowszą wersję (v${info.currentVersion} • GitHub: ${info.latestTag || 'v' + APP_VERSION}).`;
      }
    } catch (err) {
      if (!silent && statusEl) statusEl.textContent = `❌ ${sanitizeError(err.message)}`;
    }
  }

  async function installGithubUpdate(statusEl, installBtn, silent) {
    const repoInput = document.getElementById('tvp2pro-repo-input');
    const repoVal = repoInput ? repoInput.value.trim() : cachedRepo;
    if (installBtn) installBtn.disabled = true;
    if (statusEl) statusEl.textContent = '⬇️ Pobieram aktualizację (HTTPS + kontrola ZIP-Slip)...';
    try {
      let res = null;
      if (isElectron && window.tvp2Pro.installGithubUpdate) {
        res = await window.tvp2Pro.installGithubUpdate(repoVal);
      } else if (hasLocalServer) {
        const qs = repoVal ? `?repo=${encodeURIComponent(repoVal)}` : '';
        const resp = await fetch(`/api/github-install${qs}`, { headers: getCsrfHeaders(), cache: 'no-store' });
        res = await resp.json();
      }
      if (res && res.ok && res.updated) {
        if (statusEl) statusEl.textContent = `✅ Zainstalowano ${res.latestTag || 'nową wersję'}! Przeładowuję...`;
        showToast(`✅ Zaktualizowano automatycznie do ${res.latestTag || 'nowej wersji'}!`, 'ok');
        if (!isElectron) {
          setTimeout(() => {
            window.location.href = `/?updatedFrom=${encodeURIComponent('GitHub ' + (res.latestTag || ''))}&v=${Date.now()}`;
          }, 600);
        }
      } else if (res && res.skippedOlder) {
        if (statusEl) statusEl.textContent = `✅ Masz najnowszą wersję (v${APP_VERSION}).`;
      } else {
        if (!silent && statusEl) statusEl.textContent = `❌ ${sanitizeError(res?.error || 'Instalacja aktualizacji nie powiodła się.')}`;
        if (installBtn) installBtn.disabled = false;
      }
    } catch (err) {
      if (!silent && statusEl) statusEl.textContent = `❌ ${sanitizeError(err.message)}`;
      if (installBtn) installBtn.disabled = false;
    }
  }

  // ========= Budowa UI (100% pure DOM) =========
  function mountAddon() {
    if (document.getElementById('tvp2pro-bar')) return;

    toastEl = el('div', 'tvp2pro-toast');
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.txt,text/plain';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', (ev) => {
      const f = ev.target?.files?.[0];
      if (f) handleTxtImport(f);
      ev.target.value = '';
    });
    document.body.appendChild(fileInput);

    // Modal PRO (Auto-Update, Gemini 3.x AI, Bezpieczeństwo, Foldery)
    const backdrop = el('div', 'tvp2pro-backdrop');
    const modal = el('div', 'tvp2pro-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = el('div', 'tvp2pro-modal-head');
    head.appendChild(el('h2', '', `TVP-2-TEXT-BOT-2 PRO v${APP_VERSION}`));
    head.appendChild(makeBtn('Zamknij', 'tvp2pro-btn-danger', () => backdrop.classList.remove('is-open')));
    modal.appendChild(head);

    // Sekcja 1: Auto-Update GitHub Releases
    const secUpd = el('div', 'tvp2pro-section');
    secUpd.appendChild(el('h3', '', '☁️ Auto-Update (GitHub Releases) i foldery'));
    const repoRow = el('div', 'tvp2pro-row');
    const repoInput = document.createElement('input');
    repoInput.type = 'text';
    repoInput.id = 'tvp2pro-repo-input';
    repoInput.className = 'tvp2pro-input';
    repoInput.value = DEFAULT_REPO;
    repoInput.placeholder = 'uzytkownik/nazwa-repo';
    repoRow.appendChild(repoInput);

    const ghStatus = el('div', 'tvp2pro-output', 'Gotowe do sprawdzenia aktualizacji przez HTTPS (ochrona ZIP-Slip).');
    const btnInstall = makeBtn('⬇️ Pobierz i zainstaluj', 'tvp2pro-btn-green', () => installGithubUpdate(ghStatus, btnInstall));
    btnInstall.disabled = true;

    repoRow.appendChild(makeBtn('💾 Zapisz repo', '', async () => {
      const val = repoInput.value.trim();
      if (val && !REPO_SLUG_RE.test(val)) {
        ghStatus.textContent = '❌ Użyj formatu: uzytkownik/nazwa-repo';
        return;
      }
      if (isElectron && window.tvp2Pro.setGithubRepo) {
        const res = await window.tvp2Pro.setGithubRepo(val);
        if (res?.ok) { cachedRepo = val; ghStatus.textContent = `✅ Zapisano: ${val || '(puste)'}`; }
      } else if (hasLocalServer) {
        const resp = await fetch('/api/github-repo', {
          method: 'POST',
          headers: { ...getCsrfHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ repo: val }),
        });
        const res = await resp.json();
        if (res?.ok) { cachedRepo = val; ghStatus.textContent = `✅ Zapisano: ${val || '(puste)'}`; }
      }
    }));
    secUpd.appendChild(repoRow);

    const updBtns = el('div', 'tvp2pro-row');
    updBtns.appendChild(makeBtn('🔍 Sprawdź teraz', 'tvp2pro-btn-gold', () => checkGithubUpdate(ghStatus, btnInstall, false)));
    updBtns.appendChild(btnInstall);
    updBtns.appendChild(makeBtn('📂 Folder nagrań', '', async () => {
      if (isElectron) await window.tvp2Pro.openOutputFolder();
      else if (hasLocalServer) await fetch('/api/open-output-folder', { headers: getCsrfHeaders() });
    }));
    updBtns.appendChild(makeBtn('🔄 Folder aktualizacji', '', async () => {
      if (isElectron) await window.tvp2Pro.openUpdateFolder();
      else if (hasLocalServer) await fetch('/api/open-update-folder', { headers: getCsrfHeaders() });
    }));
    updBtns.appendChild(makeBtn('🌐 Releases na GitHub', '', () => openHttpsLink(`https://github.com/${repoInput.value.trim() || DEFAULT_REPO}/releases`)));
    secUpd.appendChild(updBtns);
    secUpd.appendChild(ghStatus);
    modal.appendChild(secUpd);

    // Sekcja 2: Nagrania MP4 & Import/Eksport TXT
    const secRec = el('div', 'tvp2pro-section');
    secRec.appendChild(el('h3', '', '🎬 Nagrywanie MP4 (FFmpeg) i listy fraz .TXT'));
    const recRow = el('div', 'tvp2pro-row');
    const chkLabel = document.createElement('label');
    chkLabel.style.cssText = 'display:flex;align-items:center;gap:7px;font-size:12.5px;color:#e2e8f0;cursor:pointer;';
    const chkAuto = document.createElement('input');
    chkAuto.type = 'checkbox';
    chkAuto.checked = autoSaveMp4;
    chkAuto.addEventListener('change', () => {
      autoSaveMp4 = chkAuto.checked;
      try { localStorage.setItem('tvp2pro_autosave_mp4', autoSaveMp4 ? '1' : '0'); } catch { /* ignore */ }
    });
    chkLabel.appendChild(chkAuto);
    chkLabel.appendChild(document.createTextNode('Automatycznie zapisuj nagrane klipy jako MP4 (Wideo\\TVP2TextBot2)'));
    recRow.appendChild(chkLabel);
    recRow.appendChild(makeBtn('💾 Zapisz ostatni klip jako MP4', '', () => {
      if (!lastVideoBlob) {
        showToast('Nie ma jeszcze nagranego klipu w tej sesji.', 'err');
        return;
      }
      saveVideoBlobAsMp4(lastVideoBlob, lastVideoMime, false);
    }));
    secRec.appendChild(recRow);
    const txtRow = el('div', 'tvp2pro-row');
    txtRow.appendChild(makeBtn('📄 Importuj .TXT', 'tvp2pro-btn-gold', () => fileInput.click()));
    txtRow.appendChild(makeBtn('💾 Eksportuj .TXT', '', exportPhrasesToTxt));
    txtRow.appendChild(makeBtn('📸 Zrzut ekranu PNG', '', saveScreenshotPng));
    secRec.appendChild(txtRow);
    secRec.appendChild(el('p', 'tvp2pro-note', 'Import .TXT obsługuje kodowanie UTF-8 i Windows-1250 (limit 2 MB, maks. 12 fraz do 80 znaków; linie zaczynające się od # są pomijane).'));
    modal.appendChild(secRec);

    // Sekcja 3: Opcjonalny Gemini 3.x Vision AI
    const secAi = el('div', 'tvp2pro-section');
    secAi.appendChild(el('h3', '', '✨ Opcjonalny Gemini 3.x Vision AI (pomocniczy odczyt klatki)'));
    const aiRow = el('div', 'tvp2pro-row');
    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.id = 'tvp2pro-gemini-key';
    keyInput.className = 'tvp2pro-input';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.placeholder = 'Wklej własny klucz z aistudio.google.com/apikey';
    keyInput.addEventListener('change', () => {
      saveGeminiKey(keyInput.value).catch(() => {});
    });
    aiRow.appendChild(keyInput);

    const modelSel = document.createElement('select');
    modelSel.id = 'tvp2pro-gemini-model';
    modelSel.className = 'tvp2pro-select';
    for (const m of GEMINI_MODELS) {
      const opt = document.createElement('option');
      opt.value = m.value;
      opt.textContent = m.label;
      modelSel.appendChild(opt);
    }
    aiRow.appendChild(modelSel);
    secAi.appendChild(aiRow);

    const aiOut = el('div', 'tvp2pro-output', 'Klucz jest szyfrowany lokalnie (Windows DPAPI / AES-GCM 256-bit) i wysyłany wyłącznie w nagłówku HTTPS x-goog-api-key.');
    const aiBtns = el('div', 'tvp2pro-row');
    aiBtns.appendChild(makeBtn('🔬 Odczytaj klatkę Gemini AI', 'tvp2pro-btn-gold', () => runGeminiFrameRead(aiOut)));
    aiBtns.appendChild(makeBtn('💾 Zapisz klucz', '', async () => {
      const r = await saveGeminiKey(keyInput.value);
      aiOut.textContent = r?.ok ? '🔒 Klucz API zaszyfrowany i zapisany lokalnie.' : `❌ ${r?.error || 'Nie udało się zapisać klucza.'}`;
    }));
    aiBtns.appendChild(makeBtn('🗑️ Usuń klucz', 'tvp2pro-btn-danger', async () => {
      keyInput.value = '';
      await saveGeminiKey('');
      aiOut.textContent = '🔒 Klucz API został trwale usunięty z urządzenia.';
    }));
    aiBtns.appendChild(makeBtn('🔑 Google AI Studio', '', () => openHttpsLink('https://aistudio.google.com/apikey')));
    secAi.appendChild(aiBtns);
    secAi.appendChild(aiOut);
    secAi.appendChild(el('p', 'tvp2pro-note', 'Wskazówka bezpieczeństwa: w Google AI Studio ustaw darmowy tier lub limit wydatków (Spend Cap). Klucz nigdy nie trafia do URL ani do repozytorium Git.'));
    modal.appendChild(secAi);

    // Sekcja 4: Podgląd zabezpieczeń
    const secSec = el('div', 'tvp2pro-section');
    secSec.appendChild(el('h3', '', '🔒 Aktywne zabezpieczenia (audyt 2×20 punktów)'));
    const grid = el('div', 'tvp2pro-check-grid');
    [
      '✓ Offline OCR PL (Tesseract 7 WASM)',
      '✓ CSP + nosniff + DENY + CORP',
      '✓ Wymuszone HTTPS (allowlista)',
      '✓ DPAPI / AES-GCM 256-bit (klucz AI)',
      '✓ Nagłówek x-goog-api-key + maskowanie',
      '✓ Host / Origin / CSRF (X-TVP2-Token)',
      '✓ Rate Limiting (serwer + IPC)',
      '✓ Blokada traversal + realpathSync',
      '✓ Ochrona ZIP-Slip + .part atomowo',
      '✓ Brak DevTools i .map w produkcji',
      '✓ Limity plików (TXT/PNG/MP4/ZIP)',
      '✓ 100% czysty DOM (zero XSS)',
    ].forEach((label) => grid.appendChild(el('div', 'tvp2pro-check-item', label)));
    secSec.appendChild(grid);
    modal.appendChild(secSec);

    backdrop.appendChild(modal);
    backdrop.addEventListener('mousedown', (ev) => {
      if (ev.target === backdrop) backdrop.classList.remove('is-open');
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && backdrop.classList.contains('is-open')) backdrop.classList.remove('is-open');
    });
    document.body.appendChild(backdrop);

    // Dolny pasek szybkich narzędzi PRO
    const bar = el('div', 'tvp2pro-bar');
    bar.id = 'tvp2pro-bar';
    bar.appendChild(el('span', 'tvp2pro-pill', `PRO v${APP_VERSION}`));
    bar.appendChild(makeBtn('📄 Import .TXT', '', () => fileInput.click(), 'Importuj listę fraz z pliku .TXT'));
    bar.appendChild(makeBtn('📸 PNG', '', saveScreenshotPng, 'Zapisz zrzut aktualnej klatki PNG'));
    bar.appendChild(makeBtn('📂 Nagrania', '', async () => {
      if (isElectron) await window.tvp2Pro.openOutputFolder();
      else if (hasLocalServer) await fetch('/api/open-output-folder', { headers: getCsrfHeaders() });
      else showToast('Folder nagrań dostępny w wersji .EXE i Localhost.', 'err');
    }, 'Otwórz folder z nagraniami i zrzutami'));
    bar.appendChild(makeBtn('☁️ PRO & Bezpieczeństwo', 'tvp2pro-btn-gold', () => {
      backdrop.classList.add('is-open');
    }, 'Auto-Update GitHub, Gemini 3.x AI, Eksport .TXT i status bezpieczeństwa'));
    document.body.appendChild(bar);

    // Inicjalizacja klucza API, repozytorium i FFmpeg info
    (async () => {
      const k = await loadGeminiKey();
      if (k) keyInput.value = k;
      try {
        if (isElectron && window.tvp2Pro.getAppInfo) {
          const info = await window.tvp2Pro.getAppInfo();
          if (info) {
            cachedRepo = typeof info.repo === 'string' ? info.repo : DEFAULT_REPO;
            hasFfmpeg = Boolean(info.hasFfmpeg);
            repoInput.value = cachedRepo;
          }
        } else if (hasLocalServer) {
          const resp = await fetch('/api/github-repo', { headers: getCsrfHeaders(), cache: 'no-store' });
          if (resp.ok) {
            const info = await resp.json();
            cachedRepo = typeof info.repo === 'string' ? info.repo : DEFAULT_REPO;
            hasFfmpeg = Boolean(info.hasFfmpeg);
            repoInput.value = cachedRepo;
          }
        }
      } catch { /* ignore */ }
      try {
        const params = new URLSearchParams(window.location.search);
        const updFrom = params.get('updatedFrom');
        if (updFrom) {
          showToast(`🔄 Zaktualizowano automatycznie (${updFrom})!`, 'ok');
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch { /* ignore */ }
      setTimeout(() => checkGithubUpdate(ghStatus, btnInstall, true), 4000);
      setInterval(() => checkGithubUpdate(ghStatus, btnInstall, true), 15 * 60 * 1000);
      if (hasLocalServer) {
        setInterval(async () => {
          try {
            const resp = await fetch('/api/check-update', { headers: getCsrfHeaders(), cache: 'no-store' });
            if (!resp.ok) return;
            const res = await resp.json();
            if (res && res.updated) {
              showToast(`🔄 Wykryto aktualizację (${res.file}) — przeładowuję...`, 'ok');
              setTimeout(() => {
                window.location.href = `/?updatedFrom=${encodeURIComponent(res.file)}&v=${Date.now()}`;
              }, 600);
            }
          } catch { /* ignore */ }
        }, 4000);
      }
    })();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAddon);
  } else {
    mountAddon();
  }
})();
