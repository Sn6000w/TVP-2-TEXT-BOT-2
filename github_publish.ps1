param(
  [ValidateSet("first", "release")]
  [string]$Mode = "first"
)

$ErrorActionPreference = "Continue"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Write-Utf8NoBom([string]$FilePath, [string]$Text) {
  [System.IO.File]::WriteAllText($FilePath, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

$appDir = [System.IO.Path]::GetFullPath($PSScriptRoot)
Set-Location $appDir
$defaultRepoUrl = "https://github.com/Sn6000w/TVP-2-TEXT-BOT-2.git"
$defaultSlug = "Sn6000w/TVP-2-TEXT-BOT-2"

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Host "[BLAD] Nie znaleziono programu Git!" -ForegroundColor Red
  exit 1
}

# 1. Skan sekretow
Write-Host "[1/4] Skanowanie bezpieczenstwa (wycieki kluczy API i sekretow)..." -ForegroundColor Cyan
$selfSkip = @("github_publish.ps1", "build-windows.yml", "Opublikuj_Na_GitHub.bat", "Wydaj_Nowa_Wersje_GitHub.bat")
$binExts = @(".png", ".ico", ".jpg", ".jpeg", ".zip", ".exe", ".wasm", ".gz", ".woff", ".woff2")
$hits = Get-ChildItem -Recurse -File | Where-Object {
  $_.FullName -notmatch '\\(node_modules|dist_build|\.git)\\' -and
  ($selfSkip -notcontains $_.Name) -and
  ($binExts -notcontains $_.Extension.ToLower())
} | Select-String -Pattern '(AIza[0-9A-Za-z_\-]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,})' -ErrorAction SilentlyContinue

if ($hits) {
  Write-Host "[STOP] WYKRYTO POTENCJALNY SEKRET:" -ForegroundColor Red
  $hits | ForEach-Object { Write-Host (" - " + $_.Path + ":" + $_.LineNumber) -ForegroundColor Yellow }
  exit 1
}

$pkgPath = Join-Path $appDir "package.json"
$pkg = Get-Content $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$curVer = [string]$pkg.version

if ($Mode -eq "first") {
  $inUrl = Read-Host ("Adres GitHub [ENTER = " + $defaultRepoUrl + "]")
  $repoUrl = if ([string]::IsNullOrWhiteSpace($inUrl)) { $defaultRepoUrl } else { $inUrl.Trim() }
  $newVer = $curVer
  $commitMsg = "Release v$newVer - TVP-2-TEXT-BOT-2 (Pasek Zyczen PRO)"
} else {
  $inVer = Read-Host ("Podaj nowa wersje (np. 1.0.5 lub ENTER = " + $curVer + ")")
  $newVer = if ([string]::IsNullOrWhiteSpace($inVer)) { $curVer } else { $inVer.Trim().TrimStart("v") }
  if ($newVer -notmatch '^\d+\.\d+\.\d+$') { Write-Host "[BLAD] Format X.Y.Z!" -ForegroundColor Red; exit 1 }
  $pkg.version = $newVer
  Write-Utf8NoBom $pkgPath ($pkg | ConvertTo-Json -Depth 10)
  foreach ($vf in @("version.json", "dist\version.json")) {
    $vp = Join-Path $appDir $vf
    if (Test-Path $vp) {
      $vj = Get-Content $vp -Raw -Encoding UTF8 | ConvertFrom-Json
      $vj.version = $newVer; $vj.tag = "v$newVer"
      if ($vj.PSObject.Properties.Name -contains "download_url") {
        $vj.download_url = "https://github.com/$defaultSlug/releases/latest/download/TVP-2-TEXT-BOT-2-v$newVer.zip"
      }
      Write-Utf8NoBom $vp ($vj | ConvertTo-Json -Depth 5)
    }
  }
  foreach ($rf in @("dist\index.html", "dist\pro-addon.js", "INSTRUKCJA.txt", "Aktualizuj_Teraz.bat", "Uruchom_Teraz_Bez_Budowania.bat", "Zbuduj_EXE.bat")) {
    $rp = Join-Path $appDir $rf
    if (Test-Path $rp) {
      $rt = [System.IO.File]::ReadAllText($rp, [System.Text.Encoding]::UTF8)
      $rt = $rt -replace "const APP_VERSION = '[^']+';", ("const APP_VERSION = '" + $newVer + "';")
      $rt = $rt -replace 'v\d+\.\d+\.\d+', ("v" + $newVer)
      Write-Utf8NoBom $rp $rt
    }
  }
  $inMsg = Read-Host "Opis zmian (ENTER = domyslny)"
  $commitMsg = if ([string]::IsNullOrWhiteSpace($inMsg)) { "Release v$newVer - TVP-2-TEXT-BOT-2" } else { $inMsg.Trim() }
  $repoUrl = $defaultRepoUrl
}

Write-Host "[2/4] Commit zmian (UTF-8 bez BOM)..." -ForegroundColor Cyan
if (-not (Test-Path (Join-Path $appDir ".git"))) { & git init -b main | Out-Null }
$null = & git remote get-url origin 2>$null
if ($LASTEXITCODE -eq 0) { & git remote set-url origin $repoUrl } else { & git remote add origin $repoUrl }
& git add -A
& git commit -m $commitMsg

Write-Host "[3/4] Wysylanie na GitHub (origin main)..." -ForegroundColor Cyan
& git push -u origin main
if ($LASTEXITCODE -ne 0) { Write-Host "[BLAD] Push nie powiodl sie!" -ForegroundColor Red; exit 1 }

Write-Host "[4/4] Gotowe! Sprawdz GitHub Actions i Releases: https://github.com/$defaultSlug/releases" -ForegroundColor Green
