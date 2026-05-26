// 4 张万圣节 round2 对比图 (2×2 网格)
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/halloween-round2";
const COMBOS = [
  { name: "1-base-only",       label: "组1·仅固定提示词" },
  { name: "2A-detail-classic", label: "组2A·经典万圣节 (南瓜+蝙蝠+蜘蛛网)" },
  { name: "2B-detail-magic",   label: "组2B·神秘魔法 (扫帚+月牙+魔药)" },
  { name: "2C-detail-harvest", label: "组2C·秋日丰收 (南瓜车+稻草人+玉米)" },
];

const CELL_W = 1300, PAD = 24, TITLE_H = 64;

const cells = await Promise.all(COMBOS.map(async (c) => {
  const dir = path.join(OUT_DIR, c.name);
  const png = fs.readdirSync(dir).find((f) => f.endsWith(".png"));
  if (!png) throw new Error(`${c.name} 没找到 png`);
  const m = await sharp(path.join(dir, png)).metadata();
  const newH = Math.round((m.height * CELL_W) / m.width);
  const buf = await sharp(path.join(dir, png)).resize(CELL_W, newH).png().toBuffer();
  return { ...c, buf, h: newH };
}));

const row1H = Math.max(cells[0].h, cells[1].h);
const row2H = Math.max(cells[2].h, cells[3].h);
const totalW = CELL_W * 2 + PAD * 3;
const totalH = TITLE_H * 2 + row1H + row2H + PAD * 4;

const titleSvg = (text, w) => `<svg width="${w}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${w}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${w/2}" y="${TITLE_H/2 + 9}" font-family="Microsoft YaHei,Arial,sans-serif" font-size="26" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const compose = [];
let y = PAD;
compose.push({ input: Buffer.from(titleSvg(cells[0].label, CELL_W), "utf-8"), left: PAD, top: y });
compose.push({ input: Buffer.from(titleSvg(cells[1].label, CELL_W), "utf-8"), left: PAD * 2 + CELL_W, top: y });
y += TITLE_H + PAD;
compose.push({ input: cells[0].buf, left: PAD, top: y });
compose.push({ input: cells[1].buf, left: PAD * 2 + CELL_W, top: y });
y += row1H + PAD;
compose.push({ input: Buffer.from(titleSvg(cells[2].label, CELL_W), "utf-8"), left: PAD, top: y });
compose.push({ input: Buffer.from(titleSvg(cells[3].label, CELL_W), "utf-8"), left: PAD * 2 + CELL_W, top: y });
y += TITLE_H + PAD;
compose.push({ input: cells[2].buf, left: PAD, top: y });
compose.push({ input: cells[3].buf, left: PAD * 2 + CELL_W, top: y });

await sharp({ create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } } })
  .composite(compose).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ ${path.join(OUT_DIR, "compare.png")} (${totalW}x${totalH})`);
