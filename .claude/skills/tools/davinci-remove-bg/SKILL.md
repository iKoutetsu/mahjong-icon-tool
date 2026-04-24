---
name: davinci-remove-bg
description: "智能抠图/去除背景 — 输入图片，自动去除背景，输出透明 PNG。Use when user wants to remove/delete image background, make background transparent, extract subject/foreground from photo, or do matting/cutout. 当用户说抠图、去背景、去除背景、透明背景、remove background、extract subject、背景去掉时触发。"
---

# Davinci 智能抠图 (remove-bg)

Remove image background using RMBG-2.0 model.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

## Parameters

Only an image is required. No additional metadata fields.

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"remove-bg"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~5–15s.

## Step 3 — Download images

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

The response contains an `images` array with both INPUT and OUTPUT entries. **Only download images where `image_role == "OUTPUT"`.**

> Note: The result is a **PNG file with transparent background** — save with `.png` extension, not `.jpg`.

```bash
curl -L "<OUTPUT image_url>" -o "<OUTPUT_DIR>/<TASK_ID>_1.png"
```

## Example interactions

**User:** `/davinci-remove-bg` + attaches image
**You:** Run all 3 steps → confirm saved file.

**User:** `/davinci-remove-bg`
**You:** Ask for an image to upload.
