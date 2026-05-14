// scripts/style-consistency-ab-v2.mjs
// ----------------------------------------------------------------------------
// 同批一致性 + 严禁描边 prompt 加固 — A/B 对比 V2 (真实工作流场景)
//
// 与 V1 区别:
//   - V1: 1 个主题 9 关键词 → 跑 3 张 (1 sheet × 9 icon = 9 元素)
//   - V2: 1 个主题 27 关键词 → 分 3 批 9 关键词 = 3 张 sheet (主工作流真正使用的批量)
//
// 跑两套对比:
//
//   OLD workflow (现状)
//     - 3 张 sheet 并行生成
//     - 每张只用 style1.png 作 ref
//     - prompt 加固 (含严禁描边硬约束)
//
//   NEW workflow (种子锁风格)
//     - 第 1 张 sheet 单独先跑 (作种子, 与 OLD 同配置)
//     - 第 2/3 张 sheet 并行跑, ref = [style1.png, 种子图]
//     - prompt 追加"必须严格对齐种子图风格 + 描边/勾线倾向必须为零"
//
// 共 6 张 sheet 落到 test-output/<timestamp>-v2/, 直接眼看对比是否还出现:
//   - 部分 icon 带物体同色描边
//   - 内部线稿勾边
//   - 不同 sheet 之间风格漂移
//
// 用法:  node --env-file=.env scripts/style-consistency-ab-v2.mjs
// ----------------------------------------------------------------------------

import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";

const ROOT = process.cwd();
const REF_PATH = path.join(ROOT, "ref-images", "style1.png");
const OUT_BASE = path.join(ROOT, "test-output");
const IMAGE_SERVICE = process.env.LOCAL_IMAGE_BASE_URL || "http://davinci.lexinshengwen.com";
const DAVINCI_KEY = (process.env.DAVINCI_API_KEY || "").trim();
const OPENAI_KEY = (process.env.OPENAI_API_KEY || "").trim();
const OPENAI_BASE = (process.env.OPENAI_BASE_URL || "").trim();
const GEMINI_MODEL = (process.env.OPENAI_GEMINI_MODEL || "gemini-2.5-pro").trim();

const THEME = "咖啡店";
const TOTAL_ICON_COUNT = 27;
const BATCH_SIZE = 9;
const BATCH_COUNT = TOTAL_ICON_COUNT / BATCH_SIZE; // 3

if (!DAVINCI_KEY) {
  console.error("缺少 DAVINCI_API_KEY，请检查 .env");
  process.exit(1);
}

// ---------------- prompt builders (与 v1/主工作流一致) ----------------

const STRICT_NO_STROKE_LINE =
  "严禁出现任何描边、勾线、轮廓线（包括但不限于黑色、深色、与物体同色调的彩色描边），无论在图标外轮廓还是内部细节，结构层次只能由色块明暗和高光阴影体现。";

function buildBasePrompt(theme, elements) {
  return [
    `创建一套（${elements.length}）个全新的（${theme}）节日主题图标。`,
    `参考图1中图标的画风和渲染质感（扁平化+微立体、柔和高光、圆润造型），但不要模仿参考图的配色。`,
    `只参考图标本身的绘制风格，不要参考或复制参考图中的麻将牌底、卡片底板、圆角方块等任何背景容器元素。`,
    `只绘制图标物品本身，不要给图标添加任何底板、卡片、方块、圆角矩形等容器背景。`,
    `每个图标必须使用该物品真实的、多样化的颜色，严禁所有图标使用同一种色调。不同图标之间的主色调必须明显不同。`,
    `每个图标是一个独立的${theme}相关物品或符号，造型简洁可爱，辨识度高。`,
    `采用正面或轻微俯视角度，确保图标在小尺寸下也清晰可辨。`,
    `统一光源方向，带有柔和高光和淡阴影，增加质感。`,
    `每个图标造型各不相同，涵盖该${theme}的多种代表性元素。`,
    `整体色彩丰富多样，每个图标用符合其物品本身特征的颜色，避免全部使用同一色调。`,
    STRICT_NO_STROKE_LINE,
    `图标元素描述如下：`,
    elements.map((e, i) => `${i + 1}. ${e}`).join("\n"),
    `输出要求：`,
    `生成 1 张 1:1 正方形 2K 图，采用 9 宫格版式。`,
    `每个图标之间留有明显间隔，便于切图。`,
    `图标内不能出现任何中文、英文或数字。`,
    `严禁绘制麻将牌、卡片底板、圆角方块等容器元素，图标必须是无背景的独立物品。`,
    `背景为纯净的浅色或透明，便于后续抠图。`,
  ].join("\n");
}

function buildPromptWithSeedRef(theme, elements) {
  const lines = buildBasePrompt(theme, elements).split("\n");
  const idx = lines.findIndex((l) => l.includes("参考图1"));
  const seedNote = `参考图2是本批已经生成的同主题首张图，本图必须与参考图2在画风、笔触、配色饱和度、光影方向、立体感强度、图标体量比例上完全一致，严格对齐为同一批量产出，不允许出现任何风格偏差（特别是任何描边/勾线倾向必须严格匹配——参考图2没有描边，本图也绝不允许出现描边）。`;
  return [...lines.slice(0, idx + 1), seedNote, ...lines.slice(idx + 1)].join("\n");
}

// ---------------- keyword 拆分 (一次出 27 个) ----------------

async function getKeywords() {
  if (!OPENAI_KEY) {
    console.warn("没有 OPENAI_API_KEY, 用兜底关键词");
    return Array.from({ length: TOTAL_ICON_COUNT }, (_, i) => `咖啡店元素${i + 1}`);
  }
  const client = new OpenAI({ apiKey: OPENAI_KEY, ...(OPENAI_BASE ? { baseURL: OPENAI_BASE } : {}) });
  const completion = await client.chat.completions.create({
    model: GEMINI_MODEL,
    temperature: 0.7,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              `你是一位资深主题图标策划师。为「${THEME}」生成 ${TOTAL_ICON_COUNT} 个图标关键词。`,
              `每个 4-12 字，必须强相关于咖啡店，外观描述简短（材质/颜色/形态）。`,
              `${TOTAL_ICON_COUNT} 个元素之间不重复, 涵盖咖啡店常见品类: 饮品/器具/烘焙/食物/家具/装饰/外带/支付/餐具 等多个维度。`,
              `输出 JSON 不要解释，格式: {"elements":["..."]}, 正好 ${TOTAL_ICON_COUNT} 个。`,
            ].join("\n"),
          },
        ],
      },
    ],
  });
  const raw = completion.choices[0]?.message?.content?.trim() || "";
  const cleaned = raw.replace(/^```json\s*|\s*```$/g, "").trim();
  const a = cleaned.indexOf("{"), b = cleaned.lastIndexOf("}");
  const json = a >= 0 && b > a ? cleaned.slice(a, b + 1) : cleaned;
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed.elements) || parsed.elements.length < TOTAL_ICON_COUNT) {
    throw new Error(`关键词不足 (got ${parsed.elements?.length ?? 0})`);
  }
  return parsed.elements.slice(0, TOTAL_ICON_COUNT);
}

// ---------------- davinci api 调用 ----------------

function davinciHeaders() {
  return { Authorization: `Bearer ${DAVINCI_KEY}` };
}

async function readImageBuf(p) {
  await access(p);
  return readFile(p);
}

async function createTask({ prompt, refImagePaths, label }) {
  const fd = new FormData();
  for (const p of refImagePaths) {
    const buf = await readImageBuf(p);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    fd.append("images", new Blob([ab], { type: "image/png" }), path.basename(p));
  }
  fd.set(
    "metadata",
    JSON.stringify({
      asset_id: "nano-pro",
      prompt,
      aspect_ratio: "1:1",
      resolution: "2K",
    }),
  );

  console.log(`[${label}] 提交任务 (refs=${refImagePaths.length})…`);
  const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, {
    method: "POST",
    body: fd,
    headers: davinciHeaders(),
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`[${label}] 提交失败 (${res.status}): ${txt.slice(0, 200)}`);
  }
  const d = await res.json();
  const taskId = d.task_id || d.task_ids?.[0];
  if (!taskId) throw new Error(`[${label}] 没拿到 task_id`);
  console.log(`[${label}] task_id = ${taskId}`);
  return taskId;
}

async function pollTask(taskId, label, timeoutMs = 360000) {
  const start = Date.now();
  let lastStatus = "";
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 3000));
    const res = await fetch(`${IMAGE_SERVICE}/api/tasks/${taskId}`, {
      headers: davinciHeaders(),
      cache: "no-store",
    });
    if (!res.ok) continue;
    const d = await res.json();
    if (d.status !== lastStatus) {
      console.log(`[${label}] status=${d.status}`);
      lastStatus = d.status;
    }
    if (d.status === "completed") {
      return (d.images ?? [])
        .filter((img) => img.image_role === "OUTPUT")
        .map((img) => img.image_url);
    }
    if (d.status === "failed" || d.status === "error") {
      throw new Error(`[${label}] 失败: ${d.error_message || "unknown"}`);
    }
  }
  throw new Error(`[${label}] 轮询超时`);
}

async function downloadImage(url, savePath) {
  const headers = {};
  if (url.includes(new URL(IMAGE_SERVICE).hostname)) {
    Object.assign(headers, davinciHeaders());
  }
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`下载失败 ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(savePath, buf);
  return savePath;
}

async function generateOne({ prompt, refImagePaths, savePath, label }) {
  const taskId = await createTask({ prompt, refImagePaths, label });
  const urls = await pollTask(taskId, label);
  if (!urls.length) throw new Error(`[${label}] 没返回图`);
  await downloadImage(urls[0], savePath);
  console.log(`[${label}] ✓ 保存到 ${savePath}`);
  return savePath;
}

// ---------------- 主流程 ----------------

async function main() {
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = path.join(OUT_BASE, `${ts}-v2`);
  await mkdir(outDir, { recursive: true });
  console.log(`输出目录: ${outDir}`);

  console.log("\n— 拆 27 关键词…");
  const elementsAll = await getKeywords();
  console.log("关键词全集:");
  elementsAll.forEach((el, i) => console.log(`  ${String(i + 1).padStart(2, " ")}. ${el}`));

  const batches = Array.from({ length: BATCH_COUNT }, (_, i) =>
    elementsAll.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE),
  );

  // 写 prompt + elements 落盘, 方便回看
  await writeFile(
    path.join(outDir, "_meta.txt"),
    [
      `theme: ${THEME}`,
      `total_icons: ${TOTAL_ICON_COUNT}, batch_size: ${BATCH_SIZE}, batch_count: ${BATCH_COUNT}`,
      "",
      ...batches.map((b, i) => `batch ${i + 1}: ${b.join(", ")}`),
      "",
      "=== old prompt (per-batch, single ref) — using batch 1 as example ===",
      buildBasePrompt(THEME, batches[0]),
      "",
      "=== new prompt (seed-locked, used for batch 2/3) — using batch 2 as example ===",
      buildPromptWithSeedRef(THEME, batches[1]),
    ].join("\n"),
    "utf8",
  );

  // ---------- OLD workflow ----------
  console.log("\n— OLD workflow: 3 张 sheet 并行 (各自独立, 仅 style1.png ref)…");
  const oldPromises = batches.map((els, i) =>
    generateOne({
      prompt: buildBasePrompt(THEME, els),
      refImagePaths: [REF_PATH],
      savePath: path.join(outDir, `OLD_batch${i + 1}.png`),
      label: `OLD_batch${i + 1}`,
    }).catch((e) => {
      console.error(`OLD_batch${i + 1} 出错:`, e.message);
      return null;
    }),
  );
  const oldResults = await Promise.all(oldPromises);

  // ---------- NEW workflow ----------
  console.log("\n— NEW workflow: 先生第 1 张 sheet 作种子 (基础 prompt + style1.png ref)…");
  let seedPath = null;
  try {
    seedPath = await generateOne({
      prompt: buildBasePrompt(THEME, batches[0]),
      refImagePaths: [REF_PATH],
      savePath: path.join(outDir, `NEW_batch1_seed.png`),
      label: `NEW_seed`,
    });
  } catch (e) {
    console.error("NEW seed 失败, 跳过 followups:", e.message);
  }

  let newFollowups = [];
  if (seedPath) {
    console.log("\n— NEW workflow: batch 2/3 并行 (种子图 + style1.png 双 ref + 锁风格 prompt)…");
    const newPromises = [1, 2].map((batchIdx) =>
      generateOne({
        prompt: buildPromptWithSeedRef(THEME, batches[batchIdx]),
        refImagePaths: [REF_PATH, seedPath],
        savePath: path.join(outDir, `NEW_batch${batchIdx + 1}.png`),
        label: `NEW_batch${batchIdx + 1}`,
      }).catch((e) => {
        console.error(`NEW_batch${batchIdx + 1} 出错:`, e.message);
        return null;
      }),
    );
    newFollowups = await Promise.all(newPromises);
  }

  // ---------- summary ----------
  console.log("\n— 完成. 产出:");
  console.log("  OLD:");
  oldResults.forEach((p, i) => console.log(`    batch${i + 1}: ${p ?? "❌ failed"}`));
  console.log("  NEW:");
  console.log(`    batch1 (seed): ${seedPath ?? "❌ failed"}`);
  newFollowups.forEach((p, i) => console.log(`    batch${i + 2}: ${p ?? "❌ failed"}`));
  console.log(`\n输出目录: ${outDir}`);
}

main().catch((e) => {
  console.error("脚本异常:", e);
  process.exit(1);
});
