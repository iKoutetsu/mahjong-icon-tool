---
name: davinci-gpt-image-edit
description: "GPT 图片编辑/生图 — 使用 GPT-Image 模型编辑图片或纯文生图，支持透明背景，最多 4 张输入+10 张输出，3 个模型版本可选。Use when user wants to edit images using GPT model, GPT-based image modification, transparent background, or GPT text-to-image. 当用户说用GPT编辑图片、GPT改图、GPT生图、GPT image edit/generate时触发。"
---

# Davinci GPT 图片编辑/生图 (gpt-image-edit)

Edit images or generate from text using GPT-Image models.
Supports up to 4 input images and 10 output images. **Images are optional — without images, works as text-to-image.**
Three model versions available with increasing capability.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。统一只下载 OUTPUT 图片。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Editing/generation instruction, max 4000 chars |
| `images` | — | — | 0–4 input images. **无图时走纯文生图** |
| `deployment_name` | — | `"gpt-image-1"` | Model version — see below |
| `size` | — | `"1024x1024"` | Output size — see below |
| `background_mode` | — | `"opaque"` | `"opaque"` or `"transparent"` |
| `n` | — | `4` | 1–10 output images. **Field name is `n`, not `count`** |

**deployment_name options:**

| Value | Description |
|-------|-------------|
| `gpt-image-1` | GPT Image 1.0 (default, stable) |
| `gpt-image-1.5` | GPT Image 1.5 (improved) |
| `gpt-image-2` | GPT Image 2.0 (latest) |

**size options:**

| Value | Ratio |
|-------|-------|
| `1024x1024` | 1:1 |
| `1024x1536` | 2:3 (portrait) |
| `1536x1024` | 3:2 (landscape) |

## Step 1 — Create task

**With images (editing mode):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image1.jpg'
```

**Without images (text-to-image mode):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false'
```

metadata temp file content:
```json
{"asset_id":"gpt-image-edit-dev1","prompt":"<PROMPT>","deployment_name":"gpt-image-1","size":"1024x1024","background_mode":"opaque","n":4}
```

For multiple input images, repeat `-F 'images=@...'` (max 4):
```bash
  -F 'images=@/path/to/image1.jpg' \
  -F 'images=@/path/to/image2.jpg'
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~20–60s (gpt-image-1), up to ~5 min (gpt-image-2). **Poll up to 90 iterations (7.5 min) to accommodate slower models.**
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

**User:** `/davinci-gpt-image-edit remove the person in the background` + attaches image
**You:** Editing mode, all defaults (gpt-image-1, 1024x1024, opaque, n=4) → run all 3 steps → confirm saved files.

**User:** `/davinci-gpt-image-edit a cute cat astronaut on the moon, transparent background`
**You:** No images → text-to-image mode, background_mode=`"transparent"`, n=4 → run all 3 steps.

**User:** `/davinci-gpt-image-edit make transparent background, use GPT 2.0` + attaches image
**You:** deployment_name=`"gpt-image-2"`, background_mode=`"transparent"`, n=4 → run all 3 steps. Warn: gpt-image-2 may take ~5 min.

**User:** `/davinci-gpt-image-edit combine these into one scene, 3:2` + attaches 3 images
**You:** size=`"1536x1024"`, n=4, attach all 3 → run all 3 steps.

**User:** `/davinci-gpt-image-edit`
**You:** Ask for prompt and whether they have images to edit. No images = text-to-image mode.
