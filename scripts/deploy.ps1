<#
.SYNOPSIS
  一键构建并部署 design-ref-studio 到 PM2 生产进程。
  局域网用户几乎无感知地完成更新。

.USAGE
  powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1
#>

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $projectRoot

$appName = "design-ref-studio-prod"
$port = 3000
$logsDir = Join-Path $projectRoot "logs"

if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Path $logsDir | Out-Null }

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Design Ref Studio - Deploy" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# --- Step 1: Build ---
Write-Host "[1/3] Building production bundle..." -ForegroundColor Yellow
$buildStart = Get-Date
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] Build failed! Aborting deploy." -ForegroundColor Red
    exit 1
}
$buildTime = [math]::Round(((Get-Date) - $buildStart).TotalSeconds, 1)
Write-Host "[OK]  Build completed in ${buildTime}s" -ForegroundColor Green
Write-Host ""

# --- Step 2: Restart PM2 ---
Write-Host "[2/3] Restarting PM2 process..." -ForegroundColor Yellow

$pm2List = pm2 jlist 2>$null | ConvertFrom-Json -ErrorAction SilentlyContinue
$existing = $pm2List | Where-Object { $_.name -eq $appName }

if ($existing) {
    pm2 reload $appName --update-env
    Write-Host "[OK]  Graceful reload done (zero-downtime)" -ForegroundColor Green
} else {
    pm2 start ecosystem.config.cjs --only $appName --update-env
    Write-Host "[OK]  Started new PM2 process" -ForegroundColor Green
}
Write-Host ""

# --- Step 3: Health check ---
Write-Host "[3/3] Health check..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

try {
    $response = Invoke-WebRequest -Uri "http://localhost:$port" -UseBasicParsing -TimeoutSec 10
    if ($response.StatusCode -eq 200) {
        Write-Host "[OK]  Server is healthy (HTTP 200)" -ForegroundColor Green
    } else {
        Write-Host "[WARN] HTTP $($response.StatusCode)" -ForegroundColor Yellow
    }
} catch {
    Write-Host "[WARN] Health check failed, PM2 will auto-restart: $_" -ForegroundColor Yellow
}

# --- Done ---
$localIP = (Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.InterfaceAlias -notmatch "Loopback" -and $_.IPAddress -ne "127.0.0.1" } |
    Select-Object -First 1).IPAddress

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  Deploy complete!" -ForegroundColor Green
Write-Host "  Local:  http://localhost:$port" -ForegroundColor White
if ($localIP) {
    Write-Host "  LAN:    http://${localIP}:$port" -ForegroundColor White
}
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Useful commands:" -ForegroundColor DarkGray
Write-Host "  pm2 logs $appName --lines 50    # view logs" -ForegroundColor DarkGray
Write-Host "  pm2 monit                        # real-time monitor" -ForegroundColor DarkGray
Write-Host "  pm2 status                       # process status" -ForegroundColor DarkGray
Write-Host ""
