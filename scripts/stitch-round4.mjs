// Round 4 对比 (上下 2 张)
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/halloween-round4";
const COMBOS = [
  { name: "A-base-only",    label: "组 A · 仅固定提示词 (主题词 + 6 区域 + 禁忌)" },
  { name: "B-3panels-diff", label: "组 B · 固定 + 三面板差异化 (经典 / 魔法 / 丰收)" },
];

const W = 2200, PAD = 24, TITLE_H = 64;

const cells = await Promise.all(COMBOS.map(async (c) => {
  const dir = path.join(OUT_DIR, c.name);
  const png = fs.readdirSync(dir).find((f) => f.endsWith(".png"));
  const m = await sharp(path.join(dir, png)).metadata();
  const newH = Math.round((m.height * W) / m.width);
  const buf = await sharp(path.join(dir, png)).resize(W, newH).png().toBuffer();
  return { ...c, buf, h: newH };
}));

const totalW = W + PAD * 2;
const totalH = TITLE_H * 2 + cells[0].h + cells[1].h + PAD * 5;

const titleSvg = (text) => `<svg width="${W}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${W}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${W/2}" y="${TITLE_H/2 + 9}" font-family="Microsoft YaHei,Arial,sans-serif" font-size="28" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const composite = [];
let y = PAD;
composite.push({ input: Buffer.from(titleSvg(cells[0].label), "utf-8"), left: PAD, top: y });
y += TITLE_H + PAD;
composite.push({ input: cells[0].buf, left: PAD, top: y });
y += cells[0].h + PAD;
composite.push({ input: Buffer.from(titleSvg(cells[1].label), "utf-8"), left: PAD, top: y });
y += TITLE_H + PAD;
composite.push({ input: cells[1].buf, left: PAD, top: y });

await sharp({ create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } } })
  .composite(composite).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ ${path.join(OUT_DIR, "compare.png")} (${totalW}x${totalH})`);
