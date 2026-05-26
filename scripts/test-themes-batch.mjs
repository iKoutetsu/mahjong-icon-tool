// 3 主题对比批次: 圣诞节 / 2026 世界杯 / 茶道
// 每个主题跑 2 个 task: 测试组1 (仅固定 prompt) + Round 3 (固定+3 面板详细)
// 共 6 个 task. 全 nano-pro / 2K / ref-05 + ref-06 垫图.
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

function buildBasePrompt(theme) {
  return [
    `1.将图1改成（${theme}）主题，背景ui保持图2不变，生成3版。`,
    `2.设计区域包括：a.顶部两角（基本对称，一般可以用平铺的叶子，花等简单重复的元素），b.logo周围（紧凑横向构图），c.顶部两侧的小吊坠（设计简单，左右完全对称），c.底部两侧(位置较低，元素不遮挡按钮，左右不对称）d.空中飞舞着小的小元素（例如小花瓣，小叶子等小元素）。e.第一个按钮的左上角有小装饰。`,
    `3.新增元素不能包含文字，不能有发光效果，不能有过于恐怖血腥的元素。`,
  ].join("\n");
}

const COMMON_PANEL_HEADER = `

【三个面板分别用不同的{THEME}风格变体】
共同基调：可爱卡通 3D 厚涂，圆润不锋利，左亮右暗，**不要遮挡 Vita MAHJONG 标志的文字本体和 Level/Journey 按钮的轮廓**。
三个面板必须明显不同，便于设计师对比挑选。`;

const THEMES = {
  "圣诞节": `

【第 1 面板（左）·经典圣诞风】
配色：圣诞红 60%、纯白 25%、松绿 10%、金黄点缀 5%。
- LOGO 周围：装饰的圣诞树、戴帽圣诞老人、铃铛
- 顶部两角：左侧松枝花环，右上角飘落的雪花
- 底部两侧：礼物盒堆、雪人、雪堆
- 左右吊坠：对称的红色铃铛
- 按钮左上角：单只槲寄生剪影
- 飘落粒子：白色雪花、金色小星、红色丝带

【第 2 面板（中）·北欧极光风】
配色：极光蓝 45%、银白 30%、墨绿 15%、月光紫 10%。
- LOGO 周围：奔跑的驯鹿、银色雪花、极光带
- 顶部两角：左侧雪杉枝，右上角极光弧线
- 底部两侧：木屋剪影、雪堆、冰柱
- 左右吊坠：对称的银色雪花
- 按钮左上角：小驯鹿剪影
- 飘落粒子：白色雪花、银色星辰、淡蓝光点

【第 3 面板（右）·复古暖炉风】
配色：暖红 50%、奶油白 25%、深棕 15%、烛火金 10%。
- LOGO 周围：长袜、姜饼人、暖色蜡烛
- 顶部两角：左侧松枝，右上角悬挂的彩球串
- 底部两侧：壁炉边的礼物、橙色光晕（注意是色调暖，无发光特效）、热可可
- 左右吊坠：对称的红色长袜
- 按钮左上角：小铃铛
- 飘落粒子：暖橙小花、红色小铃铛、金色火星`,

  "2026世界杯": `

【第 1 面板（左）·绿茵球场风】
配色：草地绿 50%、白色 25%、黑色足球纹 15%、亮黄点缀 10%。
- LOGO 周围：黑白足球、欢呼的小人、草地条纹
- 顶部两角：左侧球网角落，右上角飘扬的小旗（无任何文字）
- 底部两侧：小型足球堆、记分牌（不要任何文字数字）、草皮
- 左右吊坠：对称的小足球
- 按钮左上角：足球剪影
- 飘落粒子：白色小花瓣、绿色小草、亮黄星

【第 2 面板（中）·球迷狂欢风】
配色：彩虹色系——红 30%、蓝 25%、黄 20%、绿 15%、紫 10%。
- LOGO 周围：飘扬的彩色横幅、五颜六色气球、欢呼小人
- 顶部两角：左侧彩色喷漆斑点，右上角彩带（不要任何文字）
- 底部两侧：彩色气球堆、彩纸碎片、欢呼小人剪影
- 左右吊坠：对称的彩色铃铛
- 按钮左上角：小哨子
- 飘落粒子：彩色纸屑、星星、小气球

【第 3 面板（右）·荣耀奖杯风】
配色：金黄 50%、深红 25%、奶白 15%、绿色月桂 10%。
- LOGO 周围：金色奖杯、月桂枝、勋章（不要任何文字）
- 顶部两角：左侧月桂叶花环，右上角金色丝带
- 底部两侧：奖杯堆、金色奖牌（不要文字）、奖台
- 左右吊坠：对称的金色徽章
- 按钮左上角：小奖牌
- 飘落粒子：金色亮粉、月桂叶、红色绸带`,

  "茶道": `

【第 1 面板（左）·日式抹茶道】
配色：抹茶绿 50%、米白 25%、樱花粉 15%、深棕 10%。
- LOGO 周围：抹茶碗、竹制茶筅、樱花枝
- 顶部两角：左侧樱花，右上角竹叶
- 底部两侧：榻榻米席、和果子点心、茶炉
- 左右吊坠：对称的小竹筒
- 按钮左上角：单片樱花
- 飘落粒子：粉色樱花瓣、绿色茶叶、白色烟雾点

【第 2 面板（中）·中式功夫茶】
配色：紫砂红 45%、墨黑 25%、青瓷绿 20%、金色 10%。
- LOGO 周围：紫砂壶、小品茗杯、山水画卷（无文字）
- 顶部两角：左侧水墨竹枝，右上角悬挂的中国结
- 底部两侧：茶盘、紫砂壶、茶罐、青瓷碗
- 左右吊坠：对称的小品茗杯
- 按钮左上角：小茶叶剪影
- 飘落粒子：墨色小竹叶、金色小印章（无文字）、青色茶汤水滴

【第 3 面板（右）·英式下午茶】
配色：玫瑰粉 40%、奶白 25%、复古蓝 20%、金边 15%。
- LOGO 周围：精致瓷杯、玫瑰花束、银勺
- 顶部两角：左侧蕾丝花边，右上角飘带
- 底部两侧：三层点心架、小蛋糕、司康饼、果酱罐
- 左右吊坠：对称的小瓷杯
- 按钮左上角：小玫瑰
- 飘落粒子：粉色玫瑰花瓣、糖霜小颗粒、金色亮点`,
};

const REFS = {
  img1: path.join(ROOT, "public/festival-home-refs/ref-05.png"),
  img2: path.join(ROOT, "public/festival-home-refs/ref-06.png"),
};

const COMBOS = [];
for (const [theme, detail] of Object.entries(THEMES)) {
  const base = buildBasePrompt(theme);
  const header = COMMON_PANEL_HEADER.replace("{THEME}", theme);
  COMBOS.push({ name: `${theme}-base`, theme, mode: "测试组1·仅固定", prompt: base });
  COMBOS.push({ name: `${theme}-detail`, theme, mode: "Round3·固定+3面板", prompt: base + header + detail });
}

const OUT_DIR = path.join(ROOT, "out", "themes-batch");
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
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`提交失败 ${res.status}: ${t.slice(0, 200)}`);
  }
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

async function downloadOutput(taskId, comboName, prompt) {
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
  fs.writeFileSync(path.join(subDir, "prompt.txt"), prompt, "utf-8");
  return files;
}

console.log(`3 主题对比: ${COMBOS.length} 个 task`);
console.log(`输出: ${OUT_DIR}\n`);

const submitted = [];
for (let i = 0; i < COMBOS.length; i++) {
  const c = COMBOS[i];
  process.stdout.write(`[${c.name}] ${c.mode} ... `);
  try {
    const tid = await submitTask(c);
    console.log(`✓ task=${tid}`);
    submitted.push({ ...c, taskId: tid });
  } catch (err) {
    console.log(`✗ ${err.message}`);
    if (err.message.includes("429")) {
      console.log(`   等 60 秒重试…`);
      await new Promise((r) => setTimeout(r, 60000));
      try {
        const tid = await submitTask(c);
        console.log(`   重试 ✓ task=${tid}`);
        submitted.push({ ...c, taskId: tid });
      } catch (err2) {
        console.log(`   重试 ✗ ${err2.message}`);
        submitted.push({ ...c, error: err2.message });
      }
    } else {
      submitted.push({ ...c, error: err.message });
    }
  }
  // 串行提交间隔 (避 429)
  if (i < COMBOS.length - 1) await new Promise((r) => setTimeout(r, 8000));
}

console.log("\n── 等待结果 (并发轮询) ──");
const results = await Promise.all(submitted.map(async (s) => {
  if (s.error) return s;
  try {
    const d = await pollTask(s.taskId);
    const files = await downloadOutput(s.taskId, s.name, s.prompt);
    return { ...s, status: d.status, files };
  } catch (err) {
    return { ...s, error: err.message };
  }
}));

console.log("\n=== 结果 ===");
for (const r of results) {
  if (r.error) console.log(`✗ [${r.name}] ${r.error}`);
  else console.log(`✓ [${r.name}] ${r.status}, ${r.files.length} 张 → out/themes-batch/${r.name}/`);
}
