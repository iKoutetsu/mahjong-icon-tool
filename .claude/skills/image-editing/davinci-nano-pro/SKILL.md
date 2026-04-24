---
name: davinci-nano-pro
description: "Gemini 3 Pro 图片编辑 — 复杂多图组合，支持思维模式(thinking mode)，最多 9 张参考图，2K 输出。Use when user needs complex image compositions, advanced multi-image editing, or highest quality image editing with thinking/reasoning. 当用户需要复杂图片编辑、高质量合成、或明确要求思维模式、thinking mode时触发。适合高难度任务。"
---

# Davinci Nano Pro (Gemini 3 Pro)

Edit or generate images using Nano Pro (Gemini 3 Pro). Supports up to 9 reference images.
Best for complex multi-image compositions and high-quality edits.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Max 1800 chars |
| `aspect_ratio` | ✓ | `"2:3"` | Label string — see options below |
| `resolution` | ✓ | `"1K"` | `"1K"` or `"2K"` |
| `enable_system_prompt` | — | `false` | `true` enables thinking mode |

**aspect_ratio options:** `origin` `1:1` `4:3` `3:4` `3:2` `2:3` `16:9` `9:16` `21:9` `9:21` `4:5` `5:4`

Images are optional — omit for text-only generation. Max 9 images.

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-pro","prompt":"<PROMPT>","aspect_ratio":"<RATIO>","resolution":"<1K|2K>","enable_system_prompt":false}' \
  -F 'is_batch=false'
```

**With reference images (repeat `-F images=@` for each file, max 9):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-pro","prompt":"<PROMPT>","aspect_ratio":"<RATIO>","resolution":"<1K|2K>","enable_system_prompt":false}' \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image1.jpg' \
  -F 'images=@/path/to/image2.jpg'
```

Extract `task_ids[0]` from the response as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: 30–90s.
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

**User:** `/davinci-nano-pro combine these 3 forest photos into a panorama, 21:9, 2K` + attaches 3 images
**You:** aspect_ratio=`"21:9"`, resolution=`"2K"`, attach all 3 files → run all 3 steps → confirm saved files.

**User:** `/davinci-nano-pro a lone lighthouse during a storm, 16:9, thinking mode on`
**You:** No images, enable_system_prompt=`true`, aspect_ratio=`"16:9"` → run all 3 steps.

**User:** `/davinci-nano-pro`
**You:** Ask for prompt, whether any reference images, aspect ratio, resolution, and thinking mode preference.
