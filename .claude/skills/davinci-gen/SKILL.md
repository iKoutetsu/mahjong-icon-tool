---
name: davinci-gen
description: "Davinci 智能图像工具选择器 — 根据用户意图自动路由到最佳图像生成/编辑/处理工具。Use when the user wants to generate images from text, edit/transform existing images, remove backgrounds, remove watermarks, expand canvas, upscale resolution, do HD redraw, generate multi-angle views, or apply style presets. 当用户提到生图、画图、文生图、图片编辑、风格迁移、抠图、去水印、扩图、放大、重绘、多角度、风格化时触发。"
---

# Davinci — Tool Selector

根据用户意图，选择最合适的工具，然后通过 Skill 工具调用对应的 slash command。

## 环境变量

API Key 存储在环境变量 `DAVINCI_SPWD` 中（运行时自动可用，无需手动设置）。

> **⚠️ 执行规范：** 调用任何子 Skill 前，该 Skill 必须先读取 `../_common.md`。所有 API 操作必须合并为单次 bash 调用，输出固定到 `./davinci_output/`。

---

## Module 1 — 文生图 (Text-to-Image)

无需输入图片，从文本提示生成图像。

| 意图 | 调用方式 |
|------|---------|
| 通用生图，1K/2K，最多4张 | `Skill: txt2img:davinci-txt2img` (即梦 V3.1) |
| 旧版即梦生图 | `Skill: txt2img:davinci-jimeng-v30` (即梦 V3.0) |
| 1K/2K/4K + 智能比例 + 参考图 | `Skill: txt2img:davinci-jimeng-v40` (即梦 V4.0) |
| 豆包最新，2K，参考图 | `Skill: txt2img:davinci-doubao-v5` (豆包 V5.0) |
| 豆包 V4.5，2K，参考图 | `Skill: txt2img:davinci-doubao-v45` (豆包 V4.5) |
| 豆包 V3.0，720p，最多4张 | `Skill: txt2img:davinci-doubao-v1` (豆包 V3.0) |
| 需要透明背景 | `Skill: txt2img:davinci-gpt-image` (GPT-Image) |
| 万相 2.7，2K，参考图 | `Skill: txt2img:davinci-wan27` (万相 2.7) |

**快速参考：**

| | V3.1 | V3.0 | V4.0 | 豆包V3 | V4.5 | V5.0 | GPT | 万相2.7 |
|--|--|--|--|--|--|--|--|--|
| Skill | `txt2img:davinci-txt2img` | `txt2img:davinci-jimeng-v30` | `txt2img:davinci-jimeng-v40` | `txt2img:davinci-doubao-v1` | `txt2img:davinci-doubao-v45` | `txt2img:davinci-doubao-v5` | `txt2img:davinci-gpt-image` | `txt2img:davinci-wan27` |
| 最大数量 | 4 | 4 | 2 | 4 | 1 | 1 | 4 | 4 |
| 最大分辨率 | 2K | 2K | 4K | 720p | 2K | 2K | 1536px | 2K |
| 参考图 | ✗ | ✗ | ✓ (4) | ✗ | ✓ (4) | ✓ (4) | ✗ | ✓ |
| 透明背景 | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ |
| 数量字段 | `count` | `count` | `count` | `count` | — | — | `n` | `count` |

---

## Module 2 — 图片编辑 (Image Editing)

需要一张或多张输入图片。编辑、变换或合并图像。

| 意图 | 调用方式 |
|------|---------|
| 风格迁移、快速编辑（最多3图） | `Skill: image-editing:davinci-nano-banana` (Gemini 2.5 Flash) |
| 多图编辑/合并，2K（最多9图） | `Skill: image-editing:davinci-nano-banana2` (Gemini 3.1 Flash) |
| 复杂组合，思维模式（最多9图） | `Skill: image-editing:davinci-nano-pro` (Gemini 3 Pro) |
| GPT 编辑，透明背景，多版本（最多4图） | `Skill: image-editing:davinci-gpt-image-edit` (GPT-Image) |
| 万相 2.7 编辑，思维模式，2K/4K | `Skill: image-editing:davinci-wan27-edit` (万相 2.7) |

**快速参考：**

| | Nano Banana | Banana 2 | Nano Pro | GPT Edit | 万相2.7编辑 |
|--|--|--|--|--|--|
| Skill | `image-editing:davinci-nano-banana` | `image-editing:davinci-nano-banana2` | `image-editing:davinci-nano-pro` | `image-editing:davinci-gpt-image-edit` | `image-editing:davinci-wan27-edit` |
| 模型 | Gemini 2.5 Flash | Gemini 3.1 Flash | Gemini 3 Pro | GPT-Image (1.0/1.5/2.0) | 万相 2.7 |
| 最大图片数 | 3 | 9 | 9 | 4 | ✓ |
| 2K 输出 | ✗ | ✓ | ✓ | ✗ (1536px) | ✓ (可选4K) |
| 思维模式 | ✗ | ✗ | ✓ | ✗ | ✓ (无图时) |
| 透明背景 | ✗ | ✗ | ✗ | ✓ | ✗ |
| 配额风险 | 低 | 高 (preview) | 低 | 低 | 低 |

### 图生图 (Image-to-Image with LoRA)

使用 Flux.1-dev + LoRA 对图片进行风格转换（区别于上方的自由编辑）。

| 意图 | 调用方式 | 等待时间 |
|------|---------|---------|
| LoRA 风格转换（最多叠加 2 个 LoRA） | `Skill: image-editing:davinci-img2img` (Flux.1-dev) | ~1–5 min (GPU) |

---

## Module 3 — 工具 (Tools)

单一用途的图像处理工具，每次处理一张图片。

| 意图 | 调用方式 | 等待时间 |
|------|---------|---------|
| 去除图片背景 | `Skill: tools:davinci-remove-bg` | ~5–15s |
| 去除水印/文字/Logo | `Skill: tools:davinci-remove-watermark` | ~20–40s |
| 扩展画布（外扩） | `Skill: tools:davinci-kuotu-bg` | ~30–90s |
| 放大分辨率 | `Skill: tools:davinci-upscale` | ~3–5 min |
| 高清重绘 (4K) | `Skill: tools:davinci-hd-redraw` | ~5–6 min (Beta) |

---

## Module 4 — 多角度生成 (Multi-Angle)

从单张产品/物体照片生成多个相机角度视图。

| 意图 | 调用方式 | 等待时间 |
|------|---------|---------|
| 多角度视图 / 旋转 / 俯仰 / 缩放 | `Skill: davinci-qwen-angles-multi` | ~3–8 min |

---

## Module 5 — 风格化 (Stylize)

使用预设风格模板对图片进行风格化处理（区别于 Module 2 的自由编辑）。

| 意图 | 调用方式 | 等待时间 |
|------|---------|---------|
| 应用预设风格（动漫、油画、像素等） | `Skill: davinci-stylize` | ~1–4 min |

---

## 执行流程

当用户运行 `/davinci-gen` 或描述了图像相关需求时：

1. 分析用户的提示词和附带的图片
2. 根据上方模块表选择最佳工具
3. 如果意图不明确，问一个问题："你想从文字生成图片、编辑现有图片、还是用特定工具处理图片？"
4. 确定工具后，使用 Skill 工具调用对应的 slash command，将用户的参数作为 args 传入

**调用示例：**
```
Skill: txt2img:davinci-txt2img, args: "epic canyon at golden hour, 16:9, 2 images"
Skill: image-editing:davinci-nano-banana, args: "turn this photo into watercolor painting, 9:16"
Skill: tools:davinci-remove-bg
```
