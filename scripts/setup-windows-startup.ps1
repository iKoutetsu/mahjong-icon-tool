# 节日麻将工具 - 系统层加固
#
# 干两件事:
# 1) 改 Windows 电源策略: 插电时永不睡眠/休眠, 让笔记本盖着也能保持局域网在线
# 2) 装 pm2-windows-startup + pm2 save: 让 PM2 daemon 跟随 Windows 开机自启,
#    重启 / 断电再开机后, 主服务和看门狗都自己回来
#
# 用法:
#   右键 PowerShell → 以管理员身份运行 → 然后执行:
#   PowerShell -ExecutionPolicy Bypass -File scripts\setup-windows-startup.ps1
#
# 可选开关:
#   -SkipPowerCfg     不动电源策略
#   -SkipPm2Startup   不装开机自启

param(
  [switch]$SkipPowerCfg = $false,
  [switch]$SkipPm2Startup = $false
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=== 节日麻将工具 - 系统加固 ===" -ForegroundColor Cyan
Write-Host ""

# ─── 1) 检查管理员权限 ─────────────────────────────────────────────────────
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host "[ERROR] 需要管理员权限." -ForegroundColor Red
  Write-Host "请关掉这个窗口, 右键 PowerShell -> '以管理员身份运行' 再来一次." -ForegroundColor Red
  exit 1
}

# ─── 2) 电源策略 ───────────────────────────────────────────────────────────
if (-not $SkipPowerCfg) {
  Write-Host "[1/3] 调整电源策略 (插电时永不休眠 / 关硬盘)..." -ForegroundColor Yellow
  powercfg /change standby-timeout-ac 0
  powercfg /change disk-timeout-ac 0
  powercfg /change hibernate-timeout-ac 0
  # 关屏由用户原设置决定, 不强改 (关屏不影响后台服务和网络)
  Write-Host "    电源策略已更新." -ForegroundColor Green
  Write-Host "    注意: 拔电池模式下还是会按原策略休眠, 同事用局域网时建议保持插电." -ForegroundColor DarkGray
  Write-Host ""
} else {
  Write-Host "[1/3] 跳过电源策略 (-SkipPowerCfg)" -ForegroundColor DarkGray
}

# ─── 3) PM2 开机自启 ──────────────────────────────────────────────────────
if (-not $SkipPm2Startup) {
  Write-Host "[2/3] 检查并安装 pm2-windows-startup..." -ForegroundColor Yellow
  $pkgList = & npm list -g --depth=0 2>$null | Out-String
  if ($pkgList -notmatch 'pm2-windows-startup') {
    & npm install -g pm2-windows-startup
    if ($LASTEXITCODE -ne 0) {
      Write-Host "    [ERROR] pm2-windows-startup 安装失败." -ForegroundColor Red
      exit 1
    }
    Write-Host "    pm2-windows-startup 已安装." -ForegroundColor Green
  } else {
    Write-Host "    pm2-windows-startup 已存在, 跳过安装." -ForegroundColor Green
  }

  Write-Host "[3/3] 注册 PM2 开机服务 + 保存当前进程列表..." -ForegroundColor Yellow
  & pm2-startup install
  & pm2 save
  Write-Host "    已完成. 开机后 PM2 daemon 会自动起来, 并恢复 pm2 save 时的进程列表." -ForegroundColor Green
  Write-Host ""
} else {
  Write-Host "[2-3/3] 跳过 PM2 开机自启 (-SkipPm2Startup)" -ForegroundColor DarkGray
}

# ─── 推荐操作 ──────────────────────────────────────────────────────────────
Write-Host "=== 完成 ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "推荐启动顺序 (无需管理员权限, 普通 PowerShell 执行):" -ForegroundColor White
Write-Host "  cd $((Get-Item $PSScriptRoot).Parent.FullName)" -ForegroundColor Gray
Write-Host "  npm run prod:start" -ForegroundColor Gray
Write-Host "  npx pm2 start ecosystem.watchdog.config.cjs" -ForegroundColor Gray
Write-Host "  npx pm2 save              # 保存进程列表, 开机会复活这些" -ForegroundColor Gray
Write-Host ""
Write-Host "监控台地址:  http://localhost:3030" -ForegroundColor Cyan
Write-Host ""
Write-Host "看完报告下次开机, 主服务和监控台会自动回来; 服务挂了监控台也会自动救活." -ForegroundColor White
Write-Host ""
