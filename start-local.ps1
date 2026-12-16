$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if (-not (Test-Path "backend\.venv\Scripts\python.exe")) {
    Write-Host "Creating Python virtual environment..."
    python -m venv backend\.venv
    backend\.venv\Scripts\pip.exe install -r backend\requirements.txt
}

if (-not (Test-Path "frontend\dist\index.html")) {
    Write-Host "Building React frontend..."
    Push-Location frontend
    npm install
    npm run build
    Pop-Location
}

Write-Host "Starting TraceCut Studio at http://127.0.0.1:8000"
$env:PYTHONPATH = "$Root\backend"
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
