#!/usr/bin/env node
// 节日麻将图标生成器 - 看门狗 (watchdog)
//
// 工作原理:
// 1. 每 N 秒自检 http://localhost:<PROD_PORT>:
//    HTTP 200 + HTML <title> 校验 (防同名进程冒名) + 第一个 CSS bundle 反验 (防 stale process)
// 2. 连续失败 N 次 → 自动 pm2 restart 主服务
// 3. 提供 HTML 仪表盘 + REST API, 默认监听 :3030
//
// 与同事的"监控台"思路一致, 额外加了:
// - HTML title 校验 (防被另一个 app 抢端口冒名)
// - CSS bundle 反验 (防 next build 后老进程引用过期文件名导致 400)
// - 重启冷却窗口 (默认 60s 内只允许重启一次, 防雪崩)

import http from "node:http";
import { exec } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

// ─── 配置 (env 可覆盖) ────────────────────────────────────────────────────
const PORT = Number(process.env.WATCHDOG_PORT || 3030);
const PROD_PORT = Number(process.env.PROD_PORT || 3000);
const PROD_NAME = process.env.PROD_NAME || "design-ref-studio-prod";
const CHECK_INTERVAL_MS = Number(process.env.CHECK_INTERVAL_MS || 30_000);
const FAIL_THRESHOLD = Number(process.env.FAIL_THRESHOLD || 3);
const RESTART_COOLDOWN_MS = Number(process.env.RESTART_COOLDOWN_MS || 60_000);
const HTTP_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS || 8_000);
const EXPECTED_TITLE = process.env.EXPECTED_TITLE || "节日麻将图标生成器";

const LOG_DIR = path.join(ROOT, "logs");
const LOG_FILE = path.join(LOG_DIR, "watchdog.log");
const STATE_FILE = path.join(LOG_DIR, "watchdog-state.json");
const HISTORY_SIZE = 100;
const RESTART_HISTORY_SIZE = 50;

// ─── 状态 ──────────────────────────────────────────────────────────────────
const state = {
  startedAt: new Date().toISOString(),
  lastCheckAt: null,
  lastResult: null, // 'ok' | 'fail' | null
  consecutiveFailures: 0,
  lastRestartAt: 0,
  restartInProgress: false,
  checkHistory: [], // ring buffer
  restartHistory: [], // ring buffer
};

// ─── 工具 ──────────────────────────────────────────────────────────────────
async function ensureLogDir() {
  await fs.mkdir(LOG_DIR, { recursive: true });
}

async function loadState() {
  try {
    const txt = await fs.readFile(STATE_FILE, "utf8");
    const saved = JSON.parse(txt);
    if (Array.isArray(saved.checkHistory))
      state.checkHistory = saved.checkHistory.slice(-HISTORY_SIZE);
    if (Array.isArray(saved.restartHistory))
      state.restartHistory = saved.restartHistory.slice(-RESTART_HISTORY_SIZE);
  } catch {
    // 文件不存在或损坏, 忽略
  }
}

async function saveState() {
  try {
    await fs.writeFile(
      STATE_FILE,
      JSON.stringify(
        {
          checkHistory: state.checkHistory,
          restartHistory: state.restartHistory,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    process.stderr.write(`[watchdog] saveState failed: ${e.message}\n`);
  }
}

async function log(line) {
  const stamped = `[${new Date().toISOString()}] ${line}\n`;
  process.stdout.write(stamped);
  try {
    await fs.appendFile(LOG_FILE, stamped);
  } catch {
    // 日志写不进去也不要影响主循环
  }
}

function pushBounded(arr, item, max) {
  arr.push(item);
  if (arr.length > max) arr.shift();
}

function getLanIPs() {
  const ips = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const addr of ifs[name] || []) {
      if (addr.family === "IPv4" && !addr.internal) ips.push(addr.address);
    }
  }
  return ips;
}

// ─── 健康检查 ──────────────────────────────────────────────────────────────
function fetchText(url, timeoutMs) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () =>
        resolve({
          ok: true,
          status: res.statusCode,
          body: Buffer.concat(chunks).toString("utf8"),
        }),
      );
    });
    req.on("error", (err) => resolve({ ok: false, error: err.message }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, error: `timeout ${timeoutMs}ms` });
    });
  });
}

async function performHealthCheck() {
  const t0 = Date.now();
  const url = `http://localhost:${PROD_PORT}`;

  // 1) 主页拉一份 HTML
  const r = await fetchText(url, HTTP_TIMEOUT_MS);
  if (!r.ok)
    return { ok: false, reason: `HTTP unreachable: ${r.error}`, latencyMs: Date.now() - t0 };
  if (r.status !== 200)
    return { ok: false, reason: `HTTP ${r.status}`, latencyMs: Date.now() - t0 };

  // 2) 校验 HTML title 是不是我们 (防冒名)
  const titleMatch = r.body.match(/<title>([^<]+)<\/title>/);
  if (!titleMatch)
    return { ok: false, reason: "no <title>", latencyMs: Date.now() - t0 };
  if (!titleMatch[1].includes(EXPECTED_TITLE)) {
    return {
      ok: false,
      reason: `title mismatch: "${titleMatch[1]}"`,
      latencyMs: Date.now() - t0,
    };
  }

  // 3) 抓第一个 CSS bundle 反验 (防 stale process 引用已被 build 覆盖的旧文件名)
  const cssMatch = r.body.match(/\/_next\/static\/css\/[^"']+\.css/);
  if (cssMatch) {
    const cr = await fetchText(`${url}${cssMatch[0]}`, HTTP_TIMEOUT_MS);
    if (!cr.ok || cr.status !== 200) {
      return {
        ok: false,
        reason: `CSS ${cssMatch[0]} → ${cr.status || cr.error}`,
        latencyMs: Date.now() - t0,
      };
    }
  }

  return { ok: true, latencyMs: Date.now() - t0 };
}

// ─── 重启 ──────────────────────────────────────────────────────────────────
function runShell(cmd, timeoutMs = 60_000) {
  return new Promise((resolve) => {
    exec(
      cmd,
      { cwd: ROOT, windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: stdout?.toString() || "",
          stderr: stderr?.toString() || "",
          code: err?.code ?? 0,
        });
      },
    );
  });
}

async function triggerRestart(reason, mode = "restart") {
  if (state.restartInProgress) {
    await log(`[restart] 跳过: 已有重启进行中`);
    return { ok: false, reason: "已有重启进行中" };
  }
  const now = Date.now();
  if (mode !== "full" && now - state.lastRestartAt < RESTART_COOLDOWN_MS) {
    const remain = Math.round((RESTART_COOLDOWN_MS - (now - state.lastRestartAt)) / 1000);
    await log(`[restart] 跳过: 冷却中, 还剩 ${remain}s`);
    return { ok: false, reason: `冷却中, 还剩 ${remain}s` };
  }

  state.restartInProgress = true;
  state.lastRestartAt = now;

  const entry = {
    at: new Date().toISOString(),
    reason,
    mode,
    ok: null,
    detail: "",
  };
  pushBounded(state.restartHistory, entry, RESTART_HISTORY_SIZE);
  await saveState();

  try {
    if (mode === "full") {
      await log(`[restart] FULL stop→build→start, reason: ${reason}`);
      await runShell(`npx pm2 delete ${PROD_NAME}`, 30_000);
      await new Promise((r) => setTimeout(r, 1500));
      const build = await runShell("npm run build", 240_000);
      if (!build.ok) {
        entry.ok = false;
        entry.detail = `build 失败: ${(build.stderr || build.stdout).slice(-300)}`;
      } else {
        const start = await runShell(
          `npx pm2 start ecosystem.config.cjs --only ${PROD_NAME} --update-env`,
          30_000,
        );
        entry.ok = start.ok;
        entry.detail = start.ok ? "ok" : (start.stderr || start.stdout).slice(-300);
      }
    } else {
      await log(`[restart] pm2 restart, reason: ${reason}`);
      const r = await runShell(`npx pm2 restart ${PROD_NAME} --update-env`, 30_000);
      entry.ok = r.ok;
      entry.detail = r.ok ? "ok" : (r.stderr || r.stdout).slice(-300);
    }
  } catch (e) {
    entry.ok = false;
    entry.detail = e.message;
  } finally {
    state.restartInProgress = false;
    state.consecutiveFailures = 0;
    await saveState();
    await log(`[restart] 完成: ok=${entry.ok}, detail=${entry.detail.slice(0, 200)}`);
  }
  return entry;
}

// ─── 自检循环 ─────────────────────────────────────────────────────────────
async function checkLoop() {
  for (;;) {
    try {
      const result = await performHealthCheck();
      state.lastCheckAt = new Date().toISOString();
      state.lastResult = result.ok ? "ok" : "fail";

      pushBounded(
        state.checkHistory,
        {
          at: state.lastCheckAt,
          ok: result.ok,
          latencyMs: result.latencyMs,
          reason: result.reason || null,
        },
        HISTORY_SIZE,
      );

      if (result.ok) {
        if (state.consecutiveFailures > 0) {
          await log(`[check] 恢复正常 (此前连失 ${state.consecutiveFailures} 次)`);
        }
        state.consecutiveFailures = 0;
      } else {
        state.consecutiveFailures += 1;
        await log(
          `[check] FAIL ${state.consecutiveFailures}/${FAIL_THRESHOLD}: ${result.reason}`,
        );

        if (state.consecutiveFailures >= FAIL_THRESHOLD && !state.restartInProgress) {
          // 不阻塞 loop, 让重启异步进行
          triggerRestart(
            `自检连失 ${state.consecutiveFailures} 次: ${result.reason}`,
            "restart",
          );
        }
      }

      await saveState();
    } catch (e) {
      await log(`[check] loop 异常: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, CHECK_INTERVAL_MS));
  }
}

// ─── HTTP server (仪表盘 + API) ───────────────────────────────────────────
let dashboardHtml = "<h1>dashboard.html missing</h1>";

async function loadDashboard() {
  try {
    dashboardHtml = await fs.readFile(path.join(__dirname, "dashboard.html"), "utf8");
  } catch (e) {
    await log(`[startup] dashboard.html 不可读: ${e.message}`);
  }
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || "/").split("?")[0];

  try {
    if (req.method === "GET" && (url === "/" || url === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(dashboardHtml);
      return;
    }

    if (req.method === "GET" && url === "/api/status") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          config: {
            PORT,
            PROD_PORT,
            PROD_NAME,
            CHECK_INTERVAL_MS,
            FAIL_THRESHOLD,
            RESTART_COOLDOWN_MS,
            EXPECTED_TITLE,
          },
          lanIPs: getLanIPs(),
          ...state,
        }),
      );
      return;
    }

    if (req.method === "POST" && url === "/api/check-now") {
      const r = await performHealthCheck();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(r));
      return;
    }

    if (req.method === "POST" && url === "/api/restart") {
      const entry = await triggerRestart("手动触发 (pm2 restart)", "restart");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(entry));
      return;
    }

    if (req.method === "POST" && url === "/api/full-restart") {
      const entry = await triggerRestart("手动触发 (stop→build→start)", "full");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(entry));
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  } catch (e) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`server error: ${e.message}`);
  }
});

// ─── 启动 ──────────────────────────────────────────────────────────────────
await ensureLogDir();
await loadState();
await loadDashboard();

server.listen(PORT, "0.0.0.0", () => {
  log(`[startup] watchdog listening on :${PORT}, watching prod on :${PROD_PORT}`);
  log(
    `[startup] interval=${CHECK_INTERVAL_MS}ms, threshold=${FAIL_THRESHOLD}, cooldown=${RESTART_COOLDOWN_MS}ms`,
  );
  checkLoop().catch((e) => log(`[fatal] checkLoop 崩了: ${e.message}`));
});

process.on("SIGTERM", () => {
  log("[shutdown] SIGTERM, exiting");
  process.exit(0);
});
process.on("SIGINT", () => {
  log("[shutdown] SIGINT, exiting");
  process.exit(0);
});
