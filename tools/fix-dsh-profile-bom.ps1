# fix-dsh-profile-bom.ps1
#
# Repair UTF-8 BOM in DSH profile package.json files.
#
# Why this exists:
#   Windows PowerShell 5.1 `Set-Content -Encoding UTF8` writes a UTF-8 BOM.
#   DSH's readProfileManifest does a bare JSON.parse, which fails on a BOM
#   with "Unexpected token '...', is not valid JSON" -> startup fatal.
#   A deploy step that rewrites package.json with Set-Content -Encoding UTF8
#   therefore breaks the next DSH start.
#
# What it does (idempotent):
#   - If a target package.json starts with a BOM: back it up, strip the BOM,
#     write it back as UTF-8 WITHOUT BOM, then validate JSON parses.
#   - If it has no BOM: only validate JSON parses (no write).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File .\tools\fix-dsh-profile-bom.ps1 -All
#   powershell -ExecutionPolicy Bypass -File .\tools\fix-dsh-profile-bom.ps1 -Path "C:\Users\EDY\.dsh\profiles\desktop\package.json"
#
# NOTE: This file is intentionally ASCII-only. A UTF-8 .ps1 without BOM is
#   read as ANSI by Windows PowerShell 5.1 and can fail to parse if it contains
#   non-ASCII characters.

[CmdletBinding()]
param(
    [switch]$All,
    [string]$Path
)

$ErrorActionPreference = 'Stop'

# Candidate profile package.json files across known DSH homes.
$candidates = @(
    (Join-Path $env:USERPROFILE '.dsh\profiles\desktop\package.json'),
    (Join-Path $env:USERPROFILE '.dsh\profiles\web\package.json'),
    (Join-Path $env:APPDATA 'dsh-desktop\harness\profiles\desktop\package.json'),
    (Join-Path $env:APPDATA 'dsh-desktop\harness\profiles\web\package.json')
)

$targets = @()
if ($Path) {
    $targets = @($Path)
} elseif ($All) {
    $targets = $candidates | Where-Object { Test-Path -LiteralPath $_ }
} else {
    Write-Host 'Specify -All (scan known DSH homes) or -Path <file>.' -ForegroundColor Yellow
    exit 2
}

if (-not $targets -or $targets.Count -eq 0) {
    Write-Host 'No target package.json found.' -ForegroundColor Yellow
    exit 1
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$failed = 0

foreach ($file in $targets) {
    if (-not (Test-Path -LiteralPath $file)) {
        Write-Host ("[skip] not found: {0}" -f $file) -ForegroundColor DarkGray
        continue
    }

    $bytes = [System.IO.File]::ReadAllBytes($file)
    $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)

    if ($hasBom) {
        $stamp = Get-Date -Format 'yyyyMMddHHmmss'
        $bak = "{0}.bak-bomfix-{1}" -f $file, $stamp
        Copy-Item -LiteralPath $file -Destination $bak -Force
        Write-Host ("[bom] {0} -> backup {1}" -f $file, (Split-Path -Leaf $bak)) -ForegroundColor Yellow

        $text = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
        $text = $text.TrimStart([char]0xFEFF)
        [System.IO.File]::WriteAllText($file, $text, $utf8NoBom)
        Write-Host ("[fix] BOM stripped: {0}" -f $file) -ForegroundColor Green
    } else {
        Write-Host ("[ok ] no BOM: {0}" -f $file) -ForegroundColor DarkGray
    }

    # Validate JSON parses either way.
    try {
        $raw = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
        $raw = $raw.TrimStart([char]0xFEFF)
        $null = $raw | ConvertFrom-Json
        Write-Host ("[json] valid: {0}" -f $file) -ForegroundColor Green
    } catch {
        Write-Host ("[json] INVALID: {0} :: {1}" -f $file, $_.Exception.Message) -ForegroundColor Red
        $failed++
    }
}

if ($failed -gt 0) {
    Write-Host ("Done with {0} invalid file(s)." -f $failed) -ForegroundColor Red
    exit 1
}

Write-Host 'All targets OK.' -ForegroundColor Green
exit 0
