---
name: davinci-img2img
description: "Flux.1-dev 图生图 — 使用 ComfyUI 工作流将图片转换为不同风格，支持 LoRA 风格叠加（最多 2 个）。Use when user wants image-to-image transformation, style conversion using LoRA models, or Flux-based image generation from a source image. 当用户说图生图、风格转换、用LoRA、img2img、把图片转成XX风格（使用LoRA模型）时触发。耗时取决于 GPU 排队。"
---

# Davinci 图生图 (base_img2img)

Image-to-image transformation using Flux.1-dev model via ComfyUI.
Supports up to 2 LoRA style models for style blending.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。本工具使用统一只下载 OUTPUT 图片。**

## Step 0 — Fetch available LoRAs

Run this first to get valid LoRA IDs and names:

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/loras" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Returns an array of LoRA objects. Each has:
- `asset_id` — use this in `selected_lora_ids` (e.g. `"lora1"`)
- `name` — display name (e.g. "欧美卡通", "Block3D", "卡通3D")

Match the user's requested style to the closest `name`, then use its `asset_id`.

**Current LoRA styles (for quick reference, always fetch to confirm):**

| asset_id | Name | Style |
|----------|------|-------|
| `lora1` | 欧美卡通 | Western cartoon |
| `lora2` | Block3D | Match-3 game 3D |
| `lora3` | 卡通3D | Cute cartoon 3D |
| `lora4` | Merge风格 | Merge game style |
| `lora5` | 写实3D | Realistic 3D |
| `lora6` | 低多边形3D | Low-poly 3D |
| `lora7` | Tile棋子 | Tile puzzle piece |
| `lora8` | Merge建筑风格 | Merge architecture |
| `lora9` | Mahjong徽章 | Mahjong badge |

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `images` | ✓ | — | Input image (1 image) |
| `selected_lora_ids` | — | `[]` | LoRA style IDs, max 2 (e.g. `["lora1","lora2"]`) |
| `parameters.denoising_strength` | — | `0.7` | 0.0–1.0, higher = more transformation |
| `parameters.lora_weights` | — | `{"lora1":0.6,"lora2":0.4}` | Per-LoRA strength, first LoRA 0.6, second LoRA 0.4 |
| `parameters.ref_strength` | — | `0.5` | Reference image strength |
| `parameters.controlnet_strength` | — | `0.6` | ControlNet strength |

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

metadata temp file content:
```json
{"asset_id":"base_img2img","selected_lora_ids":["<LORA_ID1>","<LORA_ID2>"],"parameters":{"denoising_strength":0.7,"lora_weights":{"<LORA_ID1>":0.6,"<LORA_ID2>":0.4},"ref_strength":0.5,"controlnet_strength":0.6}}
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: 1–5 min (GPU queue dependent).
If `status != "completed"`, report `error_message` and stop.

## Step 3 — Download images

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

The response contains an `images` array with both INPUT and OUTPUT entries. **Only download images where `image_role == "OUTPUT"`.**

```bash
curl -sL "<OUTPUT image_url>" -o "$OUT/${TASK_ID}_${IDX}.png"
```

## Example interactions

**User:** `/davinci-img2img lora3 style` + attaches image
**You:** Fetch LoRAs → match lora3 (卡通3D) → selected_lora_ids=`["lora3"]`, lora_weights=`{"lora3":0.6}` → run all steps in one bash call.

**User:** `/davinci-img2img blend western cartoon and realistic 3D` + attaches image
**You:** Fetch LoRAs → match lora1+lora5 → selected_lora_ids=`["lora1","lora5"]`, lora_weights=`{"lora1":0.6,"lora5":0.4}` → run all steps.

**User:** `/davinci-img2img` + attaches image
**You:** Fetch LoRAs → list available styles → ask user to pick 1–2 LoRAs.

**User:** `/davinci-img2img`
**You:** Ask for image and desired LoRA style(s).
