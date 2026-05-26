// Round 4 vs Round 5 对比: 看同 prompt 两次输出的稳定性
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

const ROWS = [
  { label: "组 A · 仅固定提示词", combo: "A-base-only" },
  { label: "组 B · 固定 + 三面板差异化", combo: "B-3panels-diff" },
];

const W = 1500, PAD = 24, TITLE_H = 64;

const cells = [];
for (const row of ROWS) {
  for (const rd of ["round4", "round5"]) {
    const dir = `out/halloween-${rd}/${row.combo}`;
    const png = fs.readdirSync(dir).find((f) => f.endsWith(".png"));
    const m = await sharp(path.join(dir, png)).metadata();
    const newH = Math.round((m.height * W) / m.width);
    const buf = await sharp(path.join(dir, png)).resize(W, newH).png().toBuffer();
    cells.push({ label: `${row.label} — ${rd}`, buf, h: newH });
  }
}

const row1H = Math.max(cells[0].h, cells[1].h);
const row2H = Math.max(cells[2].h, cells[3].h);
const totalW = W * 2 + PAD * 3;
const totalH = TITLE_H * 2 + row1H + row2H + PAD * 4;

const titleSvg = (text, w) => `<svg width="${w}" height="${TITLE_H}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${w}" height="${TITLE_H}" fill="#1f2937"/>
  <text x="${w/2}" y="${TITLE_H/2 + 9}" font-family="Microsoft YaHei,Arial,sans-serif" font-size="24" font-weight="bold" fill="white" text-anchor="middle">${text}</text>
</svg>`;

const composite = [];
let y = PAD;
composite.push({ input: Buffer.from(titleSvg(cells[0].label, W), "utf-8"), left: PAD, top: y });
composite.push({ input: Buffer.from(titleSvg(cells[1].label, W), "utf-8"), left: PAD * 2 + W, top: y });
y += TITLE_H + PAD;
composite.push({ input: cells[0].buf, left: PAD, top: y });
composite.push({ input: cells[1].buf, left: PAD * 2 + W, top: y });
y += row1H + PAD;
composite.push({ input: Buffer.from(titleSvg(cells[2].label, W), "utf-8"), left: PAD, top: y });
composite.push({ input: Buffer.from(titleSvg(cells[3].label, W), "utf-8"), left: PAD * 2 + W, top: y });
y += TITLE_H + PAD;
composite.push({ input: cells[2].buf, left: PAD, top: y });
composite.push({ input: cells[3].buf, left: PAD * 2 + W, top: y });

await sharp({ create: { width: totalW, height: totalH, channels: 3, background: { r: 30, g: 41, b: 59 } } })
  .composite(composite).png({ compressionLevel: 9 }).toFile("out/halloween-round5/compare-4vs5.png");

console.log(`✓ out/halloween-round5/compare-4vs5.png (${totalW}x${totalH})`);
