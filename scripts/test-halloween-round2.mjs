// 万圣节第 2 轮: 固定提示词 vs 固定+详细 3 段
// 全 nano-pro / 2K / ref-05 + ref-06 垫图.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf-8");
const envVal = (k) => {
  const m = envText.match(new RegExp("^" + k + "=(.+)$", "m"));
  return m ? m[1].trim() : null;
};
const API_KEY = envVal("DAVINCI_API_KEY");
const BASE = envVal("LOCAL_IMAGE_BASE_URL") || "https://davinci.lexinshengwen.com";
if (!API_KEY) { console.error("缺少 DAVINCI_API_KEY"); process.exit(1); }

// 工具固定提示词 (对应 lib/festival-home-prompts.ts 里的 buildFestivalHomePrompt)
function buildBasePrompt(theme) {
  return [
    `1.将图1改成（${theme}）主题，背景ui保持图2不变，生成3版。`,
    `2.设计区域包括：a.顶部两角（基本对称，一般可以用平铺的叶子，花等简单重复的元素），b.logo周围（紧凑横向构图），c.顶部两侧的小吊坠（设计简单，左右完全对称），c.底部两侧(位置较低，元素不遮挡按钮，左右不对称）d.空中飞舞着小的小元素（例如小花瓣，小叶子等小元素）。e.第一个按钮的左上角有小装饰。`,
    `3.新增元素不能包含文字，不能有发光效果，不能有过于恐怖血腥的元素。`,
  ].join("\n");
}

const BASE_PROMPT = buildBasePrompt("万圣节");

// 3 段差异化的详细画面提示词 (在 BASE_PROMPT 之后追加)
const DETAIL_CLASSIC = `

【画面细节·经典万圣节风】
配色：南瓜橙 50%、深紫 30%、女巫绿 15%、糖果金 5%。可爱卡通 3D 厚涂，圆润不锋利。
每一版都包含以下元素，三版的元素布局和数量要有差异：
· LOGO 周围：南瓜灯（雕刻笑脸但不发光）、月牙扣女巫帽、圆润胖蝙蝠
· 顶部两角：左侧爬藤南瓜藤蔓，右上角蜘蛛网（无蜘蛛）
· 底部两侧：3-4 个递减大小的南瓜（外侧最大）、倾倒的糖果篮
· 左右吊坠：对称的小南瓜
· 按钮左上角：单只蝙蝠翅膀剪影
· 飘落粒子：橙色枫叶、紫色小星、蝙蝠小剪影，上密下疏`;

const DETAIL_MAGIC = `

【画面细节·神秘魔法风】
配色：午夜紫 50%、暗黑蓝 25%、月光银 15%、暖橙烛火 10%。神秘魔法感，月光照射的氛围。
每一版都包含以下元素，三版的元素布局和数量要有差异：
· LOGO 周围：交叉的女巫扫帚、悬浮的月牙、打开的魔法书
· 顶部两角：左侧悬浮的小药瓶串、右上角悬挂的弯月
· 底部两侧：紫色魔药瓶（颜色紫，无发光特效）、燃烧的南瓜灯笼、小蜡烛
· 左右吊坠：对称的银色月牙挂坠
· 按钮左上角：小魔法星
· 飘落粒子：紫色小星、银色月牙剪影、橙色火星，上密下疏`;

const DETAIL_HARVEST = `

【画面细节·秋日丰收风】
配色：暖橙 45%、深棕 25%、金黄 20%、苔藓绿 10%。温暖丰收感，少哥特、多乡村秋日氛围。
每一版都包含以下元素，三版的元素布局和数量要有差异：
· LOGO 周围：丰收的玉米穗串、稻草人头部（不要可怕的脸）、橙色南瓜
· 顶部两角：左侧枯藤干树枝、右上角悬挂的玉米串
· 底部两侧：装满南瓜的小推车、稻草捆、撒落的玉米
· 左右吊坠：对称的金黄玉米棒
· 按钮左上角：枫叶剪影
· 飘落粒子：橙红枫叶、金黄麦穗、棕色小种子，上密下疏`;

const REFS = {
  img1: path.join(ROOT, "public/festival-home-refs/ref-05.png"),
  img2: path.join(ROOT, "public/festival-home-refs/ref-06.png"),
};

const COMBOS = [
  { name: "1-base-only",      label: "组1·仅固定提示词",       prompt: BASE_PROMPT },
  { name: "2A-detail-classic", label: "组2A·经典万圣节风",       prompt: BASE_PROMPT + DETAIL_CLASSIC },
  { name: "2B-detail-magic",   label: "组2B·神秘魔法风",         prompt: BASE_PROMPT + DETAIL_MAGIC },
  { name: "2C-detail-harvest", label: "组2C·秋日丰收风",         prompt: BASE_PROMPT + DETAIL_HARVEST },
];

const OUT_DIR = path.join(ROOT, "out", "halloween-round2");
fs.mkdirSync(OUT_DIR, { recursive: true });

async function submitTask(combo) {
  const fd = new FormData();
  fd.append("images", new Blob([fs.readFileSync(REFS.img1)], { type: "image/png" }), "ref1.png");
  fd.append("images", new Blob([fs.readFileSync(REFS.img2)], { type: "image/png" }), "ref2.png");
  fd.set("metadata", JSON.stringify({ asset_id: "nano-pro", prompt: combo.prompt, aspect_ratio: "3:2", resolution: "2K" }));
  fd.set("is_batch", "false");
  const res = await fetch(`${BASE}/api/create-task`, {
    method: "POST", headers: { Authorization: `Bearer ${API_KEY}` }, body: fd,
  });
  if (!res.ok) throw new Error(`提交失败 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = await res.json();
  return d.task_id || d.task_ids?.[0];
}

async function pollTask(taskId, timeoutMs = 600000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await fetch(`${BASE}/api/tasks/${taskId}/status`, { headers: { Authorization: `Bearer ${API_KEY}` } });
    const d = await r.json();
    if (d.is_final) return d;
    await new Promise((s) => setTimeout(s, 5000));
  }
  throw new Error("轮询超时");
}

async function downloadOutput(taskId, comboName) {
  const r = await fetch(`${BASE}/api/tasks/${taskId}`, { headers: { Authorization: `Bearer ${API_KEY}` } });
  const d = await r.json();
  const outs = (d.images || []).filter((img) => img.image_role === "OUTPUT");
  const subDir = path.join(OUT_DIR, comboName);
  fs.mkdirSync(subDir, { recursive: true });
  const files = [];
  for (let i = 0; i < outs.length; i++) {
    const dl = await fetch(outs[i].image_url);
    const buf = Buffer.from(await dl.arrayBuffer());
    const name = `${taskId}_${i + 1}.png`;
    fs.writeFileSync(path.join(subDir, name), buf);
    files.push(name);
  }
  fs.writeFileSync(path.join(subDir, "prompt.txt"), COMBOS.find((c) => c.name === comboName).prompt, "utf-8");
  fs.writeFileSync(path.join(subDir, "meta.json"), JSON.stringify({ taskId, status: d.status, outputs: files }, null, 2));
  return files;
}

console.log(`万圣节·第 2 轮: ${COMBOS.length} 个组合`);
console.log(`输出: ${OUT_DIR}\n`);

const submitted = [];
for (const c of COMBOS) {
  process.stdout.write(`[${c.name}] ${c.label} ... `);
  try {
    const tid = await submitTask(c);
    console.log(`✓ task=${tid}`);
    submitted.push({ ...c, taskId: tid });
  } catch (err) {
    console.log(`✗ ${err.message}`);
    submitted.push({ ...c, error: err.message });
  }
  await new Promise((r) => setTimeout(r, 1500));
}

console.log("\n── 等待结果 (并发轮询) ──");
const results = await Promise.all(submitted.map(async (s) => {
  if (s.error) return s;
  try {
    const d = await pollTask(s.taskId);
    const files = await downloadOutput(s.taskId, s.name);
    return { ...s, status: d.status, files };
  } catch (err) {
    return { ...s, error: err.message };
  }
}));

console.log("\n=== 结果 ===");
for (const r of results) {
  if (r.error) console.log(`✗ [${r.name}] ${r.error}`);
  else console.log(`✓ [${r.name}] ${r.status}, ${r.files.length} 张 → out/halloween-round2/${r.name}/`);
}
