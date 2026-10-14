param([string]$BackendUrl = 'http://127.0.0.1:5000', [int]$Port = 8000)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$privateDir = Join-Path $projectRoot '.mcp-private'
New-Item -ItemType Directory -Force -Path $privateDir | Out-Null
$statePath = Join-Path $privateDir 'processes.json'
if (Test-Path -LiteralPath $statePath) {
    $old = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    if (Get-Process -Id $old.tunnel_pid -ErrorAction SilentlyContinue) {
        throw 'A tunnel is already running. Use Stop-ChatGPT-MCP.ps1 before starting a new one.'
    }
}
$cloudflared = Join-Path $projectRoot 'tools\cloudflared.exe'
if (-not (Test-Path -LiteralPath $cloudflared)) {
    throw 'Install the official cloudflared client into tools\cloudflared.exe first.'
}
$signature = Get-AuthenticodeSignature -FilePath $cloudflared
if ($signature.Status -ne 'Valid') { throw 'Cloudflare executable signature is not valid.' }
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$tunnelLog = Join-Path $privateDir "tunnel-$stamp.log"
$tunnelOut = Join-Path $privateDir "tunnel-$stamp.out"
$tunnelProcess = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel','--no-autoupdate','--url',"http://127.0.0.1:$Port") -PassThru -WindowStyle Hidden -RedirectStandardError $tunnelLog -RedirectStandardOutput $tunnelOut
$mcpProcess = $null
try {
    $origin = $null
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        if ($tunnelProcess.HasExited) { throw 'Tunnel exited before creating a URL. Check the tunnel log.' }
        if (Test-Path -LiteralPath $tunnelLog) {
            $content = Get-Content -LiteralPath $tunnelLog -Raw
            if ($content -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $origin = $Matches[0]; break }
        }
        Start-Sleep -Milliseconds 500
    }
    if (-not $origin) { throw 'Tunnel URL timed out. Check internet connectivity.' }
    $launcher = Join-Path $PSScriptRoot 'Start-MCP.ps1'
    $mcpLog = Join-Path $privateDir "mcp-$stamp.log"
    $mcpOut = Join-Path $privateDir "mcp-$stamp.out"
    $shellExe = (Get-Process -Id $PID).Path
    $mcpProcess = Start-Process -FilePath $shellExe -ArgumentList @('-NoProfile','-File', ('"'+$launcher+'"'), '-BackendUrl', $BackendUrl, '-Transport','streamable-http','-Port', $Port,'-PublicOrigin',$origin) -PassThru -WindowStyle Hidden -RedirectStandardError $mcpLog -RedirectStandardOutput $mcpOut
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ($mcpProcess.HasExited) { throw 'OAuth MCP server failed to start. Check its log.' }
        try {
            $meta = Invoke-RestMethod "http://127.0.0.1:$Port/.well-known/oauth-authorization-server" -TimeoutSec 2
            if ($meta.issuer.TrimEnd('/') -eq $origin) { break }
        } catch { }
        Start-Sleep -Milliseconds 250
    }
    if (-not $meta -or $meta.issuer.TrimEnd('/') -ne $origin) { throw 'OAuth listener readiness check failed.' }
    $state = @{tunnel_pid=$tunnelProcess.Id; mcp_pid=$mcpProcess.Id; origin=$origin; public_url="$origin/mcp"; started_at=[DateTimeOffset]::UtcNow.ToString('o'); tunnel_start=$tunnelProcess.StartTime.ToUniversalTime().ToString('o'); mcp_start=$mcpProcess.StartTime.ToUniversalTime().ToString('o')}
    $state | ConvertTo-Json | Set-Content -LiteralPath $statePath
    try {
        Invoke-RestMethod "$BackendUrl/api/mcp/connection" -Method Post -ContentType 'application/json' -Body (@{public_url="$origin/mcp"}|ConvertTo-Json) -TimeoutSec 3 | Out-Null
    } catch {
        Write-Output 'Restart HomeTheaterX to load its updated Settings API; then save the URL shown below.'
    }
    Write-Output "ChatGPT MCP URL: $origin/mcp"
    Write-Output 'Choose OAuth in ChatGPT. Use Show pairing key in HomeTheaterX Settings to approve.'
    Write-Output 'Temporary test link: it changes when the tunnel restarts.'
} catch {
    if ($mcpProcess -and -not $mcpProcess.HasExited) {
        & taskkill.exe /PID $mcpProcess.Id /T /F | Out-Null
    }
    if (-not $tunnelProcess.HasExited) { Stop-Process -Id $tunnelProcess.Id }
    throw
}
