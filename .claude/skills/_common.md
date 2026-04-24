# Davinci 执行规范

所有 Davinci skill 执行前**必须读取此文件**。此文件解决跨平台（Mac + Windows）兼容性问题。

---

## Step 0 — API Key 自动配置

每个 Skill 执行前，必须先确认 `$DAVINCI_SPWD` 可用。按以下顺序处理：

1. **检查**：运行 `echo "${DAVINCI_SPWD:-}"` 确认变量非空
2. **如果为空**：提示用户提供 API Key
3. **持久化**：拿到 key 后，用 `update-config` skill 写入项目级 settings：
   ```
   Skill: update-config, args: "set env DAVINCI_SPWD=<用户提供的key>"
   ```
   如果项目级写入失败，改写全局 settings：
   ```
   Skill: update-config, args: "set env DAVINCI_SPWD=<key> in global settings"
   ```
4. **验证**：写入后在后续 bash 调用中使用该值（当前会话可能需要手动 export）

> 用户只需设置一次，后续所有会话自动加载。

---

## 规则（必须遵守）

1. **合并执行**：创建→轮询→下载必须合并为 **一次 bash 调用**，禁止拆分为多次调用
2. **批量合并**：多个任务必须合并到 **一个 bash 脚本** 中执行
3. **输出目录**：固定 `./davinci_output/`；批量任务使用 `./davinci_output/batch_YYYYMMDD_HHMMSS/`
4. **编码安全**：metadata JSON 必须写入临时文件，用 `-F "metadata=<$FILE"` 传递，**禁止内联中文**
5. **JSON 解析**：只用 `grep -o` + `sed` + `tr`，**禁止** `python3`、`jq`、`grep -P`
6. **空白处理**：解析 JSON 前先 `tr -d '\r\n\t '` 压缩为单行，兼容 pretty-printed 响应
7. **下载规则**：所有任务类型统一只下载 `image_role == "OUTPUT"` 的图片，**禁止下载 INPUT 图片**

---

## JSON 解析速查

```bash
# 提取 task_id（从创建任务响应中）
TASK_ID=$(echo "$RESP" | tr -d '\r\n\t ' | sed 's/.*"task_ids":\["//;s/".*//')

# 判断任务完成
echo "$S" | tr -d '\r\n\t ' | grep -q '"is_final":true'

# 判断任务成功
echo "$S" | tr -d '\r\n\t ' | grep -q '"status":"completed"'

# 提取 OUTPUT 图片的 image_url（所有任务类型统一使用）
echo "$D" | tr -d '\r\n' | grep -o '{[^}]*"image_role":"OUTPUT"[^}]*}' | grep -o '"image_url":"[^"]*"' | sed 's/"image_url":"//;s/"$//'
```

---

## 统一模板（所有 Skill 通用）

适用于所有 `txt2img`、`image-editing`、`tools` 系列 skill。**统一只下载 OUTPUT 图片。**

```bash
BASE="${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}"
OUT="./davinci_output"
mkdir -p "$OUT"

# --- Step 1: 创建任务 ---
META=$(mktemp)
cat > "$META" << 'METAEOF'
{"asset_id":"__ASSET_ID__","prompt":"__PROMPT__","size":"__SIZE__","count":__COUNT__}
METAEOF

RESP=$(curl -s -X POST "$BASE/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false')
rm -f "$META"
TASK_ID=$(echo "$RESP" | tr -d '\r\n\t ' | sed 's/.*"task_ids":\["//;s/".*//')
[ -z "$TASK_ID" ] && echo "ERROR: $RESP" && exit 1
echo "Created: $TASK_ID"

# --- Step 2: 轮询（最多 5 分钟） ---
for i in $(seq 1 60); do
  S=$(curl -s "$BASE/api/tasks/$TASK_ID/status" -H "Authorization: Bearer $DAVINCI_SPWD")
  echo "$S" | tr -d '\r\n\t ' | grep -q '"is_final":true' && break
  sleep 5
done
echo "$S" | tr -d '\r\n\t ' | grep -q '"status":"completed"' || { echo "FAIL: $S"; exit 1; }
echo "Completed: $TASK_ID"

# --- Step 3: 仅下载 OUTPUT 图片 ---
D=$(curl -s "$BASE/api/tasks/$TASK_ID" -H "Authorization: Bearer $DAVINCI_SPWD")
IDX=1
echo "$D" | tr -d '\r\n' | grep -o '{[^}]*"image_role":"OUTPUT"[^}]*}' | grep -o '"image_url":"[^"]*"' | sed 's/"image_url":"//;s/"$//' | while IFS= read -r URL; do
  curl -sL "$URL" -o "$OUT/${TASK_ID}_${IDX}.png"
  echo "OK: $OUT/${TASK_ID}_${IDX}.png"
  IDX=$((IDX + 1))
done
```

### 带参考图 / 输入图变体

在 Step 1 的 curl 命令中追加 `-F 'images=@/path/to/file'`（每张图一个 `-F`）：

```bash
RESP=$(curl -s -X POST "$BASE/api/create-task" \
  -H "Authorization: Bearer $DAVINCI_SPWD" \
  -F "metadata=<$META" \
  -F 'is_batch=false' \
  -F 'images=@/path/to/image1.jpg' \
  -F 'images=@/path/to/image2.jpg')
```

---

## 批量执行模板

多个任务合并到**一次 bash 调用**中。以 2 个任务为例，实际按需扩展：

```bash
BASE="${DAVINCI_BASE_URL:-http://davinci.lexinshengwen.com}"
TS=$(date +%Y%m%d_%H%M%S)
OUT="./davinci_output/batch_${TS}"
mkdir -p "$OUT"
TIDS=()

# === 创建全部任务 ===
META1=$(mktemp); cat > "$META1" << 'EOF1'
{"asset_id":"model-v3","prompt":"prompt for task 1","size":"1328x1328","count":1}
EOF1
T1=$(curl -s -X POST "$BASE/api/create-task" -H "Authorization: Bearer $DAVINCI_SPWD" -F "metadata=<$META1" -F 'is_batch=false' | tr -d '\r\n\t ' | sed 's/.*"task_ids":\["//;s/".*//')
rm -f "$META1"; TIDS+=("$T1"); echo "Created [1]: $T1"

META2=$(mktemp); cat > "$META2" << 'EOF2'
{"asset_id":"model-v3","prompt":"prompt for task 2","size":"1664x936","count":1}
EOF2
T2=$(curl -s -X POST "$BASE/api/create-task" -H "Authorization: Bearer $DAVINCI_SPWD" -F "metadata=<$META2" -F 'is_batch=false' | tr -d '\r\n\t ' | sed 's/.*"task_ids":\["//;s/".*//')
rm -f "$META2"; TIDS+=("$T2"); echo "Created [2]: $T2"

# === 轮询全部任务 ===
for TID in "${TIDS[@]}"; do
  for i in $(seq 1 60); do
    S=$(curl -s "$BASE/api/tasks/$TID/status" -H "Authorization: Bearer $DAVINCI_SPWD")
    echo "$S" | tr -d '\r\n\t ' | grep -q '"is_final":true' && break
    sleep 5
  done
  echo "Done: $TID"
done

# === 仅下载 OUTPUT 图片 ===
for TID in "${TIDS[@]}"; do
  D=$(curl -s "$BASE/api/tasks/$TID" -H "Authorization: Bearer $DAVINCI_SPWD")
  IDX=1
  echo "$D" | tr -d '\r\n' | grep -o '{[^}]*"image_role":"OUTPUT"[^}]*}' | grep -o '"image_url":"[^"]*"' | sed 's/"image_url":"//;s/"$//' | while IFS= read -r URL; do
    curl -sL "$URL" -o "$OUT/${TID}_${IDX}.png"
    echo "OK: ${TID}_${IDX}.png"
    IDX=$((IDX + 1))
  done
done
echo "=== All saved to: $OUT ==="
```

---

## 减少手动确认次数

**方法 1（推荐）：合并执行** — 遵守上述规则，将所有操作合并为一次 bash 调用，只需确认一次。

**方法 2：添加权限** — 在 Claude Code 设置中放行 Davinci 相关命令：

```
/permissions add Bash "curl*lexinshengwen.com*"
```

或手动编辑 `settings.json`，在 `permissions.allow` 中添加：

```json
"Bash(curl*lexinshengwen.com*)"
```
