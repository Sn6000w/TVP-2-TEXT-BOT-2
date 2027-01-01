'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  dialog,
  ipcMain,
  safeStorage,
  session,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const APP_NAME = 'Pasek Życzeń PRO (TVP-2-TEXT-BOT-2)';
const DEFAULT_GITHUB_REPO = 'Sn6000w/TVP-2-TEXT-BOT-2';
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const MAX_VIDEO_BYTES = 600 * 1024 * 1024;
const MAX_PNG_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_BYTES = 45 * 1024 * 1024;
const MAX_JSON_BYTES = 2 * 1024 * 1024;

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'vod.tvp.pl',
  'github.com',
  'aistudio.google.com',
  'www.electronjs.org',
  'nodejs.org',
]);

const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const BUNDLED_DIST_DIR = path.resolve(__dirname, '..', 'dist');
const APP_ICON = path.join(__dirname, 'icon.png');
const FALLBACK_ICON = path.join(__dirname, '..', 'assets', 'icon.png');

const pkgJson = (() => {
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return { version: '1.0.0', githubRepo: DEFAULT_GITHUB_REPO };
  }
})();

const APP_VER = typeof pkgJson.version === 'string' && pkgJson.version ? pkgJson.version : '1.0.0';
const USER_AGENT = `TVP2TextBot2-Updater/${APP_VER}`;

let ffmpegPath = null;
try {
  const rawFfmpeg = require('ffmpeg-static');
  if (rawFfmpeg) ffmpegPath = rawFfmpeg.replace('app.asar', 'app.asar.unpacked');
} catch {
  ffmpegPath = null;
}

// Bezpieczna mapa MIME (celowo bez .map, aby nie ujawniać source map)
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: https://api.github.com https://generativelanguage.googleapis.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

let mainWindow = null;
let staticServer = null;
let activePort = 0;
let appUrl = '';
let pendingDisplaySource = null;
let screenSourcesCache = new Map();
let updateCheckBusy = false;
let updateWatchTimer = null;
const processedZipSignatures = new Set();
const rateLimitHits = [];

function getOutputDir() {
  const dir = path.join(app.getPath('videos'), 'TVP2TextBot2');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getUpdateDir() {
  return path.join(app.getPath('downloads'), 'TVP 2 #2 - Updates');
}

function getLiveDistDir() {
  const dir = path.join(app.getPath('userData'), 'live_dist');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSecretKeyPath() {
  return path.join(app.getPath('userData'), 'gemini_key.enc');
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'app_config.json');
}

function readAppConfig() {
  try {
    const p = getConfigPath();
    if (fs.existsSync(p)) {
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
    }
  } catch {
    // Ignoruj uszkodzony plik konfiguracji
  }
  return {};
}

function writeAppConfig(patch) {
  const cur = readAppConfig();
  const safePatch = {};
  if (patch && typeof patch.githubRepo === 'string') safePatch.githubRepo = patch.githubRepo;
  const next = { ...cur, ...safePatch };
  fs.writeFileSync(getConfigPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function getConfiguredGithubRepo() {
  const cfg = readAppConfig();
  if (typeof cfg.githubRepo === 'string') {
    const trimmed = cfg.githubRepo.trim();
    if (trimmed === '') return '';
    if (REPO_SLUG_RE.test(trimmed)) return trimmed;
  }
  if (typeof pkgJson.githubRepo === 'string' && REPO_SLUG_RE.test(pkgJson.githubRepo.trim())) {
    return pkgJson.githubRepo.trim();
  }
  return DEFAULT_GITHUB_REPO;
}

function parseSemverTuple(verStr) {
  const m = String(verStr || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

function compareTuples(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
  }
  return 0;
}

function getActiveDistDir() {
  try {
    const liveDir = getLiveDistDir();
    const liveVerPath = path.join(liveDir, 'version.json');
    const liveIdx = path.join(liveDir, 'index.html');
    if (fs.existsSync(liveIdx) && fs.existsSync(liveVerPath)) {
      const liveVer = JSON.parse(fs.readFileSync(liveVerPath, 'utf8')).version || '0.0.0';
      if (compareTuples(parseSemverTuple(liveVer), parseSemverTuple(APP_VER)) > 0) {
        return liveDir;
      }
    }
  } catch {
    // Fallback na wbudowany katalog dist
  }
  return BUNDLED_DIST_DIR;
}

function getCurrentAppVersion() {
  try {
    const active = getActiveDistDir();
    const vp = path.join(active, 'version.json');
    if (fs.existsSync(vp)) {
      const v = JSON.parse(fs.readFileSync(vp, 'utf8')).version;
      if (typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v)) return v;
    }
  } catch {
    // Ignore
  }
  return APP_VER;
}

function sanitizeBaseName(name) {
  let base = String(name || 'pasek-zyczen')
    .replace(/\.(mp4|webm|png)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/[\s.]+$/g, '')
    .trim();
  if (!base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) {
    base = `nagranie_${Date.now()}`;
  }
  return base.slice(0, 120);
}

function isAllowedExternalHttpsUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    return ALLOWED_EXTERNAL_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function openSafeExternal(rawUrl) {
  if (!isAllowedExternalHttpsUrl(rawUrl)) return false;
  shell.openExternal(rawUrl);
  return true;
}

function checkRateLimit() {
  const now = Date.now();
  while (rateLimitHits.length > 0 && now - rateLimitHits[0] > 10000) {
    rateLimitHits.shift();
  }
  if (rateLimitHits.length >= 600) return false;
  rateLimitHits.push(now);
  return true;
}

function applySecurityHeaders(response, isHtml) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(self), display-capture=(self), microphone=(), geolocation=(), payment=()');
  response.setHeader('Cache-Control', 'no-store');
  if (isHtml) {
    response.setHeader('Content-Security-Policy', CSP_POLICY);
  }
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      try {
        const activeRoot = getActiveDistDir();
        const realRoot = fs.realpathSync(activeRoot);
        if (!checkRateLimit()) {
          response.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Too many requests');
          return;
        }

        // Ochrona przed DNS Rebinding i obcym Origin (brak wildcard CORS)
        const hostHdr = String(request.headers.host || '').toLowerCase();
        if (activePort && hostHdr !== `127.0.0.1:${activePort}`) {
          response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Forbidden host');
          return;
        }
        const originHdr = request.headers.origin;
        if (originHdr && activePort && originHdr !== `http://127.0.0.1:${activePort}`) {
          response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Forbidden origin');
          return;
        }

        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Method not allowed');
          return;
        }

        const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(requestUrl.pathname);
        if (pathname.includes('\0') || pathname.includes('\\')) {
          response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Bad request');
          return;
        }
        if (!pathname || pathname === '/') pathname = '/index.html';

        // Blokuj pliki ukryte (dotfiles) i segmenty ..
        const segments = pathname.split('/').filter(Boolean);
        if (segments.some((seg) => seg === '..' || seg.startsWith('.'))) {
          response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Forbidden');
          return;
        }

        const candidate = path.resolve(realRoot, `.${pathname}`);
        if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
          response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          response.end('Forbidden');
          return;
        }

        fs.realpath(candidate, (rpErr, resolvedPath) => {
          if (rpErr || (resolvedPath !== realRoot && !resolvedPath.startsWith(realRoot + path.sep))) {
            response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Not found');
            return;
          }

          fs.stat(resolvedPath, (error, stats) => {
            if (error || !stats.isFile()) {
              response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
              response.end('Not found');
              return;
            }

            const extension = path.extname(resolvedPath).toLowerCase();
            if (!MIME_TYPES[extension]) {
              response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
              response.end('Forbidden file type');
              return;
            }

            applySecurityHeaders(response, extension === '.html');
            response.writeHead(200, {
              'Content-Type': MIME_TYPES[extension],
              'Content-Length': stats.size,
            });

            if (request.method === 'HEAD') {
              response.end();
              return;
            }

            const stream = fs.createReadStream(resolvedPath);
            stream.on('error', () => {
              try { response.destroy(); } catch { /* ignore */ }
            });
            stream.pipe(response);
          });
        });
      } catch {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Bad request');
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      activePort = address.port;
      resolve({ server, url: `http://127.0.0.1:${address.port}/` });
    });
  });
}

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    return false;
  }
  const frameUrl = event.senderFrame?.url || '';
  return Boolean(appUrl && frameUrl.startsWith(appUrl));
}

function httpsGetJson(urlStr, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(urlStr); } catch { return reject(new Error('Nieprawidłowy adres URL.')); }
    if (parsed.protocol !== 'https:') return reject(new Error('Wymagane połączenie HTTPS.'));
    if (!ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase())) {
      return reject(new Error('Niedozwolony host aktualizacji.'));
    }

    const req = https.get(parsed, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/vnd.github+json',
      },
      timeout: 8000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        return resolve(httpsGetJson(res.headers.location, redirectsLeft - 1));
      }
      let body = '';
      res.on('data', (chunk) => {
        body += chunk.toString('utf8');
        if (body.length > MAX_JSON_BYTES) {
          req.destroy();
          reject(new Error('Odpowiedź API przekracza limit 2 MB.'));
        }
      });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`GitHub API HTTP ${res.statusCode}`));
        }
        try { resolve(JSON.parse(body)); } catch { reject(new Error('Nieprawidłowy JSON z GitHub.')); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout połączenia z GitHub.')); });
    req.on('error', reject);
  });
}

function httpsDownloadFile(urlStr, destPath, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(urlStr); } catch { return reject(new Error('Nieprawidłowy adres pobierania.')); }
    if (parsed.protocol !== 'https:') return reject(new Error('Pobieranie dozwolone tylko przez HTTPS.'));
    if (!ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase())) {
      return reject(new Error(`Niedozwolony host: ${parsed.hostname}`));
    }

    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = https.get(parsed, {
      headers: { 'User-Agent': USER_AGENT },
      timeout: 30000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        settled = true;
        return resolve(httpsDownloadFile(res.headers.location, destPath, redirectsLeft - 1));
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        return fail(new Error(`Błąd pobierania GitHub HTTP ${res.statusCode}`));
      }
      let total = 0;
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > MAX_ZIP_BYTES) {
          res.unpipe(out);
          req.destroy();
          out.destroy();
          try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch { /* ignore */ }
          fail(new Error('Pobrany plik przekracza limit 45 MB.'));
        }
      });
      res.pipe(out);
      out.on('finish', () => {
        if (settled) return;
        out.close(() => { settled = true; resolve(destPath); });
      });
      out.on('error', (err) => {
        try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch { /* ignore */ }
        fail(err);
      });
    });
    req.on('timeout', () => {
      req.destroy();
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch { /* ignore */ }
      fail(new Error('Timeout pobierania z GitHub.'));
    });
    req.on('error', fail);
  });
}

async function checkGithubRelease(repoOverride) {
  let repo = getConfiguredGithubRepo();
  if (typeof repoOverride === 'string' && repoOverride.trim()) {
    const clean = repoOverride.trim();
    if (!REPO_SLUG_RE.test(clean)) return { ok: false, error: 'Nieprawidłowy format repozytorium.' };
    repo = clean;
  }
  if (!repo) return { ok: false, unconfigured: true, currentVersion: getCurrentAppVersion() };

  const rel = await httpsGetJson(`https://api.github.com/repos/${repo}/releases/latest`);
  const tag = String(rel.tag_name || rel.name || '');
  const latestTuple = parseSemverTuple(tag);
  const currentVerStr = getCurrentAppVersion();
  const hasUpdate = compareTuples(latestTuple, parseSemverTuple(currentVerStr)) > 0;

  let zipUrl = '';
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const zipAsset = assets.find(
    (a) => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.zip') && typeof a.browser_download_url === 'string'
  );
  if (zipAsset) zipUrl = zipAsset.browser_download_url;
  else if (typeof rel.zipball_url === 'string') zipUrl = rel.zipball_url;

  return {
    ok: true,
    repo,
    currentVersion: currentVerStr,
    latestTag: tag,
    latestVersion: `${latestTuple[0]}.${latestTuple[1]}.${latestTuple[2]}`,
    hasUpdate,
    zipUrl,
    htmlUrl: typeof rel.html_url === 'string' ? rel.html_url : `https://github.com/${repo}/releases`,
  };
}

// Bezpieczne rozpakowanie aktualizacji ZIP (ochrona ZIP-Slip + limit 85 MB + weryfikacja aplikacji i wersji)
function extractSafeDistFromZip(zipPath, targetDir) {
  return new Promise((resolve, reject) => {
    const psScript = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($env:TVP2_ZIP)
$outPrefix = [System.IO.Path]::GetFullPath($env:TVP2_OUT).TrimEnd('\\') + '\\'
try {
  $totalSize = 0L
  $hasAppMarker = $false
  $zipVer = ''
  $distEntries = @()
  foreach ($entry in $zip.Entries) {
    if ([string]::IsNullOrEmpty($entry.Name)) { continue }
    $norm = $entry.FullName.Replace('\\', '/')
    $segs = $norm.Split('/')
    if ($norm.Contains([char]0) -or ($segs -contains '..') -or $norm.StartsWith('/') -or $norm -match '^[A-Za-z]:') {
      throw "Wykryto niebezpieczna sciezke w ZIP (ZIP-Slip): $norm"
    }
    $totalSize += $entry.Length
    if ($totalSize -gt 85000000) {
      throw "Archiwum ZIP przekracza limit bezpieczenstwa 85 MB."
    }
    $leaf = [System.IO.Path]::GetFileName($norm)
    if (($leaf -ieq 'version.json' -or $leaf -ieq 'package.json') -and $entry.Length -lt 65536 -and -not $zipVer) {
      $srV = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
      try {
        $jo = ($srV.ReadToEnd() -replace '^\\uFEFF', '') | ConvertFrom-Json
        if ($jo.version -and ([string]$jo.version -match '^\\d+\\.\\d+(?:\\.\\d+)?$')) { $zipVer = [string]$jo.version }
      } catch {} finally { $srV.Close() }
    }
    $idxPos = -1
    for ($i = 0; $i -lt $segs.Length - 1; $i++) {
      if ($segs[$i] -ieq 'dist') { $idxPos = $i; break }
    }
    if ($idxPos -ge 0) {
      $rel = ($segs[($idxPos + 1)..($segs.Length - 1)] -join '/')
      if (-not [string]::IsNullOrWhiteSpace($rel)) {
        $ext = [System.IO.Path]::GetExtension($rel).ToLower()
        $allowed = @('.html', '.js', '.css', '.json', '.wasm', '.gz', '.woff', '.woff2', '.ttf', '.svg', '.png', '.jpg', '.ico', '.txt')
        if ($allowed -contains $ext) {
          if ($rel -ieq 'index.html' -and $entry.Length -ge 300) {
            $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
            try { $html = $sr.ReadToEnd() } finally { $sr.Close() }
            if ($html -match 'Pasek' -or $html -match 'TVP-2-TEXT-BOT-2') { $hasAppMarker = $true }
          }
          $distEntries += @{ Entry = $entry; Rel = $rel }
        }
      }
    }
  }
  if (-not $hasAppMarker -or $distEntries.Count -eq 0) {
    throw "Paczka ZIP nie zawiera prawidlowego katalogu dist/ aplikacji TVP-2-TEXT-BOT-2."
  }
  if ($env:TVP2_MIN_VER -and $zipVer) {
    $pa = @(0,0,0); $pb = @(0,0,0)
    if ($zipVer -match '(\\d+)\\.(\\d+)(?:\\.(\\d+))?') { $pa = @([int]$Matches[1], [int]$Matches[2], $(if ($Matches[3]) { [int]$Matches[3] } else { 0 })) }
    if ($env:TVP2_MIN_VER -match '(\\d+)\\.(\\d+)(?:\\.(\\d+))?') { $pb = @([int]$Matches[1], [int]$Matches[2], $(if ($Matches[3]) { [int]$Matches[3] } else { 0 })) }
    $cmp = 0
    for ($i = 0; $i -lt 3; $i++) { if ($pa[$i] -ne $pb[$i]) { $cmp = $pa[$i] - $pb[$i]; break } }
    if ($cmp -le 0) {
      Write-Output "SKIP_NOT_NEWER:$zipVer"
      exit 0
    }
  }
  if (Test-Path $env:TVP2_OUT) { Remove-Item -Recurse -Force $env:TVP2_OUT }
  New-Item -ItemType Directory -Force -Path $env:TVP2_OUT | Out-Null
  foreach ($item in $distEntries) {
    $dest = [System.IO.Path]::GetFullPath((Join-Path $env:TVP2_OUT ($item.Rel.Replace('/', '\\'))))
    if (-not $dest.StartsWith($outPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Odrzucono zapis poza katalog aktualizacji!"
    }
    $parent = [System.IO.Path]::GetDirectoryName($dest)
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($item.Entry, $dest, $true)
  }
  Write-Output "UPDATED:$zipVer"
} finally {
  $zip.Dispose()
}
`;
    const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
      windowsHide: true,
      env: { ...process.env, TVP2_ZIP: zipPath, TVP2_OUT: targetDir, TVP2_MIN_VER: getCurrentAppVersion() },
    });
    let outTxt = '';
    let errTxt = '';
    proc.stdout.on('data', (d) => { outTxt += d.toString(); });
    proc.stderr.on('data', (d) => { errTxt = (errTxt + d.toString()).slice(-500); });
    proc.on('close', (code) => {
      if (code === 0 && outTxt.includes('SKIP_NOT_NEWER:')) {
        const m = outTxt.match(/SKIP_NOT_NEWER:([^\r\n]+)/);
        resolve({ skipped: true, version: m ? m[1].trim() : '' });
      } else if (code === 0 && fs.existsSync(path.join(targetDir, 'index.html'))) {
        const m = outTxt.match(/UPDATED:([^\r\n]*)/);
        resolve({ skipped: false, version: m ? m[1].trim() : '' });
      } else {
        reject(new Error(errTxt.trim() || `Rozpakowanie aktualizacji nie powiodło się (kod ${code}).`));
      }
    });
    proc.on('error', reject);
  });
}

async function applyLocalZipUpdates(zipPathOverride = null) {
  if (updateCheckBusy) return { updated: false };
  updateCheckBusy = true;
  const stagingDir = path.join(app.getPath('userData'), `_staging_dist_${Date.now()}`);
  try {
    let newest = null;
    let zips = [];
    if (zipPathOverride) {
      if (!fs.existsSync(zipPathOverride)) return { updated: false };
      const st = fs.statSync(zipPathOverride);
      newest = { name: path.basename(zipPathOverride), full: zipPathOverride, size: st.size, sig: `override|${st.size}|${Math.floor(st.mtimeMs)}` };
    } else {
      const upDir = getUpdateDir();
      if (!fs.existsSync(upDir)) return { updated: false };
      zips = fs.readdirSync(upDir)
        .filter((f) => f.toLowerCase().endsWith('.zip'))
        .map((f) => {
          const full = path.join(upDir, f);
          try {
            const st = fs.statSync(full);
            return { name: f, full, mtime: st.mtimeMs, size: st.size, sig: `${f}|${st.size}|${Math.floor(st.mtimeMs)}` };
          } catch { return null; }
        })
        .filter((x) => x && x.size > 2000 && x.size <= MAX_ZIP_BYTES)
        .sort((a, b) => b.mtime - a.mtime);

      const fresh = zips.filter((z) => !processedZipSignatures.has(z.sig));
      if (fresh.length === 0) return { updated: false };

      newest = fresh[0];
      await new Promise((r) => setTimeout(r, 450));
      const sizeAfter = fs.existsSync(newest.full) ? fs.statSync(newest.full).size : 0;
      if (sizeAfter !== newest.size || sizeAfter < 2000 || sizeAfter > MAX_ZIP_BYTES) {
        return { updated: false, pending: true };
      }
    }

    const liveDir = getLiveDistDir();
    try {
      const extRes = await extractSafeDistFromZip(newest.full, stagingDir);
      if (extRes && extRes.skipped) {
        processedZipSignatures.add(newest.sig);
        return { updated: false, skippedOlder: true, version: extRes.version };
      }
      const oldBackup = path.join(app.getPath('userData'), `_old_dist_${Date.now()}`);
      if (fs.existsSync(liveDir)) fs.renameSync(liveDir, oldBackup);
      fs.renameSync(stagingDir, liveDir);
      try { if (fs.existsSync(oldBackup)) fs.rmSync(oldBackup, { recursive: true, force: true }); } catch { /* ignore */ }

      if (!zipPathOverride) {
        for (const z of zips) {
          processedZipSignatures.add(z.sig);
          try { fs.unlinkSync(z.full); } catch { /* ignore */ }
        }
      }
      if (mainWindow && !mainWindow.isDestroyed() && appUrl) {
        mainWindow.loadURL(`${appUrl}/?updatedFrom=${encodeURIComponent(newest.name)}&v=${Date.now()}`);
      }
      return { updated: true, file: newest.name, version: extRes ? extRes.version : '' };
    } catch (err) {
      processedZipSignatures.add(newest.sig);
      return { updated: false, error: err.message };
    }
  } catch (err) {
    return { updated: false, error: err.message };
  } finally {
    try { if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true }); } catch { /* ignore */ }
    updateCheckBusy = false;
  }
}

function registerIpcHandlers() {
  // === Oryginalne handlery Pasek Życzeń (z dodatkową walidacją senderFrame & try/catch) ===
  ipcMain.handle('pasek:get-screen-sources', async (event) => {
    if (!isTrustedSender(event)) return [];
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 360, height: 203 },
        fetchWindowIcons: true,
      });

      const sourcePriority = (source) => {
        const name = String(source.name || '').toLowerCase();
        if (name.includes('tvp')) return 0;
        if (/chrome|edge|firefox|opera|brave|vivaldi/.test(name)) return 1;
        if (source.id.startsWith('screen:')) return 3;
        return 2;
      };
      sources.sort((a, b) => sourcePriority(a) - sourcePriority(b));

      screenSourcesCache = new Map(sources.map((source) => [source.id, source]));

      return sources.map((source) => ({
        id: source.id,
        name: source.name || (source.id.startsWith('screen:') ? 'Ekran' : 'Okno'),
        isScreen: source.id.startsWith('screen:'),
        thumbnail: source.thumbnail && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : '',
        icon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : '',
      }));
    } catch {
      return [];
    }
  });

  ipcMain.handle('pasek:select-screen-source', (event, sourceId) => {
    if (!isTrustedSender(event)) return false;
    if (typeof sourceId !== 'string' || sourceId.length === 0 || sourceId.length > 200) return false;
    const source = screenSourcesCache.get(sourceId);
    if (!source) return false;
    pendingDisplaySource = source;
    screenSourcesCache.clear();
    return true;
  });

  // === Handlery PRO (portowane z TVP-2-TEXT-BOT v1.3.0) ===
  ipcMain.handle('pro:get-app-info', (event) => {
    if (!isTrustedSender(event)) return null;
    return {
      version: getCurrentAppVersion(),
      repo: getConfiguredGithubRepo(),
      hasFfmpeg: Boolean(ffmpegPath && fs.existsSync(ffmpegPath)),
      isPackaged: app.isPackaged,
      devToolsEnabled: !app.isPackaged,
      outputDir: getOutputDir(),
      updateDir: getUpdateDir(),
    };
  });

  ipcMain.handle('pro:open-output-folder', async (event) => {
    if (!isTrustedSender(event)) return '';
    const dir = getOutputDir();
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('pro:open-update-folder', async (event) => {
    if (!isTrustedSender(event)) return '';
    const dir = getUpdateDir();
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('pro:check-local-updates', async (event) => {
    if (!isTrustedSender(event)) return { updated: false };
    return applyLocalZipUpdates();
  });

  ipcMain.handle('pro:save-secure-key', (event, keyText) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    try {
      const clean = typeof keyText === 'string' ? keyText.trim().slice(0, 256) : '';
      const p = getSecretKeyPath();
      if (!clean) {
        if (fs.existsSync(p)) fs.unlinkSync(p);
        return { ok: true, encrypted: true };
      }
      if (!safeStorage.isEncryptionAvailable()) {
        return { ok: false, encrypted: false, error: 'Szyfrowanie DPAPI niedostępne.' };
      }
      fs.writeFileSync(p, safeStorage.encryptString(clean));
      return { ok: true, encrypted: true };
    } catch {
      return { ok: false, error: 'Błąd szyfrowania klucza API.' };
    }
  });

  ipcMain.handle('pro:load-secure-key', (event) => {
    if (!isTrustedSender(event)) return '';
    try {
      const p = getSecretKeyPath();
      if (!fs.existsSync(p) || !safeStorage.isEncryptionAvailable()) return '';
      return safeStorage.decryptString(fs.readFileSync(p));
    } catch {
      return '';
    }
  });

  ipcMain.handle('pro:get-github-repo', (event) => {
    if (!isTrustedSender(event)) return null;
    return { repo: getConfiguredGithubRepo(), version: getCurrentAppVersion() };
  });

  ipcMain.handle('pro:set-github-repo', (event, repoSlug) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    const clean = typeof repoSlug === 'string' ? repoSlug.trim() : '';
    if (clean && !REPO_SLUG_RE.test(clean)) {
      return { ok: false, error: 'Nieprawidłowy format repozytorium (użyj: uzytkownik/nazwa-repo).' };
    }
    writeAppConfig({ githubRepo: clean });
    return { ok: true, repo: clean };
  });

  ipcMain.handle('pro:check-github-update', async (event, repoOverride) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    try {
      return await checkGithubRelease(repoOverride);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('pro:install-github-update', async (event, repoOverride) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    const dlPath = path.join(os.tmpdir(), `tvp2_gh_${Date.now()}.zip`);
    const dlPart = `${dlPath}.part`;
    try {
      const info = await checkGithubRelease(repoOverride);
      if (!info.ok) return info;
      if (!info.hasUpdate) return { ok: true, updated: false, skippedOlder: true, latestTag: info.latestTag };
      if (!info.zipUrl) return { ok: false, error: 'Wydanie GitHub nie zawiera paczki .zip.' };
      try { if (fs.existsSync(dlPart)) fs.unlinkSync(dlPart); } catch { /* ignore */ }
      await httpsDownloadFile(info.zipUrl, dlPart);
      fs.renameSync(dlPart, dlPath);
      const applyRes = await applyLocalZipUpdates(dlPath);
      return { ok: Boolean(applyRes.updated || applyRes.skippedOlder), ...applyRes, latestTag: info.latestTag };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      try { if (fs.existsSync(dlPart)) fs.unlinkSync(dlPart); } catch { /* ignore */ }
      try { if (fs.existsSync(dlPath)) fs.unlinkSync(dlPath); } catch { /* ignore */ }
    }
  });

  ipcMain.handle('pro:open-external-https', (event, urlStr) => {
    if (!isTrustedSender(event)) return false;
    return openSafeExternal(urlStr);
  });

  ipcMain.handle('pro:save-video-mp4', async (event, payload) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    try {
      if (!payload || typeof payload !== 'object') {
        return { ok: false, error: 'Nieprawidłowe dane wideo.' };
      }
      const { filename, binaryData, isNativeMp4 } = payload;
      if (!binaryData || !(binaryData instanceof Uint8Array || Buffer.isBuffer(binaryData) || binaryData instanceof ArrayBuffer)) {
        return { ok: false, error: 'Nieprawidłowy bufor wideo.' };
      }
      const buffer = Buffer.isBuffer(binaryData) ? binaryData : Buffer.from(binaryData);
      if (buffer.length < 1024 || buffer.length > MAX_VIDEO_BYTES) {
        return { ok: false, error: 'Nieprawidłowy rozmiar pliku wideo (1 KB – 600 MB).' };
      }
      const outDir = getOutputDir();
      const safeBase = sanitizeBaseName(filename);
      const finalMp4Path = path.join(outDir, `${safeBase}.mp4`);
      const rawExt = isNativeMp4 ? '.mp4' : '.webm';

      if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
        const directPath = path.join(outDir, `${safeBase}${rawExt}`);
        fs.writeFileSync(directPath, buffer);
        return { ok: true, path: directPath, converted: false };
      }

      const tempInput = path.join(outDir, `_tmp_${Date.now()}_${safeBase}${rawExt}`);
      fs.writeFileSync(tempInput, buffer);
      const args = isNativeMp4
        ? ['-y', '-i', tempInput, '-c', 'copy', '-movflags', '+faststart', finalMp4Path]
        : [
            '-y', '-i', tempInput,
            '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
            '-movflags', '+faststart', finalMp4Path,
          ];

      return await new Promise((resolve) => {
        const proc = spawn(ffmpegPath, args, { windowsHide: true });
        proc.on('close', (code) => {
          try { fs.unlinkSync(tempInput); } catch { /* ignore */ }
          if (code === 0 && fs.existsSync(finalMp4Path) && fs.statSync(finalMp4Path).size > 1024) {
            resolve({ ok: true, path: finalMp4Path, converted: true });
          } else {
            try {
              const fb = path.join(outDir, `${safeBase}${rawExt}`);
              fs.writeFileSync(fb, buffer);
              resolve({ ok: true, path: fb, converted: false });
            } catch {
              resolve({ ok: false, error: 'Błąd zapisu pliku wideo.' });
            }
          }
        });
        proc.on('error', () => {
          try { fs.unlinkSync(tempInput); } catch { /* ignore */ }
          try {
            const fb = path.join(outDir, `${safeBase}${rawExt}`);
            fs.writeFileSync(fb, buffer);
            resolve({ ok: true, path: fb, converted: false });
          } catch {
            resolve({ ok: false, error: 'Błąd uruchomienia FFmpeg.' });
          }
        });
      });
    } catch {
      return { ok: false, error: 'Błąd zapisu wideo.' };
    }
  });

  ipcMain.handle('pro:save-image-png', (event, payload) => {
    if (!isTrustedSender(event)) return { ok: false, error: 'Brak autoryzacji IPC.' };
    try {
      if (!payload || typeof payload !== 'object') return { ok: false, error: 'Nieprawidłowy obraz PNG.' };
      let base64Data = typeof payload.base64Data === 'string' ? payload.base64Data : '';
      if (base64Data.startsWith('data:image/png;base64,')) {
        base64Data = base64Data.slice('data:image/png;base64,'.length);
      }
      if (!base64Data || base64Data.length > 35 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
        return { ok: false, error: 'Nieprawidłowy format PNG.' };
      }
      const decoded = Buffer.from(base64Data, 'base64');
      if (decoded.length < 24 || decoded.length > MAX_PNG_BYTES) {
        return { ok: false, error: 'Nieprawidłowy rozmiar PNG.' };
      }
      const outDir = getOutputDir();
      const safeBase = sanitizeBaseName(payload.filename);
      const fullPath = path.join(outDir, `${safeBase}.png`);
      const tmpPath = path.join(outDir, `_tmp_${Date.now()}_${safeBase}.png`);
      fs.writeFileSync(tmpPath, decoded);
      fs.renameSync(tmpPath, fullPath);
      return { ok: true, path: fullPath };
    } catch {
      return { ok: false, error: 'Błąd zapisu zrzutu PNG.' };
    }
  });
}

function configureSession() {
  const ses = session.defaultSession;

  ses.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...(details.responseHeaders || {}) };
    responseHeaders['X-Content-Type-Options'] = ['nosniff'];
    responseHeaders['X-Frame-Options'] = ['DENY'];
    responseHeaders['Referrer-Policy'] = ['no-referrer'];
    if (details.url && appUrl && details.url.startsWith(appUrl) && details.resourceType === 'mainFrame') {
      responseHeaders['Content-Security-Policy'] = [CSP_POLICY];
      responseHeaders['Cross-Origin-Resource-Policy'] = ['same-origin'];
      responseHeaders['Permissions-Policy'] = ['camera=(self), display-capture=(self), microphone=(), geolocation=(), payment=()'];
    }
    callback({ responseHeaders });
  });

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (mainWindow && webContents && webContents !== mainWindow.webContents) {
      callback(false);
      return;
    }
    const reqUrl = details?.requestingUrl || '';
    if (reqUrl && appUrl && !reqUrl.startsWith(appUrl)) {
      callback(false);
      return;
    }
    if (permission === 'media') {
      const mediaTypes = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
      callback(!mediaTypes.includes('audio'));
      return;
    }
    callback(permission === 'display-capture');
  });

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (mainWindow && webContents && webContents !== mainWindow.webContents) return false;
    if (requestingOrigin && appUrl && !appUrl.startsWith(requestingOrigin)) return false;
    return permission === 'media' || permission === 'display-capture';
  });

  ses.setDisplayMediaRequestHandler((_request, callback) => {
    if (pendingDisplaySource) {
      const source = pendingDisplaySource;
      pendingDisplaySource = null;
      callback({ video: source });
      return;
    }

    desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        if (sources[0]) callback({ video: sources[0] });
        else callback({});
      })
      .catch(() => callback({}));
  });
}

async function createMainWindow() {
  const iconToUse = fs.existsSync(APP_ICON) ? APP_ICON : (fs.existsSync(FALLBACK_ICON) ? FALLBACK_ICON : undefined);
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 980,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    title: `${APP_NAME} v${getCurrentAppVersion()}`,
    backgroundColor: '#070914',
    autoHideMenuBar: true,
    icon: iconToUse,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  // Wymuszaj wyłącznie bezpieczne linki HTTPS na dozwolonych domenach
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (appUrl && url.startsWith(appUrl)) return;
    event.preventDefault();
    openSafeExternal(url);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    pendingDisplaySource = null;
    screenSourcesCache.clear();
  });

  await mainWindow.loadURL(appUrl);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      await applyLocalZipUpdates();
      const activeDist = getActiveDistDir();
      if (!fs.existsSync(path.join(activeDist, 'index.html'))) {
        throw new Error('Brak plików aplikacji dist/index.html.');
      }

      const started = await startStaticServer();
      staticServer = started.server;
      appUrl = started.url;

      app.setAppUserModelId('pl.sn6000w.tvp2textbot2');
      Menu.setApplicationMenu(null);
      registerIpcHandlers();
      configureSession();
      await createMainWindow();

      updateWatchTimer = setInterval(() => {
        applyLocalZipUpdates().catch(() => {});
      }, 4000);
    } catch (error) {
      dialog.showErrorBox(APP_NAME, `Nie udało się uruchomić aplikacji.\n\n${error?.message || error}`);
      app.quit();
    }
  });

  app.on('activate', () => {
    if (!mainWindow && appUrl) createMainWindow().catch(() => {});
  });

  app.on('window-all-closed', () => {
    if (updateWatchTimer) { clearInterval(updateWatchTimer); updateWatchTimer = null; }
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (updateWatchTimer) { clearInterval(updateWatchTimer); updateWatchTimer = null; }
    if (staticServer) {
      try { staticServer.close(); } catch { /* ignore */ }
      staticServer = null;
    }
  });
}
