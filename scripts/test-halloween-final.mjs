// 万圣节·最终对比: 测试组 1 vs Round 3
// 共同条件: nano-pro, 2K, 垫图 = ref-05 (3 拼) + ref-06 (UI 底版)
// 差异: prompt 不同
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf-8");
const envVal = (k) => envText.match(new RegExp("^" + k + "=(.+)$", "m"))?.[1].trim();
const API_KEY = envVal("DAVINCI_API_KEY");
const BASE = envVal("LOCAL_IMAGE_BASE_URL") || "https://davinci.lexinshengwen.com";
if (!API_KEY) { console.error("缺少 DAVINCI_API_KEY"); process.exit(1); }

// 固定 prompt — 跟 lib/festival-home-prompts.ts 的 buildFestivalHomePrompt 一致
const BASE_PROMPT = [
  `1.将图1改成（万圣节）主题，背景ui保持图2不变，生成3版。`,
  `2.设计区域包括：a.顶部两角（基本对称，一般可以用平铺的叶子，花等简单重复的元素），b.logo周围（紧凑横向构图），c.顶部两侧的小吊坠（设计简单，左右完全对称），c.底部两侧(位置较低，元素不遮挡按钮，左右不对称）d.空中飞舞着小的小元素（例如小花瓣，小叶子等小元素）。e.第一个按钮的左上角有小装饰。`,
  `3.新增元素不能包含文字，不能有发光效果，不能有过于恐怖血腥的元素。`,
].join("\n");

// 3 面板差异化 prompt (Round 3 模式)
const DETAIL_3_PANELS = `

【三个面板分别用不同的万圣节风格变体】
共同基调：可爱卡通 3D 厚涂，圆润不锋利，左亮右暗，**不要遮挡 Vita MAHJONG 标志的文字本体和 Level/Journey 按钮的轮廓**。
三个面板必须明显不同，便于设计师对比挑选。

【第 1 面板（左）·经典万圣节风】
配色：南瓜橙 50%、深紫 30%、女巫绿 15%、糖果金 5%。
- LOGO 周围：南瓜灯（雕刻笑脸但不发光）、月牙扣女巫帽、圆润胖蝙蝠
- 顶部两角：左侧爬藤南瓜藤蔓，右上角蜘蛛网（无蜘蛛）
- 底部两侧：3-4 个递减大小的南瓜（外侧最大），倾倒的糖果篮
- 左右吊坠：对称的小南瓜
- 按钮左上角：单只蝙蝠翅膀剪影
- 飘落粒子：橙色枫叶、紫色小星、蝙蝠小剪影

【第 2 面板（中）·神秘魔法风】
配色：午夜紫 50%、暗黑蓝 25%、月光银 15%、暖橙烛火 10%。
- LOGO 周围：交叉的女巫扫帚、悬浮的月牙、打开的魔法书
- 顶部两角：左侧悬浮的小药瓶串，右上角悬挂的弯月
- 底部两侧：紫色魔药瓶（颜色紫，无发光效果）、燃烧的南瓜灯笼、小蜡烛
- 左右吊坠：对称的银色月牙挂坠
- 按钮左上角：小魔法星
- 飘落粒子：紫色小星、银色月牙剪影、橙色火星

【第 3 面板（右）·秋日丰收风】
配色：暖橙 45%、深棕 25%、金黄 20%、苔藓绿 10%。
- LOGO 周围：丰收的玉米穗串、稻草人头部（不要可怕的脸）、橙色南瓜
- 顶部两角：左侧枯藤干树枝，右上角悬挂的玉米串
- 底部两侧：装满南瓜的小推车、稻草捆、撒落的玉米
- 左右吊坠：对称的金黄玉米棒
- 按钮左上角：枫叶剪影
- 飘落粒子：橙红枫叶、金黄麦穗、棕色小种子`;

const REFS = {
  img1: path.join(ROOT, "public/festival-home-refs/ref-05.png"),  // 3 拼
  img2: path.join(ROOT, "public/festival-home-refs/ref-06.png"),  // 无装饰 UI 底版
};

const COMBOS = [
  { name: "1-base-only",     label: "测试组1·仅固定提示词",      prompt: BASE_PROMPT },
  { name: "2-three-panels",  label: "Round3·固定+3面板详细描述", prompt: BASE_PROMPT + DETAIL_3_PANELS },
];

const OUT_DIR = path.join(ROOT, "out", "halloween-final");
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

async function pollTask(taskId) {
  while (true) {
    await new Promise((s) => setTimeout(s, 5000));
    const r = await fetch(`${BASE}/api/tasks/${taskId}/status`, { headers: { Authorization: `Bearer ${API_KEY}` } });
    const d = await r.json();
    if (d.is_final) return d;
  }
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
  return files;
}

console.log(`万圣节·最终对比: ${COMBOS.length} 个组合`);
console.log(`垫图: ref-05 (3 拼场景图) + ref-06 (无装饰 UI 底版)`);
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
  await new Promise((r) => setTimeout(r, 2000));
}

console.log("\n── 等待结果 ──");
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
  else console.log(`✓ [${r.name}] ${r.status}, ${r.files.length} 张 → out/halloween-final/${r.name}/`);
}
