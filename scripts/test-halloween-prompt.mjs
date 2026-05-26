// 万圣节 prompt 验证: 4 组对比 (nano-pro vs gpt-image-edit-dev1) × (方案 A vs 方案 C)
//
// 用法: node scripts/test-halloween-prompt.mjs
// 需要 .env 里有 DAVINCI_API_KEY 和 LOCAL_IMAGE_BASE_URL=https://davinci.lexinshengwen.com
//
// 输出: out/halloween-test/<combo>/<task_id>.png + meta.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// 读 .env 取 key + base_url
const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf-8");
function envVal(k) {
  const m = envText.match(new RegExp("^" + k + "=(.+)$", "m"));
  return m ? m[1].trim() : null;
}
const API_KEY = envVal("DAVINCI_API_KEY");
const BASE = envVal("LOCAL_IMAGE_BASE_URL") || "https://davinci.lexinshengwen.com";

if (!API_KEY) { console.error("缺少 DAVINCI_API_KEY"); process.exit(1); }

// ── 万圣节 prompt (英文给 AI 更稳定) ──
// 关键: 头一段强迫输出 3 个并排面板, 跟 image 1 的版式 (3 张拼图) 对齐.
const HALLOWEEN_PROMPT = `**CRITICAL OUTPUT FORMAT**: Output exactly THREE separate vertical panels arranged side-by-side horizontally, with thin white vertical gaps between them — EXACTLY like the layout in image 1. All three panels show the SAME Vita Mahjong homepage UI, but each panel has a DIFFERENT variation of Halloween decorations (different arrangement of pumpkins/bats/spider webs etc, but all in the same Halloween theme).

Preserve from image 1 / image 2 (in every panel): Vita MAHJONG logo (do not change the text), left-right hanging ropes, Level 25 button outline, Journey button outline, wooden lattice background. Only change the holiday decoration theme.

New theme: Halloween.
Palette: pumpkin orange 50%, deep purple + midnight black 30%, witch green 15%, candy gold accent 5%.
Mood: mysterious yet playful, cute-with-gothic-edge — NOT actually scary.

Per region (apply to EACH of the 3 panels):
· Logo area: jack-o-lanterns (carved smile, NO glow effect), crescent-buckle witch hats, rounded chubby bats;
· Top area: pumpkin vines climbing on the left, spider web on the upper-right corner (no spider);
· Bottom area: cluster of 3-4 pumpkins (descending sizes, biggest on outer side), a toppled candy basket, soft purple-orange dark gradient at the very bottom;
· Left/right pendants: symmetric small cute pumpkins;
· Level button upper-left corner: a single small bat wing;
· Full-screen falling particles: small orange maple leaves, tiny bat silhouettes, small purple stars — top-dense, bottom-sparse.

Composition: balanced but asymmetric L/R mass, varied outline heights, brighter on left / dimmer on right. Rounded shapes, no sharp points. Saturated but clean colors.

STRICTLY FORBID: any text/letters/numbers, glow/bloom effects, skeletons, blood, blades, scary faces, fragmented tiny elements, decorations that occlude UI, crucifixes.`;

const REFS = {
  A_image1: path.join(ROOT, "public/festival-home-refs/ref-05.png"),
  A_image2: path.join(ROOT, "public/festival-home-refs/ref-06.png"),
  C_image1: path.join(ROOT, "public/festival-home-refs/ref-07-st-patrick-full.png"),
  C_image2: path.join(ROOT, "public/festival-home-refs/ref-09-valentine-full.png"),
};

// nano-pro 用 aspect_ratio + resolution; gpt-image-edit-dev1 用 size + deployment_name + n.
// 这两组参数是 davinci 不同 asset 的差异, 不能混用.
const COMBOS = [
  { name: "1-nanopro-planA",  asset: "nano-pro",            img1: REFS.A_image1, img2: REFS.A_image2, extra: { aspect_ratio: "3:2", resolution: "2K" } },
  { name: "2-nanopro-planC",  asset: "nano-pro",            img1: REFS.C_image1, img2: REFS.C_image2, extra: { aspect_ratio: "3:2", resolution: "2K" } },
  { name: "3-gptimage-planA", asset: "gpt-image-edit-dev1", img1: REFS.A_image1, img2: REFS.A_image2, extra: { size: "1536x1024", deployment_name: "gpt-image-2", n: 1, background_mode: "opaque" } },
  { name: "4-gptimage-planC", asset: "gpt-image-edit-dev1", img1: REFS.C_image1, img2: REFS.C_image2, extra: { size: "1536x1024", deployment_name: "gpt-image-2", n: 1, background_mode: "opaque" } },
];

const OUT_DIR = path.join(ROOT, "out", "halloween-test");
fs.mkdirSync(OUT_DIR, { recursive: true });

async function submitTask(combo) {
  const fd = new FormData();
  const buf1 = fs.readFileSync(combo.img1);
  const buf2 = fs.readFileSync(combo.img2);
  fd.append("images", new Blob([buf1], { type: "image/png" }), "image1.png");
  fd.append("images", new Blob([buf2], { type: "image/png" }), "image2.png");
  fd.set("metadata", JSON.stringify({
    asset_id: combo.asset,
    prompt: HALLOWEEN_PROMPT,
    ...combo.extra,
  }));
  fd.set("is_batch", "false");

  const res = await fetch(`${BASE}/api/create-task`, {
    method: "POST",
    headers: { Authorization: `Bearer ${API_KEY}` },
    body: fd,
  });
  const ct = res.headers.get("content-type") || "";
  if (!res.ok || !ct.includes("json")) {
    const t = await res.text();
    throw new Error(`提交失败 ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.task_id || data.task_ids?.[0];
}

async function pollTask(taskId, timeoutMs = 600000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${BASE}/api/tasks/${taskId}/status`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    const data = await res.json();
    if (data.is_final) return data;
    await new Promise(r => setTimeout(r, 5000));
  }
  throw new Error("轮询超时");
}

async function downloadOutput(taskId, comboName) {
  const res = await fetch(`${BASE}/api/tasks/${taskId}`, {
    headers: { Authorization: `Bearer ${API_KEY}` },
  });
  const data = await res.json();
  const outs = (data.images || []).filter(img => img.image_role === "OUTPUT");
  const subDir = path.join(OUT_DIR, comboName);
  fs.mkdirSync(subDir, { recursive: true });

  const savedFiles = [];
  for (let i = 0; i < outs.length; i++) {
    const dlRes = await fetch(outs[i].image_url);
    const buf = Buffer.from(await dlRes.arrayBuffer());
    const filename = `${taskId}_${i + 1}.png`;
    fs.writeFileSync(path.join(subDir, filename), buf);
    savedFiles.push(filename);
  }
  fs.writeFileSync(path.join(subDir, "meta.json"), JSON.stringify({
    taskId, status: data.status, outputs: savedFiles, completedAt: new Date().toISOString(),
  }, null, 2));
  return savedFiles;
}

// ── 主流程: 串行提交 (避 429), 然后并发轮询 ──
console.log(`万圣节 prompt 测试: ${COMBOS.length} 个组合`);
console.log(`输出目录: ${OUT_DIR}\n`);

const submitted = [];
for (const combo of COMBOS) {
  try {
    process.stdout.write(`[${combo.name}] 提交 ${combo.asset} ... `);
    const tid = await submitTask(combo);
    console.log(`✓ task=${tid}`);
    submitted.push({ ...combo, taskId: tid });
  } catch (err) {
    console.log(`✗ ${err.message}`);
    submitted.push({ ...combo, error: err.message });
  }
  await new Promise(r => setTimeout(r, 1500));
}

console.log("\n── 等待结果 (并发轮询) ──");
const results = await Promise.all(submitted.map(async (s) => {
  if (s.error) return s;
  try {
    const data = await pollTask(s.taskId);
    const files = await downloadOutput(s.taskId, s.name);
    return { ...s, status: data.status, files };
  } catch (err) {
    return { ...s, error: err.message };
  }
}));

console.log("\n=== 结果汇总 ===");
for (const r of results) {
  if (r.error) {
    console.log(`✗ [${r.name}] ${r.error}`);
  } else {
    console.log(`✓ [${r.name}] ${r.status}, ${r.files.length} 张 → out/halloween-test/${r.name}/`);
  }
}
