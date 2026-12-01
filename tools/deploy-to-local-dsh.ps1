# deploy-to-local-dsh.ps1
#
# Deploy this plugin (dsh-requirement-dev-workbench) to a local DSH profile.
#
# This script exists to prevent a recurring, self-inflicted outage:
#   Windows PowerShell 5.1 `Set-Content -Encoding UTF8` writes a UTF-8 BOM.
#   DSH's readProfileManifest does a bare JSON.parse and dies on a BOM
#   ("Unexpected token '', is not valid JSON") -> DSH fails to start.
#   Every manual deploy that rewrote package.json with Set-Content -Encoding UTF8
#   reintroduced the BOM. This script always writes UTF-8 WITHOUT BOM.
#
# Steps:
#   1. npm pack -> dist\deploy-<stamp>\*.tgz
#   2. Back up the profile package.json
#   3. Point the dependency at the new tgz, writing UTF-8 WITHOUT BOM
#   4. pnpm install (CI=true + --no-frozen-lockfile so it works without a TTY)
#   5. Verify: no BOM, JSON valid, installed files match the packed source
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File .\tools\deploy-to-local-dsh.ps1
#   powershell -ExecutionPolicy Bypass -File .\tools\deploy-to-local-dsh.ps1 -ProfileDir "C:\Users\EDY\.dsh\profiles\desktop"
#
# NOTE: ASCII-only on purpose (PS 5.1 reads BOM-less UTF-8 .ps1 as ANSI).

[CmdletBinding()]
param(
    [string]$ProfileDir = (Join-Path $env:USERPROFILE '.dsh\profiles\desktop'),
    [string]$PluginDir  = ''
)

$ErrorActionPreference = 'Stop'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# $PSScriptRoot is not available inside param() default values on PS 5.1,
# so resolve the plugin dir here (parent of this tools\ directory).
if (-not $PluginDir) {
    $scriptDir = $PSScriptRoot
    if (-not $scriptDir) {
        $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    }
    $PluginDir = Split-Path -Parent $scriptDir
}

function Write-Utf8NoBom([string]$Path, [string]$Text) {
    [System.IO.File]::WriteAllText($Path, $Text, $utf8NoBom)
}

Write-Host "=== deploy dsh-requirement-dev-workbench ===" -ForegroundColor Cyan
Write-Host ("plugin dir : {0}" -f $PluginDir)
Write-Host ("profile dir: {0}" -f $ProfileDir)

$manifestPath = Join-Path $ProfileDir 'package.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
    throw "Profile package.json not found: $manifestPath"
}
if (-not (Test-Path -LiteralPath (Join-Path $PluginDir 'package.json'))) {
    throw "Plugin package.json not found under: $PluginDir"
}

# --- 1. npm pack ---
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$outDir = Join-Path $PluginDir ("dist\deploy-{0}" -f $stamp)
New-Item -ItemType Directory -Path $outDir -Force | Out-Null

Write-Host "`n[1/5] npm pack" -ForegroundColor Cyan
Push-Location $PluginDir
try {
    # npm writes its notices to stderr; do not let that trip $ErrorActionPreference=Stop.
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $packOut = npm pack --pack-destination $outDir 2>&1
    $packCode = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    $packOut | Where-Object { $_ -match 'filename|shasum|total files' } | ForEach-Object { Write-Host ("  {0}" -f $_) }
    if ($packCode -ne 0) { throw "npm pack failed with exit $packCode" }
    $tgz = Get-ChildItem -LiteralPath $outDir -Filter '*.tgz' | Select-Object -First 1
    if (-not $tgz) { throw 'npm pack produced no .tgz' }
} finally {
    Pop-Location
}
$tgzUrl = 'file:' + ($tgz.FullName -replace '\\', '/')
Write-Host ("  tgz: {0}" -f $tgz.FullName)

# --- 2. back up manifest ---
Write-Host "`n[2/5] backup profile package.json" -ForegroundColor Cyan
$bak = "{0}.bak-deploy-{1}" -f $manifestPath, (Get-Date -Format 'yyyyMMddHHmmss')
Copy-Item -LiteralPath $manifestPath -Destination $bak -Force
Write-Host ("  backup: {0}" -f (Split-Path -Leaf $bak))

# --- 3. rewrite dependency (UTF-8 WITHOUT BOM) ---
Write-Host "`n[3/5] point dependency at new tgz (no BOM)" -ForegroundColor Cyan
$raw = [System.IO.File]::ReadAllText($manifestPath, [System.Text.Encoding]::UTF8)
$raw = $raw.TrimStart([char]0xFEFF)
$pkg = $raw | ConvertFrom-Json
$pkg.dependencies.'dsh-requirement-dev-workbench' = $tgzUrl
$json = $pkg | ConvertTo-Json -Depth 30
Write-Utf8NoBom $manifestPath $json
Write-Host ("  dependency: {0}" -f $tgzUrl)

# --- 4. pnpm install ---
Write-Host "`n[4/5] pnpm install" -ForegroundColor Cyan
Push-Location $ProfileDir
try {
    $env:CI = 'true'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $installOut = pnpm install --no-frozen-lockfile 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    $installOut | Where-Object { $_ -match 'Packages:|Done|ERR|Error' } | ForEach-Object { Write-Host ("  {0}" -f $_) }
} finally {
    Remove-Item Env:CI -ErrorAction SilentlyContinue
    Pop-Location
}
if ($code -ne 0) { throw "pnpm install failed with exit $code" }

# --- 5. verify ---
Write-Host "`n[5/5] verify" -ForegroundColor Cyan
$bytes = [System.IO.File]::ReadAllBytes($manifestPath)
$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
if ($hasBom) { throw 'BOM reappeared in package.json after write (this must never happen)' }
Write-Host '  package.json: no BOM' -ForegroundColor Green
$null = [System.IO.File]::ReadAllText($manifestPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
Write-Host '  package.json: JSON valid' -ForegroundColor Green

$installed = Join-Path $ProfileDir 'node_modules\dsh-requirement-dev-workbench'
foreach ($rel in @('lib\client.js', 'dsh\index.js')) {
    $a = Join-Path $installed $rel
    $b = Join-Path $PluginDir $rel
    if (-not (Test-Path -LiteralPath $a)) { throw "installed file missing: $a" }
    $ha = (Get-FileHash -LiteralPath $a -Algorithm SHA256).Hash
    $hb = (Get-FileHash -LiteralPath $b -Algorithm SHA256).Hash
    if ($ha -ne $hb) { throw "installed $rel does not match source (hash mismatch)" }
    Write-Host ("  {0}: matches source" -f $rel) -ForegroundColor Green
}

Write-Host "`nDone. Restart DSH to load the new code." -ForegroundColor Green
