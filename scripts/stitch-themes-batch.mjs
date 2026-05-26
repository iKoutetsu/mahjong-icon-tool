// 3 主题 × 2 模式 = 6 张. 排成 3 行 2 列 (主题为行, 模式为列)
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const OUT_DIR = "out/themes-batch";
const ROWS = [
  { theme: "圣诞节",   base: "圣诞节-base",   detail: "圣诞节-detail" },
  { theme: "2026世界杯", base: "2026世界杯-base", detail: "2026世界杯-detail" },
  { theme: "茶道",     base: "茶道-base",     detail: "茶道-detail" },
];

const CELL_W = 1500, PAD = 28, TITLE_H = 70;

async function loadCell(name) {
  const dir = path.join(OUT_DIR, name);
  const png = fs.readdirSync(dir).find((f) => f.endsWith(".png"));
  const m = await sharp(path.join(dir, png)).metadata();
  const newH = Math.round((m.height * CELL_W) / m.width);
  const buf = await sharp(path.join(dir, png)).resize(CELL_W, newH).png().toBuffer();
  return { buf, h: newH };
}

const cells = [];
for (const row of ROWS) {
  const baseCell = await loadCell(row.base);
  const detailCell = await loadCell(row.detail);
  cells.push({ row, baseCell, detailCell, rowH: Math.max(baseCell.h, detailCell.h) });
}

const totalW = CELL_W * 2 + PAD * 3;
const totalH = cells.reduce((s, c) => s + TITLE_H + c.rowH + PAD, PAD);

const titleSvg = (text, w, color = "#1f2937") => `<svg width="${w}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${w}" height="${TITLE_H}" fill="${color}"/>
  <text x="${w/2}" y="${TITLE_H/2 + 11}" font-family="Microsoft YaHei,Arial,sans-serif" font-size="30" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const compose = [];
let y = PAD;
for (const c of cells) {
  compose.push({ input: Buffer.from(titleSvg(`${c.row.theme}·测试组1 (仅固定提示词)`, CELL_W), "utf-8"), left: PAD, top: y });
  compose.push({ input: Buffer.from(titleSvg(`${c.row.theme}·Round3 (固定+3面板详细)`, CELL_W), "utf-8"), left: PAD * 2 + CELL_W, top: y });
  y += TITLE_H;
  compose.push({ input: c.baseCell.buf, left: PAD, top: y });
  compose.push({ input: c.detailCell.buf, left: PAD * 2 + CELL_W, top: y });
  y += c.rowH + PAD;
}

await sharp({ create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } } })
  .composite(compose).png({ compressionLevel: 9 }).toFile(path.join(OUT_DIR, "compare.png"));

console.log(`✓ ${path.join(OUT_DIR, "compare.png")} (${totalW}x${totalH})`);
