---
name: davinci-hd-redraw
description: "高清重绘 — 4K 级别重绘升级，使用 ComfyUI 管线。Use when user wants HD redraw, 4K remake/recreation, or highest quality image upscaling with detail regeneration. 当用户说重绘、高清重绘、4K重绘、HD redraw、重新绘制时触发。Beta 功能，耗时约 5-6 分钟。"
---

# Davinci 高清重绘 (hd-redraw) [Beta]

HD redraw using ComfyUI 4K upscale pipeline.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

> **Beta:** Slower than other tools (~5–6 min). Uses ComfyUI.

## Parameters

Only an image is required. No additional metadata fields.

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"hd-redraw"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~5–6 min.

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

**User:** `/davinci-hd-redraw` + attaches image
**You:** Warn about ~5–6 min wait, then run all 3 steps → confirm saved files.

**User:** `/davinci-hd-redraw`
**You:** Ask for an image to upload.
