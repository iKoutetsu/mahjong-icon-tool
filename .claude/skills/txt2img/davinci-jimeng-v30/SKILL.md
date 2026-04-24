---
name: davinci-jimeng-v30
description: "即梦 V3.0 文生图 — 从文字生成图片，1K/2K，最多 4 张。旧版即梦模型，与 V3.1 参数相同。Use when user explicitly requests jimeng V3.0 or older model. 仅在用户明确指定 V3.0 或旧版即梦时使用，否则优先用 V3.1。"
---

# Davinci 即梦 V3.0 (model-v30)

Text-to-image using 即梦 V3.0 (jimeng_t2i_v30). Supports 1K and 2K output, up to 4 images per batch.
Same parameters as 即梦 V3.1 — use V3.1 (`/davinci-txt2img`) for latest quality.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`，metadata 写入临时文件。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `prompt` | ✓ | — | Image description |
| `size` | ✓ | `1328x1328` | Pixel format only — see mapping below |
| `count` | — | `1` | 1–4 images |

## Size mapping

| Ratio | 1K Pixels | 2K Pixels |
|-------|-----------|-----------|
| `1:1` | `1328x1328` | `2048x2048` |
| `4:3` | `1472x1104` | `2304x1728` |
| `3:4` | `1104x1472` | `1728x2304` |
| `3:2` | `1584x1056` | `2496x1664` |
| `2:3` | `1056x1584` | `1664x2496` |
| `16:9` | `1664x936` | `2560x1440` |
| `9:16` | `936x1664` | `1440x2560` |
| `21:9` | `2016x864` | `3024x1296` |
| `9:21` | `864x2016` | `1296x3024` |

## Step 1 — Create task

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'metadata={"asset_id":"model-v30","prompt":"<PROMPT>","size":"<PIXEL_SIZE>","count":<COUNT>}' \
  -F 'is_batch=false'
```

Extract `task_ids[0]` as the task ID.

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: ~10–30s.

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

**User:** `/davinci-jimeng-v30 misty mountain valley, 16:9 2K`
**You:** size=`2560x1440`, count=1 → run all 3 steps → confirm saved files.

**User:** `/davinci-jimeng-v30`
**You:** Ask for prompt, size (1K or 2K), and count.
