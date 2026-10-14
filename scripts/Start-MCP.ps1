param(
    [string]$PythonPath,
    [string]$BackendUrl = 'http://127.0.0.1:5000',
    [ValidateSet('stdio', 'streamable-http')][string]$Transport = 'stdio',
    [int]$Port = 8000,
    [string]$PublicOrigin
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not $PythonPath) {
    $venvPython = Join-Path $projectRoot '.venv-mcp\Scripts\python.exe'
    $bundlePython = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
    # The project-local SDK folder is for this checkout's verified runtime.
    if ((Test-Path -LiteralPath (Join-Path $projectRoot '.mcp-deps\mcp')) -and
        (Test-Path -LiteralPath $bundlePython)) {
        $PythonPath = $bundlePython
        $sdkRoot = Join-Path $projectRoot '.mcp-deps'
        $env:PYTHONPATH = "$sdkRoot;$sdkRoot\win32;$sdkRoot\win32\lib;$sdkRoot\pywin32_system32"
    } elseif (Test-Path -LiteralPath $venvPython) {
        $PythonPath = $venvPython
    } else {
        throw 'Install requirements-mcp.txt in a virtual environment, or provide -PythonPath.'
    }
}
$arguments = @((Join-Path $projectRoot 'mcp_server.py'), '--backend-url', $BackendUrl, '--transport', $Transport, '--port', $Port)
if ($PublicOrigin) { $arguments += @('--public-origin', $PublicOrigin) }
& $PythonPath @arguments
exit $LASTEXITCODE
