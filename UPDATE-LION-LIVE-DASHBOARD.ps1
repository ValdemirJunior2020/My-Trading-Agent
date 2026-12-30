param([string]$Root = "$env:USERPROFILE\Downloads\TRADING-TOOLS\My-Trading-Agent")
$ErrorActionPreference = 'Stop'
$path = Join-Path $Root 'dashboard-layout.mjs'
if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Dashboard file not found: $path" }
$old = [IO.File]::ReadAllText($path)
if ($old.Contains('LIVE BROKER HOLDINGS V1')) {
    Write-Host 'Already installed. Refresh Lion with Ctrl+F5.'
    exit 0
}
$anchor = '      const history=s?.brokerDiagnostics?.observedFills;'
if ($old.IndexOf($anchor) -lt 0 -or $old.IndexOf($anchor) -ne $old.LastIndexOf($anchor)) {
    throw 'Unexpected dashboard version. Nothing changed.'
}
$addition = @'
      // LIVE BROKER HOLDINGS V1 — read-only rendering, independent of paper.
      const positionReport=s?.brokerDiagnostics?.positionSnapshot;
      const holdingsVerified=verified&&positionReport?.status==='READ_ONLY_NORMALIZED'&&Array.isArray(positionReport.positions);
      const holdings=holdingsVerified?positionReport.positions.filter(p=>typeof p?.ticker==='string'&&Number.isFinite(Number(p.quantity))&&Number(p.quantity)>0):[];
      setRow(summary,'Holdings',holdingsVerified?String(holdings.length):'—');
      setRow(summary,'Available cash (includes vault)',verified?usd(snapshot.cash):'—');
      const costs=holdings.map(p=>p.averageBuyPrice!=null&&Number.isFinite(Number(p.averageBuyPrice))&&Number(p.averageBuyPrice)>0?Number(p.quantity)*Number(p.averageBuyPrice):NaN);
      const costKnown=holdingsVerified&&costs.every(Number.isFinite);
      setRow(summary,'Invested capital',costKnown?'≈ '+usd(costs.reduce((sum,n)=>sum+n,0)):'—');
      setRow(summary,'Maximum per purchase',automatic?usd(s.auto.purchaseLimit):'—');
      setRow(summary,'Exit rule',typeof s?.auto?.profitPolicy==='string'&&s.auto.profitPolicy.includes('030_PERCENT_PEAK')?'0.30% net peak / trailing':'See active profit policy');
      let liveDetails=document.getElementById('lion-broker-holdings-v1');
      if(!liveDetails){liveDetails=node('section');liveDetails.id='lion-broker-holdings-v1';summary.after(liveDetails);}
      liveDetails.replaceChildren(node('h3','','Real broker holdings'),muted(holdingsVerified?(current?'Latest verified broker snapshot':'Last reported broker snapshot; refreshing'):'Holdings unavailable; not treated as empty.'));
      if(holdingsVerified){
        if(!holdings.length)liveDetails.append(muted('No reported open holdings.'));
        for(const p of holdings)liveDetails.append(row(p.ticker+' · '+Number(p.quantity)+' share(s)',p.averageBuyPrice!=null&&Number.isFinite(Number(p.averageBuyPrice))&&Number(p.averageBuyPrice)>0?usd(Number(p.averageBuyPrice))+' avg':'Cost unavailable'));
        if(costKnown)liveDetails.append(row('Reported acquisition cost',usd(costs.reduce((sum,n)=>sum+n,0))),muted('Reported average cost; not verified tax basis. No per-stock mark inferred.'));
      }
      const brokerFills=s?.brokerDiagnostics?.observedFills;
      liveDetails.append(node('h3','','Recent real executions'));
      const fills=verified&&brokerFills?.status==='BROKER_FILLS_OBSERVED'&&Array.isArray(brokerFills.fills)?brokerFills.fills.filter(f=>typeof f?.ticker==='string'&&['BUY','SELL'].includes(f.side)&&Number.isFinite(Number(f.quantity))&&Number(f.quantity)>0&&Number.isFinite(Number(f.price))&&Number(f.price)>0&&Number.isFinite(Date.parse(f.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,6):[];
      if(!fills.length)liveDetails.append(muted('No recent verified executions available.'));
      for(const f of fills){
        const line=row(f.side+' '+Number(f.quantity)+' '+f.ticker,usd(Number(f.price)));
        liveDetails.append(line,muted(new Date(f.at).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'));
      }

'@
$nl = if ($old.Contains("`r`n")) { "`r`n" } else { "`n" }
$addition = ($addition -replace '\r?\n', $nl)
$new = $old.Replace($anchor, $addition + $nl + $anchor)
$temp = Join-Path $Root ("dashboard-layout.patch-" + [guid]::NewGuid().ToString('N') + ".mjs")
$backup = $path + ".backup-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
try {
    [IO.File]::WriteAllText($temp, $new, (New-Object System.Text.UTF8Encoding($false)))
    & node --check $temp
    if ($LASTEXITCODE -ne 0) { throw 'Syntax check failed. Nothing changed.' }
    if ([IO.File]::ReadAllText($path) -cne $old) { throw 'Dashboard changed during validation. Nothing changed.' }
    [IO.File]::Replace($temp, $path, $backup)
    Write-Host "SUCCESS - Live holdings and recent real executions restored." -ForegroundColor Green
    Write-Host "Backup: $backup"
    Write-Host "No trading rules, accounts, processes or paper data changed. Refresh Lion with Ctrl+F5."
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
}
