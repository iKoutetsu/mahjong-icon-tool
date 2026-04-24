---
name: davinci-stylize
description: "风格化 — 使用 ComfyUI 预设风格模板对图片进行风格化处理。Use when user wants to apply a visual style preset to an image, such as anime style, oil painting, pixel art, etc. 当用户说风格化、风格预设、应用风格、stylize、apply style preset、把图片变成XX风格（且使用预设模板而非自由编辑）时触发。耗时约 1-4 分钟。"
---

# Davinci 风格化 (stylize)

Apply a visual style preset to an input image using ComfyUI GPU workflows.
Available styles are loaded from the database — always fetch before proceeding.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

## Step 0 — Fetch available styles

Run this first to get valid style `asset_id` values:

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/stylize" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Returns an array of style objects. Each has:
- `asset_id` — use this as the identifier when creating the task
- `name` — display name
- `description` — style description

Match the user's requested style to the closest `name`, then use its `asset_id`.

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `images` | ✓ | — | Input image to stylize |
| `metadata.asset_id` | ✓ | — | Style `asset_id` from Step 0 |

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

metadata 临时文件内容：
```json
{"asset_id":"<STYLE_ASSET_ID>"}
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: 1–4 min (ComfyUI GPU workflow).
If `status != "completed"`, report `error_message` and stop.

## Step 3 — Download images

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

The response contains an `images` array with both INPUT and OUTPUT entries. **Only download images where `image_role == "OUTPUT"`.**

```bash
curl -sL "<OUTPUT image_url>" -o "<OUTPUT_DIR>/<TASK_ID>_<INDEX>.png"
```

## Example interactions

**User:** `/davinci-stylize anime style` + attaches image
**You:** Fetch styles → match "anime" → use its asset_id → run all steps in one bash call → confirm saved files.

**User:** `/davinci-stylize` + attaches image
**You:** Fetch styles → list available style names → ask user to pick one → run all steps in one bash call.

**User:** `/davinci-stylize`
**You:** Ask for image and desired style. Fetch and display available styles for reference.
