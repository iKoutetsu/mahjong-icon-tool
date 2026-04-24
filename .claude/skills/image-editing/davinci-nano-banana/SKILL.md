---
name: davinci-nano-banana
description: "Gemini 2.5 Flash 图片编辑 — 风格迁移、快速图片编辑变换，最多 3 张参考图输入。Use when user wants to edit/transform/stylize an existing image: style transfer, color grading, artistic filters, or quick visual modifications. 当用户说把这张图变成XX风格、编辑图片、风格迁移、style transfer、修改图片风格时触发。轻量快速，适合简单编辑。"
---

# Davinci Nano Banana (Gemini 2.5 Flash)

Edit or generate images using Nano Banana (Gemini 2.5 Flash). Supports up to 3 reference images.
Fast and capable — good for style transfer, image editing, and text-to-image.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Max 1200 chars |
| `aspect_ratio` | ✓ | `"1:1"` | Label string — see options below |

**aspect_ratio options:** `origin` `1:1` `4:3` `3:4` `3:2` `2:3` `16:9` `9:16` `21:9` `9:21` `4:5` `5:4`

No `resolution` field. Images are optional — omit for text-only generation. Max 3 images.

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-banana","prompt":"<PROMPT>","aspect_ratio":"<RATIO>"}' \
  -F 'is_batch=false'
```

**With images (repeat `-F images=@` for each file, max 3):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-banana","prompt":"<PROMPT>","aspect_ratio":"<RATIO>"}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image.jpg'
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: 15–30s.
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

**User:** `/davinci-nano-banana turn this photo into watercolor painting, 9:16` + attaches image
**You:** aspect_ratio=`"9:16"`, attach the file → run all 3 steps → confirm saved files.

**User:** `/davinci-nano-banana ancient Japanese temple in autumn, 4:3`
**You:** No images (text-only), aspect_ratio=`"4:3"` → run all 3 steps.

**User:** `/davinci-nano-banana`
**You:** Ask for prompt, any reference images (max 3), and aspect ratio.
