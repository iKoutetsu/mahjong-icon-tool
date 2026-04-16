# 合成物设计平台 (Design Ref Studio)

面向游戏美术/概念设计师的 AI 设计工具集，包含主题图标生成、合成物（Merge）设计全流程、图标工坊等功能。

## 功能模块

### 主页 — 主题图标生成器
- 输入主题关键词，AI 自动拆分为图标元素
- 调用 Davinci 图像服务批量生成主题图标
- 自动抠图、切片分离、草稿编辑
- 支持精炼优化和批量导出

### Merge Studio — 合成物设计
- **主题设定**：定义合成链的主题、等级、配色
- **关联设计**：AI 规划每级合成物的元素和描述
- **草图设计**：调用 AI 生图，多方案对比
- **精炼优化**：对草图进行高清化处理
- **切图预览**：PSD 导出和最终切图

### Icon Studio — 图标工坊
- 独立的图标生成和编辑流程
- ZIP 批量导出

## 本地运行

### 环境要求

- Node.js 18+
- npm

### 安装与启动

```bash
cd design-ref-studio
npm install
cp .env.example .env
# 编辑 .env，填入所需的 API Key 和服务地址
npm run dev
```

浏览器访问 [http://localhost:3000](http://localhost:3000)。

`npm run dev` 默认监听 `0.0.0.0`，局域网内其他设备可通过 `http://<本机IP>:3000` 访问。

### 环境变量说明

| 变量 | 必填 | 说明 |
|------|------|------|
| `OPENAI_API_KEY` | 是 | OpenAI 兼容接口的 API Key |
| `OPENAI_BASE_URL` | 否 | 自定义 API 地址（默认 OpenAI 官方） |
| `OPENAI_GEMINI_MODEL` | 否 | 视觉模型名称（默认 `gemini-2.5-pro`） |
| `OPENAI_TEXT_MODEL` | 否 | 文本模型名称（默认 `gpt-4o-mini`） |
| `DAVINCI_API_KEY` | 否 | Davinci 图像服务 API Key |
| `LOCAL_IMAGE_BASE_URL` | 否 | Davinci 服务地址 |
| `REFINE_SERVICE_URL` | 否 | 精炼服务地址 |

也可以不在 `.env` 中配置 API Key，让用户在页面右上角「API 设置」中自行填写。

## PM2 部署

```bash
# 开发模式
npm run dev:stable:start
npm run dev:stable:logs

# 生产模式
npm run build
npm run prod:stable:start

# 健康检查
npm run health:check
```

## 技术栈

- Next.js 14（App Router）
- React 18 + TypeScript（strict）
- Tailwind CSS 3
- OpenAI SDK（兼容 Gemini 等接口）
- Davinci 图像生成服务
- ag-psd（PSD 处理）、JSZip（批量导出）

## 项目结构

```
design-ref-studio/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ai/route.ts            # AI 完善/优化/提示词
│   │   │   ├── merge-plan/route.ts     # Merge 规划
│   │   │   ├── theme-icons/route.ts    # 主题图标生成 (SSE)
│   │   │   ├── refine/route.ts         # 精炼代理
│   │   │   ├── upload-icon/route.ts    # 图标上传+抠图
│   │   │   ├── project-store/route.ts  # 项目存储
│   │   │   └── generated/[filename]/   # 静态文件服务
│   │   ├── merge-studio/              # Merge Studio 模块
│   │   │   ├── context.tsx            # 全局状态
│   │   │   ├── storage.ts            # 持久化
│   │   │   ├── theme/link/sketch/refine/cut-preview/
│   │   │   └── ...
│   │   ├── icon-studio/               # 图标工坊
│   │   ├── layout.tsx
│   │   ├── page.tsx                   # 主题图标生成器
│   │   └── globals.css
│   ├── components/                    # 共享组件
│   └── lib/                           # 工具库
├── .env.example
├── ecosystem.config.cjs               # PM2 配置
├── package.json
└── README.md
```
