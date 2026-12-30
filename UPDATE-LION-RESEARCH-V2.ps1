# Update only Lion read-only research files, never the strategy, launcher or broker state.
param([string]$Target = "$env:USERPROFILE\Downloads\TRADING-TOOLS\My-Trading-Agent")
$ErrorActionPreference = 'Stop'
$Target = [IO.Path]::GetFullPath($Target)
if (!(Test-Path (Join-Path $Target 'server.mjs')) -or !(Test-Path (Join-Path $Target 'THE-LION-START.bat'))) { throw 'Existing Lion installation not found. Specify -Target (no changes made).' }
if (Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue) { throw 'Lion is running. Wait for your normal shutdown; this updater will never stop Lion.' }
$files = @('research-intelligence-provider.py','research-intelligence-provider.mjs','research-intelligence-provider.test.mjs','research-intelligence-provider-test.py','research-intelligence.mjs','research-intelligence.test.mjs','research-intelligence-ui.mjs','research-intelligence.css')
$deps = @('research-intelligence-sec.mjs','research-intelligence-sec.test.mjs','original-focus.mjs','market-calendar.mjs','ollama-research-model.mjs','ollama-research-queue.mjs')
$temp = Join-Path ([IO.Path]::GetTempPath()) ('lion-research-v2-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    $archive = Join-Path $temp 'research.zip'
    & git -C $PSScriptRoot archive --format=zip "--output=$archive" origin/main -- $files
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the fetched research update. Run git fetch origin main first.' }
    $stage = Join-Path $temp 'stage'
    Expand-Archive -LiteralPath $archive -DestinationPath $stage
    foreach($f in $deps) { Copy-Item -LiteralPath (Join-Path $Target $f) -Destination $stage }
    Push-Location $stage
    try {
        & node --test research-intelligence.test.mjs research-intelligence-provider.test.mjs research-intelligence-sec.test.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Research tests failed; installed Lion unchanged.' }
        & node --check research-intelligence-ui.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Research UI validation failed; installed Lion unchanged.' }
        $python = Join-Path $env:USERPROFILE 'Downloads\TRADING-TOOLS\ALPACA-DAILY-TRADING\VWPO-Research-Lab\research\.venv-openbb\Scripts\python.exe'
        if (!(Test-Path $python)) { $python = Join-Path $env:USERPROFILE 'Downloads\TRADING-TOOLS\ALPACA-DAILY-TRADING\VWPO-Research-Lab\research\.venv-tradingagents\Scripts\python.exe' }
        if (Test-Path $python) {
            & $python research-intelligence-provider-test.py
            if ($LASTEXITCODE -ne 0) { throw 'Python fixture tests failed; installed Lion unchanged.' }
            & $python -I -c "import yfinance; print('Local yfinance available')"
            if ($LASTEXITCODE -ne 0) { Write-Warning 'yfinance is not importable. Supplemental categories will be unavailable until configured.' }
        } else { Write-Warning 'Existing Alpaca Python not detected; supplement unavailable until LION_RESEARCH_PYTHON is configured.' }
    } finally { Pop-Location }
    if (Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue) { throw 'Lion started during validation. Wait for normal shutdown; no changes made.' }
    $backup = Join-Path (Split-Path $Target -Parent) ('LION-RESEARCH-V2-BACKUP-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,6))
    New-Item -ItemType Directory -Path $backup | Out-Null
    foreach ($f in $files) {
        $old = Join-Path $Target $f
        if (Test-Path -LiteralPath $old) { Copy-Item -LiteralPath $old -Destination $backup }
    }
    try {
        foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $stage $f) -Destination (Join-Path $Target $f) -Force }
    } catch {
        foreach ($f in $files) {
            $old = Join-Path $backup $f
            $dest = Join-Path $Target $f
            if (Test-Path -LiteralPath $old) { Copy-Item -LiteralPath $old -Destination $dest -Force }
            elseif (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }
        }
        throw
    }
    Write-Host "Lion Research Intelligence V2 installed. Backup: $backup"
    Write-Host 'Trading files, settings, launcher and credentials unchanged. Start Lion normally when ready.'
} finally { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
