# 节日麻将图标生成器

输入节日或主题名称，AI 自动生成卡通游戏图标，排列在麻将牌组上，支持预览、调整和导出。

## 快速开始

```bash
npm install
cp .env.example .env  # 填写 API Key
npm run dev
```

## 环境变量

- `DAVINCI_API_KEY` — DaVinci 图像服务 API Key
- `GEMINI_API_KEY` — Gemini 模型 API Key
- `LOCAL_IMAGE_BASE_URL` — 图像服务地址

## 技术栈

- Next.js 14 + React 18 + TypeScript
- Tailwind CSS
- Gemini 2.5 Pro + DaVinci Nano Pro
