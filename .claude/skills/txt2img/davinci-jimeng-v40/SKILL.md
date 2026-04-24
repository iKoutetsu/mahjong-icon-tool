---
name: davinci-jimeng-v40
description: "即梦 V4.0 文生图 — 支持 1K/2K/4K 超高分辨率，智能比例，自定义尺寸，最多 4 张参考图引导风格。Use when user needs 4K output, custom pixel dimensions, smart aspect ratio, or wants to use reference images to guide text-to-image generation. 当用户要求 4K、超高清、自定义分辨率、或提供参考图做文生图时触发。"
---

# Davinci 即梦 V4.0 (model-v40)

Text-to-image using 即梦 V4.0 (jimeng_t2i_v40). Supports 1K/2K/4K output, up to 2 images per batch.
Optionally accepts up to 4 reference images. Unique: `resolution` and `ratio` are separate fields.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `resolution` | ✓ | `"2k"` | `"1k"` / `"2k"` / `"4k"` |
| `ratio` | ✓ | `"smart"` | See options below |
| `count` | — | `1` | 1–2 images |
| `width` + `height` | — | — | Custom pixel dimensions (overrides resolution+ratio when both >= 1024) |

**ratio options:** `smart` `1:1` `4:3` `3:4` `3:2` `2:3` `16:9` `9:16` `21:9`

Reference images are optional. Pass up to 4 via `-F images=@`. They guide the style/composition.

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v40","prompt":"<PROMPT>","resolution":"<1k|2k|4k>","ratio":"<RATIO>","count":<COUNT>}' \
  -F 'is_batch=false'
```

**With reference images (max 4):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v40","prompt":"<PROMPT>","resolution":"<1k|2k|4k>","ratio":"<RATIO>","count":<COUNT>}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image1.jpg' \
  -F 'images=@/path/to/image2.jpg'
```

**Custom dimensions:**
```bash
-F 'metadata={"asset_id":"model-v40","prompt":"<PROMPT>","resolution":"2k","ratio":"smart","width":2560,"height":1440,"count":1}'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~20–60s (4K takes longer).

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

**User:** `/davinci-jimeng-v40 dramatic stormy landscape, 4K, 16:9` + attaches reference image
**You:** resolution=`"4k"`, ratio=`"16:9"`, count=1, attach image → run all 3 steps.

**User:** `/davinci-jimeng-v40 abstract colorful dreamscape, 2K, smart ratio, 2 images`
**You:** resolution=`"2k"`, ratio=`"smart"`, count=2 → run all 3 steps.

**User:** `/davinci-jimeng-v40`
**You:** Ask for prompt, resolution (1k/2k/4k), ratio, count, and whether any reference images.
