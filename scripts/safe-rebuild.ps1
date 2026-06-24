# Safe rebuild: stop -> wait port free -> build -> start -> health check.
# Prevents EADDRINUSE / MODULE_NOT_FOUND crashes that happen when "next build"
# overwrites .next/ while the server is still running on port 3000.
#
# Usage: npm run prod:rebuild
#        powershell -ExecutionPolicy Bypass -File .\scripts\safe-rebuild.ps1

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $projectRoot

$appName = "design-ref-studio-prod"
$port = 3000
$maxPortWaitSec = 20
$healthMaxRetries = 12

function Write-Step {
  param([string]$tag, [string]$msg, [string]$color = "Cyan")
  Write-Host ""
  Write-Host "[$tag] $msg" -ForegroundColor $color
}

function Wait-PortFree {
  param([int]$Port, [int]$TimeoutSec = 20)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    $conn = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $conn) { return $true }
    $owner = $conn.OwningProcess
    $pmPids = pm2 jlist 2>$null | Select-String -Pattern '"pid":\s*(\d+)' -AllMatches | ForEach-Object { $_.Matches.Groups[1].Value }
    if ($pmPids -notcontains $owner.ToString()) {
      Write-Host "  -> orphan PID=$owner holds :$Port, force kill..." -ForegroundColor Yellow
      Stop-Process -Id $owner -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

function Test-Health {
  param([int]$Port, [int]$MaxRetries = 12)
  for ($i = 1; $i -le $MaxRetries; $i++) {
    try {
      $r = Invoke-WebRequest -Uri "http://localhost:$Port" -UseBasicParsing -TimeoutSec 5 -ErrorAction Stop
      if ($r.StatusCode -eq 200 -and $r.Content -match "<title>([^<]+)</title>") {
        return @{ ok = $true; title = $matches[1]; tries = $i }
      }
    } catch {}
    Start-Sleep -Milliseconds 800
  }
  return @{ ok = $false; tries = $MaxRetries }
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Safe Rebuild (stop -> build -> start)" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# Step 1: stop pm2
Write-Step "1/5" "Stop pm2 $appName ..."
$pm2Json = pm2 jlist 2>$null
$exists = $pm2Json | Select-String -Pattern "`"name`":`"$appName`"" -Quiet
if ($exists) {
  pm2 delete $appName 2>&1 | Out-Null
  Write-Host "  -> pm2 delete done" -ForegroundColor Green
} else {
  Write-Host "  -> $appName not in pm2 list, skip" -ForegroundColor DarkGray
}

# Step 2: wait for port to free up
Write-Step "2/5" "Wait :$port to free (max ${maxPortWaitSec}s)..."
$free = Wait-PortFree -Port $port -TimeoutSec $maxPortWaitSec
if (-not $free) {
  $stillOwner = (Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
  Write-Host "[FATAL] :$port still held by PID=$stillOwner. Run: Stop-Process -Id $stillOwner -Force" -ForegroundColor Red
  exit 1
}
Write-Host "  -> :$port is free" -ForegroundColor Green

# Step 3: build
Write-Step "3/5" "npm run build ..."
$buildStart = Get-Date
npm run build
if ($LASTEXITCODE -ne 0) {
  Write-Host "[FATAL] build failed! No new instance started, server is down. Fix and retry: npm run prod:rebuild" -ForegroundColor Red
  exit 1
}
$buildSec = [math]::Round(((Get-Date) - $buildStart).TotalSeconds, 1)
Write-Host "  -> build OK in ${buildSec}s" -ForegroundColor Green

# Step 4: start pm2
Write-Step "4/5" "pm2 start ..."
pm2 start ecosystem.config.cjs --only $appName --update-env 2>&1 | Select-String -Pattern "online|error" | Select-Object -First 3
if ($LASTEXITCODE -ne 0) {
  Write-Host "[FATAL] pm2 start failed!" -ForegroundColor Red
  exit 1
}

# Step 5: health check
Write-Step "5/5" "Health check (max ${healthMaxRetries} tries, 800ms interval)..."
$health = Test-Health -Port $port -MaxRetries $healthMaxRetries
if (-not $health.ok) {
  Write-Host "[WARN] :$port not responding 200 yet, but pm2 is online. Check: pm2 logs $appName --lines 50" -ForegroundColor Yellow
  exit 2
}
Write-Host "  -> probe $($health.tries) OK: title=$($health.title)" -ForegroundColor Green

# Done
# 只取“真实内网网段”的 IPv4 给同事用:
#   - 排除 127.* (回环) 和 169.254.* (APIPA/链路本地, 多为没拿到 DHCP 的 VPN 虚拟网卡, 谁都连不上)
#   - 排除 CorpLink / Wintun / TAP / VPN 等虚拟网卡 (同事路由不到)
#   - 只保留私网段 10.* / 192.168.* / 172.16~31.* (同事真正可达的局域网地址)
$lanIps = @(
  Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object {
      $_.IPAddress -notlike "127.*" -and
      $_.IPAddress -notlike "169.254.*" -and
      $_.InterfaceAlias -notmatch "Loopback|CorpLink|Wintun|TAP|VPN|vEthernet" -and
      ($_.IPAddress -like "10.*" -or $_.IPAddress -like "192.168.*" -or $_.IPAddress -match "^172\.(1[6-9]|2[0-9]|3[0-1])\.")
    } |
    Select-Object -ExpandProperty IPAddress
) | Sort-Object -Unique
Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  DONE (build ${buildSec}s + ~3s start)" -ForegroundColor Green
Write-Host "  Local:  http://localhost:$port" -ForegroundColor White
if ($lanIps.Count -gt 0) {
  foreach ($ip in $lanIps) { Write-Host "  LAN:    http://${ip}:$port" -ForegroundColor White }
  Write-Host "  (同事请用上面 LAN 地址, 且需与本机同一网段才能访问)" -ForegroundColor DarkGray
} else {
  Write-Host "  LAN:    (未找到可用内网 IP, 可能只连了 VPN/无线没拿到内网地址)" -ForegroundColor Yellow
}
Write-Host "========================================" -ForegroundColor Green
Write-Host ""