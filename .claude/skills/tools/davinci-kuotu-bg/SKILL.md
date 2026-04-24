---
name: davinci-kuotu-bg
description: "智能扩图/外扩画布 — 扩展图片边界，支持均匀扩展或按方向(上下左右)单独控制。Use when user wants to extend/expand image canvas, outpaint, add more space/content around an image, or make an image wider/taller. 当用户说扩图、外扩、扩展画布、把图片变宽、extend canvas、outpaint、加边、扩大图片时触发。"
---

# Davinci 智能扩图 (kuotu-bg)

Expand image canvas using 即梦 V4 Outpainting API.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。本工具使用统一只下载 OUTPUT 图片。**

## Parameters

| Field | Type | Range | Description |
|-------|------|-------|-------------|
| `expand_ratio` | float | 1.0–3.0 | Simple mode: uniform expansion on all sides |
| `top` | float | 0.0–2.0 | Advanced mode: expand upward ratio |
| `bottom` | float | 0.0–2.0 | Advanced mode: expand downward ratio |
| `left` | float | 0.0–2.0 | Advanced mode: expand left ratio |
| `right` | float | 0.0–2.0 | Advanced mode: expand right ratio |
| `prompt` | string | optional | Scene description to guide expansion |

**Mode selection:**
- **Simple mode**: pass `expand_ratio` only (e.g. `1.5` = expand to 1.5x original size)
- **Advanced mode**: pass any of `top`/`bottom`/`left`/`right` — omitted directions default to 0 (no expansion)

Do not mix modes. If any directional field is set, `expand_ratio` is ignored.

## Step 1 — Create task

**Simple mode (uniform expansion):**

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"kuotu-bg","expand_ratio":1.5}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

**Advanced mode (per-direction):**

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"kuotu-bg","top":0.3,"bottom":0.3,"left":0.5,"right":0.5,"prompt":"forest landscape"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~30–90s.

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

**User:** `/davinci-kuotu-bg` + attaches image + "expand to the sides"
**You:** Use simple mode with `expand_ratio:1.5`, run all 3 steps → confirm saved file.

**User:** `/davinci-kuotu-bg` + attaches image + "extend the top and bottom more"
**You:** Use advanced mode with `top:0.5, bottom:0.5`, run all 3 steps → confirm saved file.

**User:** `/davinci-kuotu-bg`
**You:** Ask for an image to upload.
