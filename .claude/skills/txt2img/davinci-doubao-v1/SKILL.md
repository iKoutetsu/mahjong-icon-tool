---
name: davinci-doubao-v1
description: "豆包 V3.0 文生图 — 720p 轻量快速生图，最多 4 张。Use when user wants quick/fast image generation at lower resolution, or explicitly requests doubao/豆包 V3.0. 当用户要求快速出图、低分辨率、或明确指定豆包 V3 时使用。"
---

# Davinci 豆包 V3.0 (model-v1)

Text-to-image using 豆包 V3.0 (doubao-seedream-3-0). Supports up to 4 images per batch.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | ✓ | `1024x1024` | Pixel format only — see mapping below |
| `count` | — | `1` | 1–4 images |

## Size mapping

| Ratio | Pixels |
|-------|--------|
| `1:1` | `1024x1024` |
| `3:4` | `864x1152` |
| `4:3` | `1152x864` |
| `16:9` | `1280x720` |
| `9:16` | `720x1280` |
| `2:3` | `832x1248` |
| `3:2` | `1248x832` |
| `21:9` | `1512x648` |

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v1","prompt":"<PROMPT>","size":"<PIXEL_SIZE>","count":<COUNT>}' \
  -F 'is_batch=false'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~10–20s.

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

**User:** `/davinci-doubao-v1 cherry blossom garden, 1:1, 4 images`
**You:** size=`1024x1024`, count=4 → run all 3 steps → confirm saved files.

**User:** `/davinci-doubao-v1`
**You:** Ask for prompt, size, and count.
