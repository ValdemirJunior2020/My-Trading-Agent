# Standalone Alpaca updater for existing Lion checkouts. No Lion code is modified.
param(
    [string]$Target = "$env:USERPROFILE\Downloads\TRADING-TOOLS\ALPACA-DAILY-TRADING\VWPO-Research-Lab",
    [switch]$SkipPython
)
$ErrorActionPreference = 'Stop'
$revision = '852f8a7d8175955b80874d40109e3c0a681a7fd0'
$updaterSHA256 = 'aed4143cd33f32d04bbf1f3e159cc44940bb421aa3e5131c217480ccb15503af'
$Target = [IO.Path]::GetFullPath($Target)
foreach ($name in @('server.mjs', 'START-VWPO.bat', '.env')) {
    if (!(Test-Path -LiteralPath (Join-Path $Target $name) -PathType Leaf)) {
        throw "Existing Alpaca installation not found at $Target ($name missing). Lion was not changed."
    }
}
if ($Target -eq [IO.Path]::GetFullPath($PSScriptRoot)) {
    throw 'The target must be the separate Alpaca installation, not this Lion checkout.'
}
$temp = Join-Path ([IO.Path]::GetTempPath()) ('alpaca-update-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    $archive = Join-Path $temp 'alpaca.zip'
    $uri = "https://codeload.github.com/ValdemirJunior2020/VWPO-DAY-TRADE-2026/zip/$revision"
    Write-Host "Downloading pinned Alpaca release $revision to a temporary folder (no git clone)."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $uri -UseBasicParsing -OutFile $archive -TimeoutSec 120
    Expand-Archive -LiteralPath $archive -DestinationPath $temp
    $source = Join-Path $temp ("VWPO-DAY-TRADE-2026-" + $revision)
    $updater = Join-Path $source 'UPDATE-ALPACA-RESEARCH.ps1'
    if (!(Test-Path -LiteralPath $updater -PathType Leaf)) { throw 'Pinned archive missing the expected updater.' }
    if ((Get-FileHash -LiteralPath $updater -Algorithm SHA256).Hash -ne $updaterSHA256) {
        throw 'Updater digest mismatch; installation aborted before modifying any running application.'
    }
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $updater, '-Target', $Target)
    if ($SkipPython) { $arguments += '-SkipPython' }
    & powershell.exe @arguments
    if ($LASTEXITCODE -ne 0) { throw "Alpaca updater returned exit code $LASTEXITCODE." }
    Write-Host 'Alpaca update finished. No Lion launcher, broker credentials or trading files changed.'
} finally {
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
