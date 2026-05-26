// 第二轮万圣节: 把 2 张图上下拼成对比图
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/halloween-round2";
const COMBOS = [
  { name: "1-baseline-preset",  label: "组 1: 工具预设 prompt (无追加)" },
  { name: "2-with-3-variants",  label: "组 2: 预设 + 3 段 panel 变体描述" },
];

const CELL_W = 2000;
const PAD = 24;
const TITLE_H = 60;

const cells = await Promise.all(COMBOS.map(async (c) => {
  const dir = path.join(OUT_DIR, c.name);
  const png = fs.readdirSync(dir).find(f => f.endsWith(".png"));
  const inputPath = path.join(dir, png);
  const meta = await sharp(inputPath).metadata();
  const newH = Math.round((meta.height * CELL_W) / meta.width);
  const buf = await sharp(inputPath).resize(CELL_W, newH).png().toBuffer();
  return { ...c, buf, h: newH };
}));

const totalW = CELL_W + PAD * 2;
const totalH = cells.reduce((s, c) => s + TITLE_H + c.h + PAD, PAD);

const titleSvg = (text, w) => `<svg width="${w}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${w}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${w/2}" y="${TITLE_H/2 + 8}" font-family="Arial,Microsoft YaHei,sans-serif" font-size="26" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const compose = [];
let y = PAD;
for (const c of cells) {
  compose.push({ input: Buffer.from(titleSvg(c.label, CELL_W), "utf-8"), left: PAD, top: y });
  y += TITLE_H;
  compose.push({ input: c.buf, left: PAD, top: y });
  y += c.h + PAD;
}

await sharp({
  create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } }
}).composite(compose).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ 输出: ${path.join(OUT_DIR, "compare.png")} (${totalW}x${totalH})`);
