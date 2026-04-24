---
name: davinci-remove-watermark
description: "去除水印 — 自动移除图片中的水印、文字叠加、Logo 标记。Use when user wants to remove watermark, text overlay, logo, stamp, or any unwanted text/marks from an image. 当用户说去水印、去除水印、remove watermark、去掉Logo、去文字、清除标记时触发。"
---

# Davinci 去除水印 (remove-watermark)

Remove watermarks, text marks, and logos using 即梦 V4.0 model.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

## Parameters

Only an image is required. No additional metadata fields.

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"remove-watermark"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~20–40s.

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

**User:** `/davinci-remove-watermark` + attaches image
**You:** Run all 3 steps → confirm saved file.

**User:** `/davinci-remove-watermark`
**You:** Ask for an image to upload.
