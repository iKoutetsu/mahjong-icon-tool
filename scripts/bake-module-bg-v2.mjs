// scripts/bake-module-bg-v2.mjs
// ----------------------------------------------------------------------------
// 重新合成 module-bg.png — 修正 outer AA 污染问题
//
// 旧 bake 把 frame-wood 任何 alpha>0 的像素都当作"框内", 给压上 paper, 导致 outer AA
// 边缘的 alpha 被强制 255 + RGB 被 paper 米色染了, 出现"切边"和"角落半透明米黄色".
//
// 这版按用户拍板的方向 1 修复:
//   - 用 flood-fill 从源图边界出发, 标出 outside 区域 (frame-wood.alpha == 0 且与外部相连)
//   - 进一步用"邻居含 outside"判断哪些 AA 像素属于"外圈 AA" → 这些保留 frame-wood 原值
//     (alpha + RGB 都不动, paper 不透过来)
//   - 其他位置:
//       a) frame-wood.alpha == 255 (实木): 输出 frame-wood RGB, A=255
//       b) frame-wood.alpha == 0 && 不在 outside (paper 内区): 铺 paper-base + 50% texture, A=255
//       c) inner AA: 走 frame-wood OVER paper 合成, A=255 (内圈过渡仍然 smooth)
//
// 用法: node scripts/bake-module-bg-v2.mjs
// ----------------------------------------------------------------------------

import sharp from "sharp";
import path from "node:path";

const SIZE = 400;
const ROOT = process.cwd();
const FRAME_PATH = path.join(ROOT, "public/skin/frame-wood.png");
const PAPER_PATH = path.join(ROOT, "public/skin/paper-base.png");
const TEXTURE_PATH = path.join(ROOT, "public/skin/paper-texture.png");
const OUT_PATH = path.join(ROOT, "public/skin/module-bg.png");

const SOLID_WOOD_ALPHA = 250; // alpha >= 此阈值视为"实木墙", BFS 不可穿越

async function loadRGBA(filePath, w, h) {
  const { data, info } = await sharp(filePath)
    .resize(w, h, { kernel: "lanczos3" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, info };
}

function buildOutsideMask(frame, W, H) {
  const outside = new Uint8Array(W * H);
  const stack = [];

  const seed = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (outside[i]) return;
    if (frame[i * 4 + 3] > 0) return;
    outside[i] = 1;
    stack.push(i);
  };

  for (let x = 0; x < W; x++) { seed(x, 0); seed(x, H - 1); }
  for (let y = 0; y < H; y++) { seed(0, y); seed(W - 1, y); }

  while (stack.length) {
    const i = stack.pop();
    const x = i % W;
    const y = (i - x) / W;
    seed(x - 1, y); seed(x + 1, y);
    seed(x, y - 1); seed(x, y + 1);
  }

  return outside;
}

// 从 outside 区域 BFS, 只穿越 alpha < SOLID_WOOD_ALPHA 的像素 (实木是墙).
// 命中的 AA 像素 (alpha 1..249) 都属于"外圈 AA", 应保留 frame-wood 原值.
function buildOuterAAMask(frame, outside, W, H) {
  const outerAA = new Uint8Array(W * H);
  const visited = new Uint8Array(W * H);
  const stack = [];

  for (let i = 0; i < W * H; i++) {
    if (outside[i]) {
      visited[i] = 1;
      stack.push(i);
    }
  }

  const tryPush = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (visited[i]) return;
    const a = frame[i * 4 + 3];
    if (a >= SOLID_WOOD_ALPHA) return;
    visited[i] = 1;
    if (a > 0 && a < SOLID_WOOD_ALPHA) outerAA[i] = 1;
    stack.push(i);
  };

  while (stack.length) {
    const i = stack.pop();
    const x = i % W;
    const y = (i - x) / W;
    tryPush(x - 1, y); tryPush(x + 1, y);
    tryPush(x, y - 1); tryPush(x, y + 1);
  }

  return outerAA;
}

async function main() {
  console.log("Loading layers (resize paper-base/texture to 400×400)…");
  const frame = await loadRGBA(FRAME_PATH, SIZE, SIZE);
  const paper = await loadRGBA(PAPER_PATH, SIZE, SIZE);
  const texture = await loadRGBA(TEXTURE_PATH, SIZE, SIZE);

  const W = SIZE, H = SIZE;
  const fb = frame.data;
  const pb = paper.data;
  const tb = texture.data;

  console.log("Building outside mask (flood-fill from border)…");
  const outside = buildOutsideMask(fb, W, H);

  console.log(`Building outer-AA mask (BFS through alpha<${SOLID_WOOD_ALPHA})…`);
  const outerAA = buildOuterAAMask(fb, outside, W, H);

  let countOutside = 0, countOuterAA = 0, countInnerAA = 0, countSolidWood = 0, countPaper = 0;

  console.log("Compositing…");
  const out = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const i4 = i * 4;
      const fa = fb[i4 + 3];

      if (outside[i]) {
        out[i4 + 0] = 0;
        out[i4 + 1] = 0;
        out[i4 + 2] = 0;
        out[i4 + 3] = 0;
        countOutside++;
        continue;
      }

      if (outerAA[i]) {
        out[i4 + 0] = fb[i4 + 0];
        out[i4 + 1] = fb[i4 + 1];
        out[i4 + 2] = fb[i4 + 2];
        out[i4 + 3] = fa;
        countOuterAA++;
        continue;
      }

      const baseR = pb[i4 + 0];
      const baseG = pb[i4 + 1];
      const baseB = pb[i4 + 2];
      const ta = (tb[i4 + 3] / 255) * 0.5;
      const tR = tb[i4 + 0];
      const tG = tb[i4 + 1];
      const tB = tb[i4 + 2];
      const compR = baseR * (1 - ta) + tR * ta;
      const compG = baseG * (1 - ta) + tG * ta;
      const compB = baseB * (1 - ta) + tB * ta;

      if (fa === 0) {
        out[i4 + 0] = Math.round(compR);
        out[i4 + 1] = Math.round(compG);
        out[i4 + 2] = Math.round(compB);
        out[i4 + 3] = 255;
        countPaper++;
        continue;
      }

      const fr = fb[i4 + 0];
      const fg = fb[i4 + 1];
      const fbb = fb[i4 + 2];
      const fa01 = fa / 255;
      const finalR = compR * (1 - fa01) + fr * fa01;
      const finalG = compG * (1 - fa01) + fg * fa01;
      const finalB = compB * (1 - fa01) + fbb * fa01;

      out[i4 + 0] = Math.round(finalR);
      out[i4 + 1] = Math.round(finalG);
      out[i4 + 2] = Math.round(finalB);
      out[i4 + 3] = 255;
      if (fa >= 250) countSolidWood++;
      else countInnerAA++;
    }
  }

  console.log("Pixel buckets:", {
    outside: countOutside,
    outerAA: countOuterAA,
    innerAA: countInnerAA,
    solidWood: countSolidWood,
    paper: countPaper,
    total: W * H,
  });

  await sharp(out, { raw: { width: W, height: H, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(OUT_PATH);

  console.log(`✓ wrote ${OUT_PATH}`);
}

main().catch((e) => {
  console.error("bake failed:", e);
  process.exit(1);
});
