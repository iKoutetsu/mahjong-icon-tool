import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/halloween-final";
const COMBOS = [
  { name: "1-base-only",    label: "测试组1·仅固定提示词" },
  { name: "2-three-panels", label: "Round3·固定+3面板详细描述" },
];

const CELL_W = 1800, PAD = 32, TITLE_H = 80;

const cells = await Promise.all(COMBOS.map(async (c) => {
  const dir = path.join(OUT_DIR, c.name);
  const png = fs.readdirSync(dir).find((f) => f.endsWith(".png"));
  const m = await sharp(path.join(dir, png)).metadata();
  const newH = Math.round((m.height * CELL_W) / m.width);
  const buf = await sharp(path.join(dir, png)).resize(CELL_W, newH).png().toBuffer();
  return { ...c, buf, h: newH };
}));

const totalW = CELL_W + PAD * 2;
const totalH = (TITLE_H + cells[0].h + TITLE_H + cells[1].h) + PAD * 3;

const titleSvg = (text) => `<svg width="${CELL_W}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${CELL_W}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${CELL_W/2}" y="${TITLE_H/2 + 12}" font-family="Microsoft YaHei,Arial,sans-serif" font-size="36" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const compose = [];
let y = PAD;
compose.push({ input: Buffer.from(titleSvg(cells[0].label), "utf-8"), left: PAD, top: y });
y += TITLE_H;
compose.push({ input: cells[0].buf, left: PAD, top: y });
y += cells[0].h + PAD;
compose.push({ input: Buffer.from(titleSvg(cells[1].label), "utf-8"), left: PAD, top: y });
y += TITLE_H;
compose.push({ input: cells[1].buf, left: PAD, top: y });

await sharp({ create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } } })
  .composite(compose).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ ${path.join(OUT_DIR, "compare.png")} (${totalW}x${totalH})`);
