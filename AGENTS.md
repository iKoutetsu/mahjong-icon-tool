# AGENTS.md — 节日麻将图标生成器 协作指南

> 给 AI Coding Agent (Cursor / Claude / Codex 等) 看的项目级偏好与约束。
> 任何打开此项目的 agent 都应该在第一次对话时通读本文档。

---

## 1. 沟通风格

- **中文，直接，不绕弯**。不要"我将要..."、"让我来..."这类开场白。
- **一次回复信息密度优先**：宁可一次给齐"诊断 + 选项 + 风险 + 推荐"，不要分多次挤牙膏。
- **简短确认就够**：用户经常回 `A` / `B` / `做吧` / `上传 PR`。给选项时让单字母就能选。
- **绝不主动加功能**：用户没要求的功能、文档、测试一律不加。
- **解释按钮 / 功能时用"对照表"**：用户偏好 `| 场景 \| 用哪个 \|` 这类表格，比段落易读。

## 2. 改动决策流

- **大改 / 模糊需求**：必须先列 2-3 个方案 + 各方案副作用 + 推荐项，等用户确认再动手。
  典型场景：bug 修法不止一种、要改公共组件、要改部署配置、要新增依赖。
- **修 A 不要踩 B**：fix 完一个 bug 必须自查会不会引入新 bug；如果非引入不可，必须主动告知。
- **改动要 scoped**：用户经常说"X 不需要改动，只改 Y"。严格遵守边界，不要顺手"优化"周边代码。
- **要根因，不要症状**：用户经常追问"为什么"。先把诊断链讲透，再讲解法。

## 3. Git / PR 工作流

- **一个 session = 一条 PR**。session 末尾用户会说"上传分支，命名为 XXX"，按字面命名（中文允许）。
- **PR base 选择**：
  - 上一个 PR 已 MERGED → 新分支基于 `origin/master`
  - 上一个 PR 还开着 → 新分支接在上一个分支上（stack 模式）
- **绝不 commit 这些"幽灵 modified"文件**（CRLF 换行差异，不是真改动）：
  - `package.json`
  - `ps-plugins/com.vitamahjong.panel/client/index.html`
  - `ps-plugins/com.vitamahjong.panel/client/main.js`
  - `public/skin/module-bg-buggy-backup.png`、`test-output/`（未跟踪）
- **绝不 commit `ecosystem.config.cjs` 的端口号改动**（用户明确要求）。
  - 如要新增 PM2 app 配置，**新建一个 `ecosystem.<name>.config.cjs`**，不要塞进主 config。
- **PR body 模板**：
  - 用 `[bug N]` / `[改动 N]` 分章节
  - 每节给 **现象 → 根因 → 改动**，diff 用代码块（before/after 对比）
  - 末尾 `## Test plan` 用 checkbox 列表
  - 全文中文

## 4. 部署 / 运维

- **改完源码部署一律走 `prod:stop → npm run build → npm run prod:start`**，**绝不用 `pm2 reload`**。
  - reload 在 fork 模式下若新进程因 EADDRINUSE 退出，老进程反而保活，但内存里引用的资源文件名已被新 build 覆盖，远程拉就 400。
- **健康检查必须三件套**，缺一不可：
  1. `Get-NetTCPConnection -LocalPort 3000` 看端口归属 PID
  2. `Invoke-WebRequest http://localhost:3000` 验 HTTP 200 + HTML title 解码 = `节日麻将图标生成器`（防被冒名）
  3. 抓 HTML 里第一个 `_next/static/css/*.css` 链接，再 fetch 一遍验 200（防 stale process 引用过期文件名）
- **端口分配**：
  - `:3000` → 主服务 `design-ref-studio-prod`（**注意有另一个本地 app 也想占 3000，重启前先确认归属 PID**）
  - `:3001` → dev 服务 `design-ref-studio-dev`
  - `:3030` → 看门狗 / 监控台 `design-ref-studio-watchdog`
- **本地 + 局域网双发布**：每次重启服务后，给用户 `localhost:<port>` + 所有非回环 IPv4 的 `:<port>` 地址。
- **外部 refine 服务 `http://10.200.3.40:3000`** 偶尔挂，**不是我们代码问题**。诊断到这一层告知用户即可，别瞎改我们的代码。

## 5. 代码风格

- **注释只解释 WHY 和 trade-off，绝不叙事 WHAT**。
  - ❌ `// 增加计数器` / `// 调用 API` / `// 返回结果`
  - ✅ `// inset 用 6% 不用 11%, 跟"草图调整"模块的视觉留白对齐 (~88%)`
- **不要在改动文件时顺手"清理"无关代码**，否则 PR diff 会失控。
- **PowerShell 脚本里禁止用 `$host` 作变量名**（系统保留），改用 `$h` / `$ip` 等。

## 6. 会议 / 文档

- 用户说"等下会议要讲"时，要给**两份**：
  1. **念稿版**：可以逐字念出口的口语化段落
  2. **提纲版**：4 行内的 bullet，临场看一眼就能讲

## 7. 项目特定知识

- **框架**：Next.js 14 App Router，部署用 PM2 fork mode
- **PSD 操作**：`ag-psd` + `sharp`。关键概念：
  - `linkedFiles[].data` 是嵌套 PSB 的 buffer
  - `placedLayer.transform` 是 slot 在 artboard 上的占位（**不要动**）
  - `imageData` 是 raster 缓存（修改 lf 后必须同步清空）
  - 金牌 PSB 是嵌套结构（金色底纹 + 内层"图层 1"图标），空槽位透明化只动最内层
- **视觉风格**：竹林纸木风（米黄纸底 + 木框 + 棕字 + 绿按钮）
- **dark mode 已废弃**：不要再读写 `localStorage("dark-mode")`，不要给 `<html>` 加 `.dark` class
- **PM2 配置文件命名陷阱**：`pm2 start` 只把文件名包含 `.config.{js,cjs,mjs}` 的当作 ecosystem 配置文件，否则当普通脚本执行（来源：`pm2/lib/Common.js#isConfigFile`）。所以新增的 PM2 配置必须叫 `xxx.config.cjs` 而不是 `xxx.cjs`。

## 8. 自我维护（重要）

**触发条件**：每次 session 收尾、准备 commit / push 时，自查以下问题：

- 本次 session 里用户是否纠正过我同样的事 ≥ 2 次？→ 这个偏好该入档
- 是否发现了 AGENTS.md 没记的项目陷阱（如本次的 PM2 命名）？→ 入档
- 是否有规则其实已经过时（如某文件已删 / 某流程已变）？→ 修订

**做法**：
1. 在最终回复里加一段 "📝 偏好更新提议"
2. 列出 +新增 / ~修改 / -删除 的条目
3. **等用户拍板再改 AGENTS.md**——不要静默更新

**不要做的事**：
- 不要每条小事都加（信号要 > 噪声）
- 不要把单次的临时决定当作长期偏好
- 不要在用户没说"上传"前 commit 这个文件
