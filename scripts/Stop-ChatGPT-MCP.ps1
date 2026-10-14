$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$statePath = Join-Path $projectRoot '.mcp-private\processes.json'
if (-not (Test-Path -LiteralPath $statePath)) { Write-Output 'No saved tunnel process.'; exit }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
foreach ($entry in @(@{id=$state.mcp_pid; start=$state.mcp_start}, @{id=$state.tunnel_pid; start=$state.tunnel_start})) {
    $process = Get-Process -Id $entry.id -ErrorAction SilentlyContinue
    if ($process -and $process.StartTime.ToUniversalTime() -eq ([datetime]$entry.start).ToUniversalTime()) {
        & taskkill.exe /PID $process.Id /T /F | Out-Null
    }
}
Remove-Item -LiteralPath $statePath
Write-Output 'MCP tunnel stopped. Existing links no longer control this laptop.'
