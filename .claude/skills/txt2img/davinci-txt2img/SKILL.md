---
name: davinci-txt2img
description: "即梦 V3.1 文生图 — 从文字描述生成图片，支持 1K/2K 分辨率，最多同时生成 4 张。Use when the user wants to generate/create images from text prompts without reference images. 当用户说生成图片、画一张、文生图、create image、generate且无特殊需求（透明背景/4K/参考图）时作为默认选择。"
---

# Davinci Text-to-Image (即梦 V3.1)

Generate images from text prompts using 即梦 V3.1.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | ✓ | `1328x1328` | **Pixel format only** — see mapping below |
| `count` | — | `1` | 1–4 images per batch. Field name is `count`, not `n` |

## Size mapping

| Ratio | Pixels | Ratio | Pixels (2K) |
|-------|--------|-------|-------------|
| `1:1` | `1328x1328` | `1:1-2k` | `2048x2048` |
| `4:3` | `1472x1104` | `4:3-2k` | `2304x1728` |
| `3:4` | `1104x1472` | `3:4-2k` | `1728x2304` |
| `3:2` | `1584x1056` | `3:2-2k` | `2496x1664` |
| `16:9` | `1664x936` | `16:9-2k` | `2560x1440` |
| `9:16` | `936x1664` | `9:16-2k` | `1440x2560` |
| `21:9` | `2016x864` | `21:9-2k` | `3024x1296` |
| `9:21` | `864x2016` | | |

Always resolve ratio labels to pixel values before calling the API.

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v3","prompt":"<PROMPT>","size":"<PIXEL_SIZE>","count":<COUNT>}' \
  -F 'is_batch=false'
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~10–30s.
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

**User:** `/davinci-txt2img epic canyon at golden hour, 21:9, 2 images, save to ./output`
**You:** size=`2016x864`, count=2, output=./output → run all 3 steps → confirm saved files.

**User:** `/davinci-txt2img`
**You:** Ask for prompt, size, count, and output directory.
