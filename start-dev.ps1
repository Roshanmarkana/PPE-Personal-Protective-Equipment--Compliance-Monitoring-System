# SafeGuard AI - Unified Windows Development Launcher
# Launches Backend API (:5000), AI Worker (:8000), and Frontend (:5173) in separate PowerShell windows.
# Usage: .\start-dev.ps1

param(
    [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " SafeGuard AI - PPE Compliance Monitoring System Launcher" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Ensure .env files exist (copy from .env.example if missing)
$envPairs = @(
    @{ Example = (Join-Path $RootDir ".env.example"); Target = (Join-Path $RootDir ".env"); Label = "Frontend .env" },
    @{ Example = (Join-Path $RootDir "backend\.env.example"); Target = (Join-Path $RootDir "backend\.env"); Label = "Backend backend\.env" },
    @{ Example = (Join-Path $RootDir "ai-worker\.env.example"); Target = (Join-Path $RootDir "ai-worker\.env"); Label = "AI Worker ai-worker\.env" }
)

foreach ($pair in $envPairs) {
    if (-not (Test-Path $pair.Target)) {
        if (Test-Path $pair.Example) {
            Copy-Item -Path $pair.Example -Destination $pair.Target
            Write-Host "[WARN] Created $($pair.Label) from template. Review credentials before production use." -ForegroundColor Yellow
        } else {
            Write-Error "Missing both $($pair.Target) and $($pair.Example)."
        }
    }
}

# 2. Locate Python interpreter for AI Worker
$WinVenvPython = Join-Path $RootDir "ai-worker\.venv-win\Scripts\python.exe"
$VenvPython    = Join-Path $RootDir "ai-worker\.venv\Scripts\python.exe"
$AltVenvPython = Join-Path $RootDir "ai-worker\venv\Scripts\python.exe"

if (Test-Path $WinVenvPython) {
    $PythonExe = $WinVenvPython
} elseif (Test-Path $VenvPython) {
    $PythonExe = $VenvPython
} elseif (Test-Path $AltVenvPython) {
    $PythonExe = $AltVenvPython
} else {
    $PythonExe = "python"
}

if (-not $SkipChecks) {
    # Check Node / npm
    if (-not (Get-Command "node" -ErrorAction SilentlyContinue)) {
        Write-Error "Node.js is not installed or not on PATH. Install Node.js 20+ LTS first."
    }

    # Check Frontend node_modules
    if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
        Write-Error "Frontend dependencies missing. Run 'npm install' in '$RootDir' first."
    }

    # Check Backend node_modules
    if (-not (Test-Path (Join-Path $RootDir "backend\node_modules"))) {
        Write-Error "Backend dependencies missing. Run 'cd backend; npm install' first."
    }

    # Check AI Worker YOLO weights
    $ModelPath = Join-Path $RootDir "ai-worker\models\ppe_yolov8n.pt"
    if (-not (Test-Path $ModelPath)) {
        Write-Error "Missing YOLO PPE model at '$ModelPath'. Run 'git lfs pull' or check PPE_MODEL_PATH in ai-worker\.env."
    }
    if ((Get-Item $ModelPath).Length -lt 10000) {
        Write-Error "'$ModelPath' looks like an unpulled Git LFS pointer file. Run 'git lfs install; git lfs pull'."
    }
}

$SafeRoot = $RootDir.Replace("'", "''")
$SafeBackend = (Join-Path $RootDir "backend").Replace("'", "''")
$SafeAiWorker = (Join-Path $RootDir "ai-worker").Replace("'", "''")
$SafePython = $PythonExe.Replace("'", "''")

Write-Host "[1/3] Starting Fastify Backend API on http://localhost:5000 ..." -ForegroundColor Green
$BackendCmd = "`$Host.UI.RawUI.WindowTitle = 'SafeGuard Backend (:5000)'; Set-Location '$SafeBackend'; npm.cmd run dev"
Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $BackendCmd)

Start-Sleep -Seconds 2

Write-Host "[2/3] Starting Python AI Worker on http://localhost:8000 ..." -ForegroundColor Green
$AiCmd = "`$Host.UI.RawUI.WindowTitle = 'SafeGuard AI Worker (:8000)'; Set-Location '$SafeAiWorker'; & '$SafePython' -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload --reload-exclude .venv-win --reload-exclude .venv --reload-exclude venv --reload-exclude models"
Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $AiCmd)

Start-Sleep -Seconds 2

Write-Host "[3/3] Starting React + Vite Frontend on http://localhost:5173 ..." -ForegroundColor Green
$FrontendCmd = "`$Host.UI.RawUI.WindowTitle = 'SafeGuard Frontend (:5173)'; Set-Location '$SafeRoot'; npm.cmd run dev"
Start-Process powershell -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $FrontendCmd)

Write-Host ""
Write-Host "All services launched in separate PowerShell windows:" -ForegroundColor Cyan
Write-Host "  - Frontend UI   : http://localhost:5173"
Write-Host "  - Backend API   : http://localhost:5000  (Swagger: http://localhost:5000/documentation)"
Write-Host "  - AI Worker     : http://localhost:8000  (Docs:    http://localhost:8000/docs)"
Write-Host "  - Health Checks : http://localhost:5000/health | http://localhost:8000/health"
