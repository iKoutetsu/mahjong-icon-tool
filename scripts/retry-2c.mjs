import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const envText = fs.readFileSync(path.join(ROOT, ".env"), "utf-8");
const envVal = (k) => envText.match(new RegExp("^" + k + "=(.+)$", "m"))?.[1].trim();
const API_KEY = envVal("DAVINCI_API_KEY");
const BASE = "https://davinci.lexinshengwen.com";

const BASE_PROMPT = [
  `1.将图1改成（万圣节）主题，背景ui保持图2不变，生成3版。`,
  `2.设计区域包括：a.顶部两角（基本对称，一般可以用平铺的叶子，花等简单重复的元素），b.logo周围（紧凑横向构图），c.顶部两侧的小吊坠（设计简单，左右完全对称），c.底部两侧(位置较低，元素不遮挡按钮，左右不对称）d.空中飞舞着小的小元素（例如小花瓣，小叶子等小元素）。e.第一个按钮的左上角有小装饰。`,
  `3.新增元素不能包含文字，不能有发光效果，不能有过于恐怖血腥的元素。`,
].join("\n");

const PROMPT = BASE_PROMPT + `

【画面细节·秋日丰收风】
配色：暖橙 45%、深棕 25%、金黄 20%、苔藓绿 10%。温暖丰收感，少哥特、多乡村秋日氛围。
每一版都包含以下元素，三版的元素布局和数量要有差异：
· LOGO 周围：丰收的玉米穗串、稻草人头部（不要可怕的脸）、橙色南瓜
· 顶部两角：左侧枯藤干树枝、右上角悬挂的玉米串
· 底部两侧：装满南瓜的小推车、稻草捆、撒落的玉米
· 左右吊坠：对称的金黄玉米棒
· 按钮左上角：枫叶剪影
· 飘落粒子：橙红枫叶、金黄麦穗、棕色小种子，上密下疏`;

const OUT_DIR = path.join(ROOT, "out", "halloween-round2", "2C-detail-harvest");
fs.mkdirSync(OUT_DIR, { recursive: true });

console.log("等 50 秒让 429 限制过期…");
await new Promise((r) => setTimeout(r, 50000));

const fd = new FormData();
fd.append("images", new Blob([fs.readFileSync(path.join(ROOT, "public/festival-home-refs/ref-05.png"))], { type: "image/png" }), "ref1.png");
fd.append("images", new Blob([fs.readFileSync(path.join(ROOT, "public/festival-home-refs/ref-06.png"))], { type: "image/png" }), "ref2.png");
fd.set("metadata", JSON.stringify({ asset_id: "nano-pro", prompt: PROMPT, aspect_ratio: "3:2", resolution: "2K" }));
fd.set("is_batch", "false");

console.log("提交…");
const r = await fetch(`${BASE}/api/create-task`, { method: "POST", headers: { Authorization: `Bearer ${API_KEY}` }, body: fd });
if (!r.ok) { console.error("提交失败:", r.status, await r.text()); process.exit(1); }
const d = await r.json();
const tid = d.task_id || d.task_ids?.[0];
console.log("task =", tid);

while (true) {
  await new Promise((s) => setTimeout(s, 5000));
  const sr = await fetch(`${BASE}/api/tasks/${tid}/status`, { headers: { Authorization: `Bearer ${API_KEY}` } });
  const sd = await sr.json();
  console.log("status:", sd.status, "is_final:", sd.is_final);
  if (sd.is_final) break;
}

const tr = await fetch(`${BASE}/api/tasks/${tid}`, { headers: { Authorization: `Bearer ${API_KEY}` } });
const td = await tr.json();
const out = (td.images || []).find((i) => i.image_role === "OUTPUT");
const dl = await fetch(out.image_url);
const buf = Buffer.from(await dl.arrayBuffer());
fs.writeFileSync(path.join(OUT_DIR, `${tid}_1.png`), buf);
fs.writeFileSync(path.join(OUT_DIR, "prompt.txt"), PROMPT, "utf-8");
console.log("✓ 保存到", path.join(OUT_DIR, `${tid}_1.png`));
