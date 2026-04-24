---
name: davinci-qwen-angles-multi
description: "多角度生成 — 从单张产品/物体照片生成多个相机角度视图，使用 QwenAngles ComfyUI 工作流。Use when user wants to generate multiple camera-angle views of a product/object from a single image, multi-angle rendering, or 3D-like rotation views. 当用户说多角度、旋转视图、产品多视角、换角度拍摄、俯视图、仰视图、generate angles时触发。耗时约 3-8 分钟。"
---

# Davinci 多角度生成 (qwen-angles-multi)

Generate multiple camera-angle views of a product/object from a single image.
Uses QwenAngles ComfyUI workflow on GPU.

API Key 在环境变量 `DAVINCI_SPWD` 中。

> **⚠️ 执行前必须读取 [`_common.md`](../_common.md)：合并所有步骤为单次 bash 调用，输出到 `./davinci_output/`。**

## Parameters

| Field | Required | Default | Notes |
|-------|----------|---------|-------|
| `image` | ✓ | — | Input image (product or object photo) |
| `generate_all_angles` | — | `true` | `true` = generate all standard angles; `false` = use manual controls |
| `rotation` | — | `0` | Camera rotation in degrees (positive = left, negative = right) |
| `tilt` | — | `0` | Camera tilt: `-45` = overhead/bird's-eye, `45` = low angle looking up |
| `zoom` | — | `0` | Zoom: `10` = close-up, `5` = forward, `-5` = backward, `-10` = wide angle |

When `generate_all_angles=true`, rotation/tilt/zoom are ignored.

## Step 1 — Create task

**Uses a dedicated endpoint, NOT `/api/create-task`:**

```bash
curl -s -X POST "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/qwen-angles/generate" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F 'image=@/path/to/image.jpg' \
  -F 'generate_all_angles=true' \
  -F 'rotation=0' \
  -F 'tilt=0' \
  -F 'zoom=0'
```

Response returns a **single** `task_id` (not a `task_ids` array):
```json
{ "task_id": "...", "status": "pending", "message": "Task created successfully" }
```

Extract `task_id` directly (NOT `task_ids[0]`):
```bash
TASK_ID=$(echo "$RESP" | tr -d '\r\n\t ' | sed 's/.*"task_id":"//;s/".*//')
```

## Step 2 — Poll status

```bash
curl -s "${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}/api/tasks/<TASK_ID>/status" \
  -H "Authorization: Bearer $DAVINCI_SPWD"
```

Poll every 5s until `"is_final": true`. Typical wait: 3–8 min (ComfyUI GPU workflow).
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

**User:** `/davinci-qwen-angles-multi` + attaches product image
**You:** generate_all_angles=true → run all 3 steps in one bash call → confirm saved files.

**User:** `/davinci-qwen-angles-multi rotate left 45°, low angle` + attaches image
**You:** generate_all_angles=false, rotation=45, tilt=45 → run all 3 steps in one bash call.

**User:** `/davinci-qwen-angles-multi overhead close-up` + attaches image
**You:** generate_all_angles=false, tilt=-45, zoom=10 → run all 3 steps in one bash call.

**User:** `/davinci-qwen-angles-multi`
**You:** Ask for image, and whether to generate all angles or specify rotation/tilt/zoom.
