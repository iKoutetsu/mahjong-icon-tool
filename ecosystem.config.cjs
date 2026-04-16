const path = require("path");

const NEXT_CLI = path.join(__dirname, "node_modules", "next", "dist", "bin", "next");

module.exports = {
  apps: [
    {
      name: "design-ref-studio-dev",
      script: NEXT_CLI,
      args: "dev --hostname 0.0.0.0 --port 3001",
      cwd: __dirname,
      interpreter: "node",
      env: {
        NODE_ENV: "development",
        PORT: 3001,
      },
      watch: false,
      max_memory_restart: "600M",
      autorestart: true,
      error_file: path.join(__dirname, "logs", "dev-error.log"),
      out_file: path.join(__dirname, "logs", "dev-out.log"),
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss",
    },
    {
      name: "design-ref-studio-prod",
      script: NEXT_CLI,
      args: "start --hostname 0.0.0.0 --port 3000",
      cwd: __dirname,
      interpreter: "node",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
      instances: 1,
      exec_mode: "fork",
      watch: false,

      autorestart: true,
      max_memory_restart: "800M",
      restart_delay: 3000,
      max_restarts: 30,
      min_uptime: "10s",
      exp_backoff_restart_delay: 1000,

      error_file: path.join(__dirname, "logs", "prod-error.log"),
      out_file: path.join(__dirname, "logs", "prod-out.log"),
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss",
      log_type: "json",
    },
  ],
};
