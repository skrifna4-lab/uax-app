param(
  [switch]$BuildOnly,
  [switch]$LocalOnly,
  [switch]$AutoBump,
  [string]$NotifyUsers = 'true',
  [string]$ServerUrl = 'https://uax.skrifna.uk',
  [string]$Token = '',
  [string]$Version = '',
  [int]$VersionCode = 0,
  [string[]]$Notes = @(),
  [string]$NotesText = ''
)

$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $PSScriptRoot
$portalDir = Join-Path (Split-Path -Parent $appDir) 'BACKEND'
$ServerUrl = $ServerUrl.Trim().TrimEnd('/')

Set-Location -LiteralPath $appDir

$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$gradlePath = Join-Path $appDir 'android\app\build.gradle'
$gradleText = [System.IO.File]::ReadAllText($gradlePath)
$updaterPath = Join-Path $appDir 'src\lib\updater\index.ts'
$updaterText = [System.IO.File]::ReadAllText($updaterPath)

$currentVer = if ($gradleText -match 'versionName\s+"([^"]+)"') { $Matches[1] } else { '1.0.0' }
$currentCode = if ($gradleText -match 'versionCode\s+(\d+)') { [int]$Matches[1] } else { 1 }

if ($AutoBump) {
  if (-not $Version) {
    $parts = $currentVer.Split('.')
    if ($parts.Length -ge 3 -and ($parts[-1] -match '^\d+$')) {
      $parts[-1] = ([int]$parts[-1] + 1).ToString()
      $Version = $parts -join '.'
    } else {
      $Version = "$currentVer.1"
    }
  }
  if ($VersionCode -le 0) {
    $VersionCode = $currentCode + 1
  }
} else {
  if (-not $Version) { $Version = $currentVer }
  if ($VersionCode -le 0) { $VersionCode = $currentCode }
}

if (-not $BuildOnly -and -not $LocalOnly) {
  $resolvedToken = $Token
  if (-not $resolvedToken) { $resolvedToken = $env:UAX_PUBLISH_TOKEN }
  if (-not $resolvedToken) { $resolvedToken = [Environment]::GetEnvironmentVariable('UAX_PUBLISH_TOKEN', 'User') }
  if (-not $resolvedToken) { $resolvedToken = [Environment]::GetEnvironmentVariable('UAX_PUBLISH_TOKEN', 'Machine') }
  if (-not $resolvedToken) {
    throw "No se encontro UAX_PUBLISH_TOKEN en variables de entorno. Configuralo con: setx UAX_PUBLISH_TOKEN `"TU_TOKEN`""
  }
  $resolvedToken = $resolvedToken.Trim()
}

if ($Version -and $VersionCode -gt 0) {
  $gradleText = [regex]::Replace($gradleText, 'versionCode\s+\d+', "versionCode $VersionCode")
  $gradleText = [regex]::Replace($gradleText, 'versionName\s+"[^"]+"', "versionName `"$Version`"")
  [System.IO.File]::WriteAllText($gradlePath, $gradleText)

  $updaterText = [regex]::Replace($updaterText, "export const APP_VERSION = '[^']+';", "export const APP_VERSION = '$Version';")
  $updaterText = [regex]::Replace($updaterText, "export const APP_VERSION_CODE = \d+;", "export const APP_VERSION_CODE = $VersionCode;")
  [System.IO.File]::WriteAllText($updaterPath, $updaterText, [System.Text.UTF8Encoding]::new($false))
}

$changelogList = [System.Collections.Generic.List[string]]::new()
if ($NotesText) {
  foreach ($part in ($NotesText -split ';|\r?\n')) {
    $trimmed = $part.Trim()
    if ($trimmed) { $changelogList.Add($trimmed) }
  }
} elseif ($Notes -and $Notes.Count -gt 0) {
  foreach ($n in $Notes) {
    if ($n -and $n.Trim()) { $changelogList.Add($n.Trim()) }
  }
}
if ($changelogList.Count -eq 0) {
  $changelogList.Add('Mejoras de rendimiento y correcciones generales.')
}
$changelogItems = $changelogList.ToArray()

Write-Host "Compilando UAX v$Version (Build $VersionCode)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

npx cap sync android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

& (Join-Path $appDir 'android\gradlew.bat') -p (Join-Path $appDir 'android') assembleRelease
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkSrc = Join-Path $appDir 'android\app\build\outputs\apk\release\app-release.apk'
if (!(Test-Path -LiteralPath $apkSrc)) {
  throw "No se encontro el APK generado en $apkSrc"
}

if ($BuildOnly) {
  Write-Host "APK compilado: $apkSrc" -ForegroundColor Green
  exit 0
}

# Copia espejo local en BACKEND/releases (solo como respaldo local)
$releasesDir = Join-Path $portalDir 'releases'
if (Test-Path -LiteralPath $portalDir) {
  if (!(Test-Path -LiteralPath $releasesDir)) {
    New-Item -ItemType Directory -Path $releasesDir -Force | Out-Null
  }

  $latestApk = Join-Path $releasesDir 'uax-latest.apk'
  $tmpApk = Join-Path $releasesDir '.uax-latest.apk.tmp'
  [System.IO.File]::Copy($apkSrc, $tmpApk, $true)
  if (Test-Path -LiteralPath $latestApk) { Remove-Item -LiteralPath $latestApk -Force }
  Rename-Item -LiteralPath $tmpApk -NewName 'uax-latest.apk' -Force

  Get-ChildItem -LiteralPath $releasesDir -Filter '*.apk' -File | Where-Object { $_.Name -ne 'uax-latest.apk' } | Remove-Item -Force -ErrorAction SilentlyContinue

  $fileInfo = Get-Item -LiteralPath $latestApk
  $sizeBytes = $fileInfo.Length
  $sizeMB = [math]::Round($sizeBytes / 1MB, 2).ToString([System.Globalization.CultureInfo]::InvariantCulture)
  $hash = (Get-FileHash -LiteralPath $latestApk -Algorithm SHA256).Hash.ToLower()
  $releaseDate = (Get-Date).ToString('yyyy-MM-dd')

  $versionJsonPath = Join-Path $releasesDir 'version.json'
  $history = @()
  if (Test-Path -LiteralPath $versionJsonPath) {
    try {
      $prev = Get-Content -LiteralPath $versionJsonPath -Raw | ConvertFrom-Json
      if ($prev.history) { $history = @($prev.history) }
    } catch {}
  }

  $newEntry = [ordered]@{
    version     = $Version
    versionCode = $VersionCode
    releaseDate = $releaseDate
    sizeMB      = $sizeMB
    file        = "uax-v$Version.apk"
    changelog   = $changelogItems
  }
  $history = @($newEntry) + @($history | Where-Object { $_.versionCode -ne $VersionCode } | Select-Object -First 9)

  $manifest = [ordered]@{
    appName     = 'UAX'
    packageId   = 'uax.uax'
    version     = $Version
    versionCode = $VersionCode
    releaseDate = $releaseDate
    sizeBytes   = $sizeBytes
    sizeMB      = $sizeMB
    sha256      = $hash
    apkUrl      = "$ServerUrl/apk/uax-latest.apk"
    changelog   = $changelogItems
    history     = $history
  }

  $jsonOut = $manifest | ConvertTo-Json -Depth 6
  [System.IO.File]::WriteAllText($versionJsonPath, $jsonOut, [System.Text.UTF8Encoding]::new($false))
  Write-Host "Copia local actualizada ($sizeMB MB, SHA256: $hash)" -ForegroundColor DarkCyan
}

if ($LocalOnly) {
  Write-Host "Modo LocalOnly: omitiendo subida remota a $ServerUrl" -ForegroundColor Yellow
  exit 0
}

$publishEndpoint = "$ServerUrl/api/v1/releases/publish"
$changelogJoined = ($changelogItems -join "`n")
$notifyStr = if ($NotifyUsers.Trim().ToLower() -in @('true', '1', 's', 'si', 'y', 'yes', '$true')) { 'true' } else { 'false' }

# Subir APK tambien al CDN publico (GitHub Releases skrifna4-lab/uax-releases) si gh + GH_TOKEN estan disponibles
$cdnUrl = ''
$ghToken = $env:GH_TOKEN
if (-not $ghToken) { $ghToken = [Environment]::GetEnvironmentVariable('GH_TOKEN', 'User') }
$ghBin = if (Get-Command gh -ErrorAction SilentlyContinue) { 'gh' } elseif (Test-Path 'C:\Program Files\GitHub CLI\gh.exe') { 'C:\Program Files\GitHub CLI\gh.exe' } else { '' }
if ($ghToken -and $ghBin) {
  try {
    $env:GH_TOKEN = $ghToken
    $cdnRepo = 'skrifna4-lab/uax-releases'
    $tagName = "v$Version"
    $assetName = "uax-v$Version.apk"
    $tmpCdnApk = Join-Path $env:TEMP $assetName
    [System.IO.File]::Copy($apkSrc, $tmpCdnApk, $true)
    Write-Host "Subiendo $assetName a GitHub Releases CDN ($cdnRepo)..." -ForegroundColor Cyan
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $ghBin release view $tagName --repo $cdnRepo 2>$null | Out-Null
    $releaseExists = ($LASTEXITCODE -eq 0)
    if ($releaseExists) {
      & $ghBin release upload $tagName $tmpCdnApk --repo $cdnRepo --clobber 2>&1 | Out-Null
    } else {
      $notesMd = ($changelogItems | ForEach-Object { "- $_" }) -join "`n"
      & $ghBin release create $tagName $tmpCdnApk --repo $cdnRepo --title "UAX $tagName (Build $VersionCode)" --notes $notesMd 2>&1 | Out-Null
    }
    $ghExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    if ($ghExit -eq 0) {
      $cdnUrl = "https://github.com/$cdnRepo/releases/download/$tagName/$assetName"
      Write-Host "CDN listo: $cdnUrl" -ForegroundColor DarkGreen
    } else {
      Write-Host "Aviso: gh exited with code $ghExit al subir CDN." -ForegroundColor Yellow
    }
    Remove-Item -LiteralPath $tmpCdnApk -Force -ErrorAction SilentlyContinue
  } catch {
    $ErrorActionPreference = 'Stop'
    Write-Host "Aviso: no se pudo subir a GitHub Releases CDN ($($_.Exception.Message)), se usara subida directa al backend." -ForegroundColor Yellow
  }
}

Write-Host "Subiendo UAX v$Version (Build $VersionCode) a $publishEndpoint ..." -ForegroundColor Cyan

$curlArgs = @(
  '-sS', '-w', "`n%{http_code}", '-X', 'POST', $publishEndpoint,
  '-H', "Authorization: Bearer $resolvedToken",
  '-F', "apk=@$apkSrc",
  '-F', "version=$Version",
  '-F', "versionCode=$VersionCode",
  '-F', 'packageId=uax.uax',
  '-F', "changelog=$changelogJoined",
  '-F', "notifyUsers=$notifyStr"
)
if ($cdnUrl) {
  $curlArgs += @('-F', "cdnUrl=$cdnUrl")
}

$respRaw = & curl.exe @curlArgs

if ($LASTEXITCODE -ne 0) {
  throw "Error ejecutando curl.exe al subir el APK (exit $LASTEXITCODE)"
}

$lines = $respRaw -split "`r?`n"
$httpCode = $lines[-1].Trim()
$bodyText = ($lines[0..($lines.Length - 2)] -join "`n").Trim()

if ($httpCode -notmatch '^20\d$') {
  throw "Error del servidor ($httpCode) al publicar en $publishEndpoint`: $bodyText"
}

$parsed = $bodyText | ConvertFrom-Json
if (-not $parsed.ok) {
  throw "El servidor rechazo la publicacion: $bodyText"
}

Write-Host ("PUBLICACION EXITOSA: UAX v{0} (Build {1}) - {2} MB - Push={3}" -f `
  $parsed.manifest.version, `
  $parsed.manifest.versionCode, `
  $parsed.manifest.sizeMB, `
  $parsed.pushScheduled) -ForegroundColor Green
Write-Host ("Descarga directa: {0}" -f $parsed.manifest.apkUrl) -ForegroundColor Green
