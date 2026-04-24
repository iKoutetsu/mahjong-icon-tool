---
name: davinci-gpt-image
description: "GPT-Image 文生图 — 支持透明背景(transparent background)，最多 4 张，最大 1536px。Use when user needs transparent/clear background, PNG with alpha channel, icon/logo/sticker generation, or explicitly requests GPT image model. 当用户提到透明背景、抠图生成、图标、贴纸、transparent、alpha时触发。"
---

# Davinci GPT-Image (model-gpt)

Text-to-image using GPT-Image. Fixed size options, supports transparent background. Up to 4 images per batch.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | ✓ | `1024x1024` | Fixed options only — see below |
| `background_mode` | ✓ | `"opaque"` | `"opaque"` or `"transparent"` |
| `n` | — | `1` | 1–4 images. **Field name is `n`, not `count`** |

## Size options

| Value | Ratio |
|-------|-------|
| `1024x1024` | 1:1 |
| `1024x1536` | 2:3 (portrait) |
| `1536x1024` | 3:2 (landscape) |

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-gpt","prompt":"<PROMPT>","size":"<SIZE>","background_mode":"<opaque|transparent>","n":<N>}' \
  -F 'is_batch=false'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~20–60s.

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

**User:** `/davinci-gpt-image an eagle soaring over mountains, transparent background, 1:1`
**You:** size=`1024x1024`, background_mode=`"transparent"`, n=1 → run all 3 steps.

**User:** `/davinci-gpt-image landscape at sunset, 3:2, 2 images`
**You:** size=`1536x1024`, background_mode=`"opaque"`, n=2 → run all 3 steps.

**User:** `/davinci-gpt-image`
**You:** Ask for prompt, size (1:1 / 2:3 / 3:2), background (opaque/transparent), and count.
