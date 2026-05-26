// 把 4 张万圣节实验结果拼成 2×2 对比图
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/halloween-test";
const COMBOS = [
  { name: "1-nanopro-planA",  label: "nano-pro × 方案 A (3 拼+UI)" },
  { name: "2-nanopro-planC",  label: "nano-pro × 方案 C (圣帕+情人)" },
  { name: "3-gptimage-planA", label: "gpt-image × 方案 A (3 拼+UI)" },
  { name: "4-gptimage-planC", label: "gpt-image × 方案 C (圣帕+情人)" },
];

const CELL_W = 1200;     // 每格宽
const PAD = 24;
const TITLE_H = 60;

// 加载 + resize 每张图到 CELL_W 宽
const cells = await Promise.all(COMBOS.map(async (c) => {
  const dir = path.join(OUT_DIR, c.name);
  const png = fs.readdirSync(dir).find(f => f.endsWith(".png"));
  if (!png) throw new Error(`${c.name} 没找到 png`);
  const inputPath = path.join(dir, png);
  const meta = await sharp(inputPath).metadata();
  const newH = Math.round((meta.height * CELL_W) / meta.width);
  const buf = await sharp(inputPath).resize(CELL_W, newH).png().toBuffer();
  return { ...c, buf, h: newH };
}));

// 同一行格子高度统一 (取该行最大)
const row1H = Math.max(cells[0].h, cells[1].h);
const row2H = Math.max(cells[2].h, cells[3].h);
const totalW = CELL_W * 2 + PAD * 3;
const totalH = TITLE_H * 2 + row1H + row2H + PAD * 4;

// 用 SVG 加文字标题
const titleSvg = (text, w) => `<svg width="${w}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${w}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${w/2}" y="${TITLE_H/2 + 8}" font-family="Arial,Microsoft YaHei,sans-serif" font-size="24" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const compose = [];
let y = PAD;
// row 1
compose.push({ input: Buffer.from(titleSvg(cells[0].label, CELL_W), "utf-8"), left: PAD, top: y });
compose.push({ input: Buffer.from(titleSvg(cells[1].label, CELL_W), "utf-8"), left: PAD * 2 + CELL_W, top: y });
y += TITLE_H + PAD;
compose.push({ input: cells[0].buf, left: PAD, top: y });
compose.push({ input: cells[1].buf, left: PAD * 2 + CELL_W, top: y });
y += row1H + PAD;
// row 2
compose.push({ input: Buffer.from(titleSvg(cells[2].label, CELL_W), "utf-8"), left: PAD, top: y });
compose.push({ input: Buffer.from(titleSvg(cells[3].label, CELL_W), "utf-8"), left: PAD * 2 + CELL_W, top: y });
y += TITLE_H + PAD;
compose.push({ input: cells[2].buf, left: PAD, top: y });
compose.push({ input: cells[3].buf, left: PAD * 2 + CELL_W, top: y });

await sharp({
  create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } }
}).composite(compose).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ 输出: ${path.join(OUT_DIR, "compare.png")}  (${totalW}x${totalH})`);
