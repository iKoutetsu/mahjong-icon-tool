---
name: davinci-wan27
description: "万相 2.7 文生图 — 阿里万相大模型文生图，支持 2K/4K 分辨率，最多 4 张，支持参考图。Use when user wants to use Wanxiang/wan2.7 model for text-to-image generation, or needs high-quality Chinese-style image generation. 当用户说万相生图、wan2.7、用万相画、wanxiang时触发。支持可选参考图。"
---

# Davinci 万相 2.7 文生图 (model-wan27)

Generate images from text prompts using Alibaba Wanxiang 2.7 model (wan2.7-image-pro).
Supports optional reference images and up to 4 output images.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。统一只下载 OUTPUT 图片。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | — | `"2048*2048"` | **W\*H format with `*` separator** — see mapping below |
| `count` | — | `1` | 1–4 images. Field name is `count` |

**size mapping:**

| Ratio | Size (2K) |
|-------|-----------|
| `1:1` | `2048*2048` |
| `3:2` | `2048*1365` |
| `2:3` | `1365*2048` |
| `4:3` | `2048*1536` |
| `3:4` | `1536*2048` |
| `16:9` | `2048*1152` |
| `9:16` | `1152*2048` |

**Important:** size uses `*` separator (not `x`). Always convert if user provides `x` format.

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false'
```

metadata temp file content:
```json
{"asset_id":"model-wan27","prompt":"<PROMPT>","size":"2048*2048","count":1}
```

**With reference images (repeat `-F images=@` for each):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/ref.jpg'
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~30s–2 min.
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

**User:** `/davinci-wan27 a luxury handbag product shot, 3:2, 2 images`
**You:** size=`"2048*1365"`, count=2 → run all 3 steps → confirm saved files.

**User:** `/davinci-wan27 turn this into an oil painting` + attaches image
**You:** Attach reference image, use defaults → run all 3 steps.

**User:** `/davinci-wan27`
**You:** Ask for prompt, optional reference images, size, and count.
