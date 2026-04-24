---
name: davinci-doubao-v45
description: "豆包 V4.5 文生图 — 2K 高质量输出，支持最多 4 张参考图，每次生成 1 张。Use when user wants high-quality doubao/豆包 generation with reference images at 2K resolution. 当用户指定豆包 V4.5 或需要豆包模型+参考图时触发。"
---

# Davinci 豆包 V4.5 (model-v45)

Text-to-image using 豆包 V4.5 (doubao-seedream-4-5). 2K output by default.
Optionally accepts up to 4 reference images. Single image output only (no count field).

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | ✓ | `2048x2048` | Pixel format only — see mapping below |

No `count` field — always generates 1 image. Reference images are optional (max 4).

## Size mapping

| Ratio | Pixels |
|-------|--------|
| `1:1` | `2048x2048` |
| `4:3` | `2304x1728` |
| `3:4` | `1728x2304` |
| `16:9` | `2560x1440` |
| `9:16` | `1440x2560` |
| `3:2` | `2496x1664` |
| `2:3` | `1664x2496` |
| `21:9` | `3024x1296` |

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v45","prompt":"<PROMPT>","size":"<PIXEL_SIZE>"}' \
  -F 'is_batch=false'
```

**With reference images (max 4):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v45","prompt":"<PROMPT>","size":"<PIXEL_SIZE>"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image1.jpg' \
  -F 'images=@/path/to/image2.jpg'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~15–40s.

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

**User:** `/davinci-doubao-v45 snowy winter landscape at dawn, 16:9`
**You:** size=`2560x1440` → run all 3 steps → confirm saved file.

**User:** `/davinci-doubao-v45 transform this scene into winter` + attaches image
**You:** size=`2048x2048` (default), attach image → run all 3 steps.

**User:** `/davinci-doubao-v45`
**You:** Ask for prompt, size, and whether any reference images (max 4).
