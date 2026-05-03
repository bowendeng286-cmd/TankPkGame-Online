$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$serverDir = Join-Path $root 'server'

if (-not (Test-Path (Join-Path $serverDir 'node_modules'))) {
    Push-Location $serverDir
    try {
        npm install
    } finally {
        Pop-Location
    }
}

Start-Process -FilePath 'node' -ArgumentList @('server/server.js') -WorkingDirectory $root -WindowStyle Hidden
Write-Host 'Server started. Open http://localhost:3000 in the browser.'
