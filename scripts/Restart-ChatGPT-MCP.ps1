param([string]$BackendUrl = 'http://127.0.0.1:5000')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $projectRoot '.mcp-private\processes.json'
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$old = Get-Process -Id $state.mcp_pid -ErrorAction SilentlyContinue
if (-not $old -or $old.StartTime.ToUniversalTime() -ne ([datetime]$state.mcp_start).ToUniversalTime()) {
    throw 'MCP process identity changed; refusing to stop another process.'
}
$tunnel = Get-Process -Id $state.tunnel_pid -ErrorAction SilentlyContinue
if (-not $tunnel -or $tunnel.StartTime.ToUniversalTime() -ne ([datetime]$state.tunnel_start).ToUniversalTime()) {
    throw 'The saved tunnel is no longer running.'
}
& taskkill.exe /PID $old.Id /T /F | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not stop the old MCP process.' }
$shellExe = (Get-Process -Id $PID).Path
$launcher = Join-Path $PSScriptRoot 'Start-MCP.ps1'
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$launchOptions = @{
    FilePath = $shellExe
    ArgumentList = @('-NoProfile','-File',('"'+$launcher+'"'), '-BackendUrl',$BackendUrl,'-Transport','streamable-http','-PublicOrigin',$state.origin)
    PassThru = $true
    WindowStyle = 'Hidden'
    RedirectStandardError = (Join-Path $projectRoot ".mcp-private\mcp-$stamp.log")
    RedirectStandardOutput = (Join-Path $projectRoot ".mcp-private\mcp-$stamp.out")
}
$process = Start-Process @launchOptions
$state.mcp_pid = $process.Id
$state.mcp_start = $process.StartTime.ToUniversalTime().ToString('o')
$state | ConvertTo-Json | Set-Content -LiteralPath $statePath
Write-Output ('MCP reloaded; tunnel URL unchanged: ' + $state.public_url)
