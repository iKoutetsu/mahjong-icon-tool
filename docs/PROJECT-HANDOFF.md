# 项目交接卡（新对话第一份要读的文件）

> **怎么用这张卡**：在新对话里把这句话发给 AI 即可——
> 「先读 `mahjong-icon-tool/docs/PROJECT-HANDOFF.md`，本次聊【节日主页 / 节日麻将】，重点看对应模块那一节。」
> AI 读完这张卡 + 它指向的模块文档，就能"满血接上"，不用你重述背景。
>
> **最后更新**：2026-06-24

---

## 0. 一句话项目简介

`mahjong-icon-tool` 是 **Vita Mahjong** 的节日素材生成工具（Next.js 14 + sharp + ag-psd），用达芬奇平台的 nano-pro 生图 / 智能抠图，给麻将牌组和节日主页自动产出素材。两个独立模块：

- **节日麻将**：输入主题 → 生成 9 宫格节日图标拼图 → 切分 + 抠图 → 贴到麻将牌组。
- **节日主页**：输入主题 → 生成主页"换装"装饰 → 按 UI 分区切图抠图 → 写入主页 PSD 智能对象。

> 现在按模块拆成两个对话：「节日主页」「节日麻将」。

---

## 1. 运行 / 部署速查（两个模块通用）

工作目录：`C:\Users\lexin1111\Mahjong-JIERIMAJ\mahjong-icon-tool`（用 PowerShell）

| 操作 | 命令 |
|---|---|
| 主站地址 | http://localhost:3000 |
| 监控台地址 | http://localhost:3030 |
| 启动主站 | `npm run prod:start` |
| 启动监控台 | `npx pm2 start ecosystem.watchdog.config.cjs` |
| **改完代码重建部署** | `npm run prod:rebuild`（= `scripts/safe-rebuild.ps1`，stop→build→start） |
| 看 pm2 状态 | `npx pm2 status` |
| **pm2 守护进程整个挂了/列表空** | `npx pm2 resurrect`（恢复上次 `pm2 save` 的进程） |
| 改完进程后保存 | `npx pm2 save` |
| 主站日志 | `logs/prod-out.log` / `logs/prod-error.log` |

---

## 2. 环境 / 已知坑（务必先看，省得重复踩）

- **达芬奇 API Key 是「限时 key」，很容易过期** → 提交生图/抠图时报 `401 Could not validate credentials`。
  Key 在**网页右上角登录**输入（存浏览器 localStorage，按天校验）；`.env` 里的 `DAVINCI_API_KEY` 是旧的/兜底，通常已失效。生成失败先怀疑 key。
- **pm2 daemon 偶尔会自己挂**（本周挂过几次），表现为 `pm2 status` 列表空、3000/3030 都没进程 → `npx pm2 resurrect` 即可恢复。根治：管理员 PowerShell 跑一次 `scripts/setup-windows-startup.ps1`（装开机自启 + 锁电源不休眠）。
- **`next.config.mjs` 绝对不要开 `output: "standalone"`**：会让 `next start` 失败 → pm2 疯狂重启 → EADDRINUSE 雪崩（已被坑过，配置里有警告注释）。
- **部署后偶发"孤儿监控台"占着 3030**，导致 pm2 托管的监控台一直 `EADDRINUSE` 崩溃回退（`waiting` + 重启次数飙升）。处理：`Get-NetTCPConnection -LocalPort 3030` 找到占用 PID → `Stop-Process -Id <pid> -Force` → `npx pm2 start ecosystem.watchdog.config.cjs` → `pm2 save`。
- **局域网/同事访问**：跨网段默认互不通。最优解是用公司**飞连**的「应用网关 / Web 应用发布」把 `10.200.3.225:3000` 发成内网域名（需找 IT/飞连管理员配置）。
- **细化（refine）服务地址**：`http://10.200.8.22:3000`（在 `.env` 的 `REFINE_SERVICE_URL`）。

---

## 3. 模块 A：节日主页（festival home）

### 详细文档（改这块前必读）
- `docs/festival-home-design-summary.md` —— 设计稿摘要：6 个 UI 分区、安全区、评判标准。
- `docs/festival-home-prompt-format.md` —— **生图提示词与美术格式规范**（每个分区怎么排、美术约束、反例）。
- `docs/festival-home-zone-cutout-spec.md` —— **各分区「切图→抠图→入 PSD」全自动规则**（顶部/底部设计区管线细节）。

### 生成流程现状（已可用）
1. 输入主题 → **Claude Opus 4.8** 推 N 个**互不相同**的主视觉方向（带**去重**：历史用过的方向不再出，记录在 localStorage `fh-prev-directions`）。
2. nano-pro 按 **「主题名 + 固定格式 + 画面描述」** 生图：单张 16:9 = 左右两个不同方向的 4:5 子图横向拼接，中间 `#888888` 深灰分隔条。
3. 切图：识别并裁掉中间分隔条 → 得到两张完整 4:5 子图（左/右各一个方向）。
4. 「**拓展此方向**」：对满意的某个方向追加再生 2 张（同方向），显示在主图下方拓展区。
5. **实时合成预览**（右侧）：把子图本地 chroma-key 抠图后合成到 base + LOGO + UI 上预览（纯本地 sharp，不调达芬奇）。
6. **切图入 PSD**：顶部设计区、底部设计区两条全自动管线（擦 LOGO/粒子 → 升采样 → 达芬奇抠图 → 过抠自检修复 → 清灰 → 适配缩放写入 PSD 智能对象）。

### 关键文件
- 前端：`src/components/FestivalHomePanel.tsx`
- 生成 API：`src/app/api/festival-home/redraw/route.ts`（POST 推方向+提交 nano-pro；GET 轮询+切图）
- 方向推导：`src/lib/festival-home-direction-deriver.ts`（`deriveFestivalHomeDirectionsN`）
- 提示词模板：`src/lib/festival-home-prompts.ts`（`buildFestivalHomePromptV8`）
- 合成预览：`src/app/api/festival-home/preview-composite/route.ts`
- 坐标：`src/lib/festival-home-coords.ts`
- 分区切图脚本：`scripts/zone-top-design.mjs`、`scripts/zone-bottom-design.mjs`
- PSD 模板：`d:\0vita mahjong\节日工具网页\主页.psd`

### 进度条（2026-06-24 已加）
分阶段平滑进度：**分析主题（提交/推方向）→ 正在生图（轮询）→ 即将完成 → 完成**。

### ⏳ 未完成 / 进行中
- **顶部设计区 nano-pro 提示词格式仍在迭代**：目标是"密实成团的角落簇"风格（左右上角各一簇、左右对称、角落最密向中间收口），避免太碎/太写实/丝带当主元素/覆盖白底。最新结论见 `docs/festival-home-prompt-format.md`。当时收敛到主体用"叶子/花枝干等植物元素类"成团撑角落。用户在拿圣诞主题试效果。

---

## 4. 模块 B：节日麻将（festival mahjong）

### 生成流程现状（已可用）
- 输入主题 → Gemini 拆关键词（带去重历史元素）→ nano-pro 出 9 宫格拼图 → 切 9 块 → 逐块达芬奇智能抠图 → 贴麻将牌组。
- 走 **SSE 流式进度**（`send("progress",{percent,label})`）。

### 关键文件
- 前端：`src/components/WorkflowPanel.tsx`（`642` 行直接显示服务端 progress label）
- 生成 API：`src/app/api/theme-icons/route.ts`（SSE）
- 提示词：`src/app/merge-studio/theme-icon-prompts.ts`
- 达芬奇封装：`src/lib/davinci.ts`

### 进度文案（2026-06-24 已简化）
统一成三段：**分析主题 / 正在生图 / 即将完成**（末尾「完成」）。不再向用户暴露"拆分 N 个关键词 / 智能抠图 5/9"等技术细节。百分比照常平滑走。

---

## 5. 监控台 + 访客记录（本机运维）

- 监控台（看门狗）：`scripts/watchdog/server.mjs` + `scripts/watchdog/dashboard.html`，端口 3030，每 30s 自检主站、连续失败自动重启。
- **访客记录（2026-06-24 加）**：主站 `src/middleware.ts` 把每次页面访问非阻塞上报给监控台 `/api/visit`；监控台底部「访客记录」板块显示汇总（今日/近30天/累计访问、独立 IP、近7/30天趋势、Top IP）+「展开详细」。
  - **仅本机可看**：`/api/visit`、`/api/visits` 都锁死 127.0.0.1。
  - 数据存 `logs/visits.jsonl`，今天才上线 → 之前的历史访问没有记录、无法补。

---

## 6. Git / 上传

- 当前分支：`节日主页-P1开发`（积累了大量未提交改动）。
- 仓库里混着一些一次性调试脚本和 `_test-*` 图片，提交前注意排除。
- **只有用户明确说"提交/上传"时才 commit**，不要擅自提交。
