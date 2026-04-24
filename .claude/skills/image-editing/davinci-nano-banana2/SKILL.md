---
name: davinci-nano-banana2
description: "Gemini 3.1 Flash 图片编辑 — 多图合并编辑，2K 高清输出，最多 9 张参考图。Use when user wants to merge/combine multiple images, create collages, composite scenes, or needs 2K output from image editing. 当用户说合并图片、拼接、把这几张图合成、多图编辑、merge images、combine photos时触发。注意：preview 模型，配额较紧。"
---

# Davinci Banana 2 (Gemini 3.1 Flash)

Edit or generate images using Banana 2 (Gemini 3.1 Flash Preview). Supports up to 9 reference images and 2K output.
Best for high-resolution multi-image edits and merges.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

> **Note:** This tool uses a preview model with stricter quota limits. If you get a 429 error, wait ~60s and retry.

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Max 1800 chars |
| `aspect_ratio` | ✓ | `"2:3"` | Label string — see options below |
| `resolution` | ✓ | `"1K"` | `"1K"` or `"2K"` |

**aspect_ratio options:** `origin` `1:1` `4:3` `3:4` `3:2` `2:3` `16:9` `9:16` `21:9` `9:21` `4:5` `5:4`

Images are optional — omit for text-only generation. Max 9 images.

## Step 1 — Create task

**Text only:**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-banana2","prompt":"<PROMPT>","aspect_ratio":"<RATIO>","resolution":"<1K|2K>"}' \
  -F 'is_batch=false'
```

**With images (repeat `-F images=@` for each file, max 9):**
```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"nano-banana2","prompt":"<PROMPT>","aspect_ratio":"<RATIO>","resolution":"<1K|2K>"}' \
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

Poll every 5s until `"is_final": true`. Typical wait: 15–40s.
If `status != "completed"`, check `error_message`:
- `429 RESOURCE_EXHAUSTED` → wait 60s and retry from Step 1
- Other errors → report and stop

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

**User:** `/davinci-nano-banana2 merge canyon and lavender field into panorama, 21:9, 2K` + attaches 2 images
**You:** aspect_ratio=`"21:9"`, resolution=`"2K"`, attach both files → run all 3 steps → confirm saved files.

**User:** `/davinci-nano-banana2 replace sky with galaxy night sky, 16:9` + attaches 1 image
**You:** aspect_ratio=`"16:9"`, resolution=`"1K"` (default), attach file → run all 3 steps.

**User:** `/davinci-nano-banana2`
**You:** Ask for prompt, any reference images (max 9), aspect ratio, and resolution (1K/2K).
