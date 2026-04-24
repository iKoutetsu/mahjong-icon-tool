---
name: davinci-upscale
description: "高清放大 — 提升图片分辨率，让模糊/低分辨率图片变清晰。Use when user wants to upscale, enlarge, increase resolution, enhance image quality, make a blurry/small image sharper/clearer. 当用户说放大、提高分辨率、变清晰、upscale、超分辨率、enhance resolution、图片太模糊时触发。耗时约 3-5 分钟。"
---

# Davinci 高清放大 (upscale)

Upscale image resolution using ComfyUI pipeline.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

## Parameters

Only an image is required. No additional metadata fields.

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"upscale"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~3–5 min (ComfyUI pipeline).

## Step 3 — Download images

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

The response contains an `images` array with both INPUT and OUTPUT entries. **Only download images where `image_role == "OUTPUT"`.**

```bash
curl -L "<OUTPUT image_url>" -o "<OUTPUT_DIR>/<TASK_ID>_1.jpg"
```

## Example interactions

**User:** `/davinci-upscale` + attaches image
**You:** Run all 3 steps → confirm saved file.

**User:** `/davinci-upscale`
**You:** Ask for an image to upload.
