---
name: davinci-wan27-edit
description: "万相 2.7 图片编辑 — 阿里万相大模型图片编辑/文生图，支持思维模式、框选编辑、2K/4K 分辨率。Use when user wants to edit images using Wanxiang/wan2.7 model, or needs thinking mode for complex generation. 当用户说万相编辑、wan2.7编辑、用万相改图、wanxiang edit时触发。无图时可作为带思维模式的文生图使用。"
---

# Davinci 万相 2.7 图片编辑 (editor-wan27)

Edit images or generate from text using Wanxiang 2.7 model with thinking mode support.
When used with reference images: image editing at 2K resolution.
When used without images: text-to-image with thinking mode, 2K or 4K resolution.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。统一只下载 OUTPUT 图片。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Editing instruction or generation prompt |
| `aspect_ratio` | — | `"1:1"` | Output aspect ratio — see options below |
| `count` | — | `1` | Number of output images |
| `size` | — | `"2K"` | Resolution tier: `"2K"` or `"4K"`. **Only used when no images provided** |
| `thinking_mode` | — | `true` | Enable thinking mode. **Auto-disabled when images are provided** |
| `bbox_list` | — | — | Optional bounding box for selective editing (array of coords) |

**aspect_ratio options:** `1:1` `3:2` `2:3` `4:3` `3:4` `16:9` `9:16`

**Important behaviors:**
- With images: fixed 2K base resolution, thinking_mode forced off
- Without images: acts as txt2img with thinking mode, size controls 2K (2048) vs 4K (3840) base
- Size is auto-calculated from aspect_ratio + base resolution (sent as `W*H` format internally)

## Step 1 — Create task

**With image (editing):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

metadata temp file content (editing mode):
```json
{"asset_id":"editor-wan27","prompt":"<PROMPT>","aspect_ratio":"1:1","count":1}
```

**Without image (text-to-image with thinking):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false'
```

metadata temp file content (txt2img mode):
```json
{"asset_id":"editor-wan27","prompt":"<PROMPT>","aspect_ratio":"1:1","count":1,"size":"2K","thinking_mode":true}
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~30s–3 min (thinking mode may take longer).
If `status != "completed"`, report `error_message` and stop.

## Step 3 — Download images

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Only download images where `image_role == "OUTPUT"`:

```bash
echo "$D" | tr -d '\r\n' | grep -o '{[^}]*"image_role":"OUTPUT"[^}]*}' | grep -o '"image_url":"[^"]*"' | sed 's/"image_url":"//;s/"$//' | while IFS= read -r URL; do
  curl -sL "$URL" -o "$OUT/${TASK_ID}_${IDX}.png"
  IDX=$((IDX + 1))
done
```

## Example interactions

**User:** `/davinci-wan27-edit make the snake into a dragon` + attaches image
**You:** Editing mode → aspect_ratio=`"1:1"`, count=1 → run all 3 steps. Note: thinking_mode auto-disabled with images.

**User:** `/davinci-wan27-edit a futuristic city, 16:9, 4K`
**You:** No images → txt2img mode → size=`"4K"`, aspect_ratio=`"16:9"`, thinking_mode=true, count=1 → run all 3 steps.

**User:** `/davinci-wan27-edit remove the background text, keep the character` + attaches image + bbox_list
**You:** Editing mode with bbox_list → run all 3 steps.

**User:** `/davinci-wan27-edit`
**You:** Ask for prompt and whether they have an image to edit. If no image, offer 2K/4K and thinking mode options.
