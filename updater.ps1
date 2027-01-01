$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression.FileSystem

$appDir = [System.IO.Path]::GetFullPath($PSScriptRoot)
$appDirPrefix = $appDir.TrimEnd('\') + '\'
$updateDir = Join-Path (Join-Path $env:USERPROFILE "Downloads") "TVP 2 Bot 2 Update"
if (-not (Test-Path $updateDir)) { New-Item -ItemType Directory -Path $updateDir -Force | Out-Null }

function Write-Utf8NoBom([string]$FilePath, [string]$Text) {
  [System.IO.File]::WriteAllText($FilePath, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

$pkgPath = Join-Path $appDir "package.json"
$savedRepo = "Sn6000w/TVP-2-TEXT-BOT-2"
$curVer = "1.0.0"
if (Test-Path $pkgPath) {
  try {
    $p = Get-Content $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($p.githubRepo -and ($p.githubRepo -match '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$')) { $savedRepo = $p.githubRepo.Trim() }
    if ($p.version) { $curVer = $p.version.Trim() }
  } catch {}
}

$allowedExts = @(".html", ".js", ".cjs", ".css", ".json", ".wasm", ".gz", ".woff", ".woff2", ".ttf", ".svg", ".png", ".jpg", ".ico", ".ps1", ".bat", ".md", ".txt", ".yml", ".yaml")
$allowedExact = @("LICENSE", ".gitignore")

$zips = @(Get-ChildItem -Path $updateDir -Filter "*.zip" -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
$zipToInstall = $null

if ($zips.Count -gt 0 -and $zips[0].Length -ge 2000) {
  Write-Host ("[1/2] Znaleziono lokalna paczke aktualizacji: " + $zips[0].Name) -ForegroundColor Green
  $zipToInstall = $zips[0].FullName
} else {
  Write-Host ("[1/2] Sprawdzam najnowsze wydanie na GitHub (" + $savedRepo + ")...") -ForegroundColor Cyan
  $hdr = @{ "User-Agent" = "TVP2TextBot2-Updater/$curVer"; "Accept" = "application/vnd.github+json" }
  try {
    $rel = Invoke-RestMethod -Uri ("https://api.github.com/repos/" + $savedRepo + "/releases/latest") -Headers $hdr -TimeoutSec 12
  } catch {
    Write-Host ("[INFO] Brak wydania Release na https://github.com/" + $savedRepo + "/releases") -ForegroundColor Yellow
    exit 0
  }
  $tag = [string]$rel.tag_name
  Write-Host ("      Obecna wersja: v" + $curVer + " | Najnowsza na GitHub: " + $tag) -ForegroundColor Yellow

  $za = $rel.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1
  $dlUrl = if ($za) { [string]$za.browser_download_url } else { [string]$rel.zipball_url }
  if (-not $dlUrl) { Write-Host "[BLAD] Wydanie nie zawiera pliku .zip." -ForegroundColor Red; exit 1 }

  $uri = [Uri]$dlUrl
  $okHosts = @("github.com", "api.github.com", "codeload.github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com")
  if ($uri.Scheme -ne "https" -or ($okHosts -notcontains $uri.Host)) {
    Write-Host "[BLAD] Odrzucono niedozwolony host pobierania!" -ForegroundColor Red
    exit 1
  }

  $safeTag = $tag -replace '[^A-Za-z0-9._-]', '_'
  $dlPath = Join-Path $updateDir ("GitHub_Update_" + $safeTag + ".zip")
  $dlPart = "$dlPath.part"
  try {
    if (Test-Path $dlPart) { Remove-Item -Path $dlPart -Force -ErrorAction SilentlyContinue }
    Invoke-WebRequest -UseBasicParsing -Uri $dlUrl -Headers $hdr -OutFile $dlPart -TimeoutSec 40
    $testArc = [System.IO.Compression.ZipFile]::OpenRead($dlPart); $testArc.Dispose()
    Move-Item -Path $dlPart -Destination $dlPath -Force
  } catch {
    if (Test-Path $dlPart) { Remove-Item -Path $dlPart -Force -ErrorAction SilentlyContinue }
    Write-Host ("[BLAD] Blad pobierania paczki ZIP: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
  }
  $zipToInstall = $dlPath
  $zips = @(Get-ChildItem -Path $updateDir -Filter "*.zip" -File -ErrorAction SilentlyContinue)
}

Write-Host "[2/2] Kontrola bezpieczenstwa (ZIP-Slip) i aktualizacja plikow..." -ForegroundColor Cyan
$arc = [System.IO.Compression.ZipFile]::OpenRead($zipToInstall)
$cnt = 0
try {
  $entries = @()
  $totBytes = 0L
  $hasValidIndex = $false
  foreach ($e in $arc.Entries) {
    if ([string]::IsNullOrEmpty($e.Name)) { continue }
    $n = $e.FullName.Replace("\", "/")
    $segs = $n.Split("/")
    if ($n.Contains([char]0) -or ($segs -contains "..") -or $n.StartsWith("/") -or ($n -match '^[A-Za-z]:')) {
      throw ("Wykryto niebezpieczna sciezke w ZIP (ZIP-Slip): " + $n)
    }
    $totBytes += $e.Length
    if ($totBytes -gt 85000000) { throw "Archiwum ZIP przekracza limit bezpieczenstwa 85 MB!" }
    if ($e.Name -ieq "index.html" -and $e.Length -ge 300) {
      $sr = New-Object System.IO.StreamReader($e.Open(), [System.Text.Encoding]::UTF8)
      try { $html = $sr.ReadToEnd() } finally { $sr.Close() }
      if ($html -match 'Pasek' -or $html -match 'TVP-2-TEXT-BOT-2') { $hasValidIndex = $true }
    }
    $entries += @{ E = $e; N = $n }
  }
  if (-not $hasValidIndex) { throw "Paczka ZIP nie zawiera aplikacji TVP-2-TEXT-BOT-2!" }

  $tops = @($entries | ForEach-Object { $ps = $_.N.Split("/"); if ($ps.Length -gt 1) { $ps[0] } else { "" } } | Select-Object -Unique)
  $strip = if ($tops.Count -eq 1 -and $tops[0]) { $tops[0] + "/" } else { "" }

  foreach ($item in $entries) {
    $rel = $item.N
    if ($strip -and $rel.StartsWith($strip)) { $rel = $rel.Substring($strip.Length) }
    if ([string]::IsNullOrWhiteSpace($rel)) { continue }
    if ($rel.StartsWith(".git/") -or $rel.StartsWith("node_modules/") -or $rel.StartsWith("dist_build/") -or $rel -match '(^|/)\.env') { continue }
    $leaf = [System.IO.Path]::GetFileName($rel)
    $ext = [System.IO.Path]::GetExtension($leaf).ToLower()
    if (($allowedExts -notcontains $ext) -and ($allowedExact -notcontains $leaf)) { continue }
    $dest = [System.IO.Path]::GetFullPath((Join-Path $appDir ($rel.Replace("/", "\"))))
    if (-not $dest.StartsWith($appDirPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Odrzucono zapis poza katalog aplikacji!"
    }
    $parent = [System.IO.Path]::GetDirectoryName($dest)
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($item.E, $dest, $true)
    $cnt++
  }
} finally {
  $arc.Dispose()
}

if ($savedRepo -and (Test-Path $pkgPath)) {
  try {
    $p2 = Get-Content $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $p2.githubRepo) {
      $p2.githubRepo = $savedRepo
      Write-Utf8NoBom $pkgPath ($p2 | ConvertTo-Json -Depth 10)
    }
  } catch {}
}

if ($cnt -gt 0) {
  foreach ($z in $zips) { Remove-Item -Path $z.FullName -Force -ErrorAction SilentlyContinue }
}
Write-Host ("[SUKCES] Zaktualizowano " + $cnt + " plikow TVP-2-TEXT-BOT-2.") -ForegroundColor Green
