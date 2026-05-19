// 节日麻将工具 - 看门狗 PM2 配置 (与主服务的 ecosystem.config.cjs 解耦)
//
// 启动: npx pm2 start ecosystem.watchdog.config.cjs
// 日志: npx pm2 logs design-ref-studio-watchdog --lines 100
// 停止: npx pm2 delete design-ref-studio-watchdog
//
// 文件名必须含 ".config.cjs" 子串, PM2 才会把它当配置文件解析 apps[];
// 否则 PM2 会把整个 .cjs 当脚本执行 (Common.isConfigFile 检测规则).
//
// 注意: 看门狗本身也通过 pm2 托管, 自动重启 + 内存超限自杀;
// 装了 pm2-windows-startup + pm2 save 后, 开机会自动复活看门狗.

const path = require("path");

module.exports = {
  apps: [
    {
      name: "design-ref-studio-watchdog",
      script: path.join(__dirname, "scripts", "watchdog", "server.mjs"),
      cwd: __dirname,
      interpreter: "node",
      env: {
        WATCHDOG_PORT: 3030,
        PROD_PORT: 3000,
        PROD_NAME: "design-ref-studio-prod",
        CHECK_INTERVAL_MS: 30000,
        FAIL_THRESHOLD: 3,
        RESTART_COOLDOWN_MS: 60000,
        EXPECTED_TITLE: "节日麻将图标生成器",
      },
      instances: 1,
      exec_mode: "fork",
      watch: false,
      autorestart: true,
      max_memory_restart: "200M",
      restart_delay: 3000,
      max_restarts: 50,
      min_uptime: "10s",
      error_file: path.join(__dirname, "logs", "watchdog-pm2-error.log"),
      out_file: path.join(__dirname, "logs", "watchdog-pm2-out.log"),
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss",
    },
  ],
};
