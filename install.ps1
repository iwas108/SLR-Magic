# ==============================================================================
# SLR-Magic v2.1+ - Automated Cross-Platform Dependency Installer (Windows)
# ==============================================================================
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host "         SLR-Magic v2.1+ - Monorepo Setup Wizard (Node.js)          " -ForegroundColor Cyan
Write-Host "====================================================================" -ForegroundColor Cyan
Write-Host ""

$PrereqFailed = $false
Write-Host "[1/3] Checking System Prerequisites..." -ForegroundColor Blue

try {
    $nodeVer = & node -v 2>$null
    $nodeMajor = [int](& node -p "process.versions.node.split('.')[0]" 2>$null)
    if ($LASTEXITCODE -eq 0 -and $nodeMajor -ge 22) {
        Write-Host "  [OK] Node.js detected: $nodeVer" -ForegroundColor Green
    } else {
        Write-Host "  [FAIL] Node.js 22+ is required (found: $nodeVer)." -ForegroundColor Red
        $PrereqFailed = $true
    }
} catch {
    Write-Host "  [FAIL] Node.js 22+ is NOT installed or not in PATH." -ForegroundColor Red
    $PrereqFailed = $true
}

try {
    $npmVer = & npm -v 2>$null
    if ($LASTEXITCODE -eq 0 -and $npmVer) {
        Write-Host "  [OK] npm detected:     v$npmVer" -ForegroundColor Green
    } else {
        throw "npm not found"
    }
} catch {
    Write-Host "  [FAIL] npm is NOT installed." -ForegroundColor Red
    $PrereqFailed = $true
}

if ($PrereqFailed) {
    Write-Host ""
    Write-Host "[ERROR] Install Node.js 22+ (https://nodejs.org/) and re-run .\install.ps1." -ForegroundColor Red
    exit 1
}

Write-Host "`n[2/3] Installing npm Workspaces..." -ForegroundColor Blue
& npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n[3/3] Building Shared Workspace Packages..." -ForegroundColor Blue
& npm run build:contracts
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm run build:visual
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nSetup complete!" -ForegroundColor Green
Write-Host "  Start SLR Workbench:  npm run dev  (http://127.0.0.1:3000)"
Write-Host "  Start Inter-Rater:    npm run dev:inter-rater"
Write-Host "  Start SLR Viewer:     npm run dev:viewer"
Write-Host "  Run full checks:      npm run check"
