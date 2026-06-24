// 分区1「顶部设计区」全自动流水线 trial
// 裁切 -> 遮盖LOGO -> DaVinci智能抠图 -> 写入主页PSD顶部设计区智能对象 -> 自适配
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { readPsd, writePsdBuffer, initializeCanvas } from "ag-psd";

// 完整 canvas stub (与 src/lib/psd-init.ts 一致, 含 createImageData, 否则 JPEG 图层解码失败导致 PSD 损坏)
initializeCanvas(
  ((width, height) => {
    const data = new Uint8ClampedArray(width * height * 4);
    return {
      width, height,
      getContext: () => {
        const mkImgData = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        return {
          canvas: { width, height },
          createImageData: (w, h) => mkImgData(w, h),
          drawImage: () => {},
          getImageData: (_x, _y, w, h) => mkImgData(w, h),
          putImageData: () => {},
          fillRect: () => {}, clearRect: () => {}, save: () => {}, restore: () => {},
          setTransform: () => {}, createPattern: () => null,
          globalAlpha: 1, globalCompositeOperation: "source-over",
        };
      },
      toBuffer: () => Buffer.from(data.buffer),
    };
  }),
  ((width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height })),
);

// ---- config ----
const SRC = process.argv[2];
const OUTDIR = path.join(process.cwd(), "generated", "zone-top");
const PSD_PATH = "d:/0vita mahjong/节日工具网页/主页.psd";
const TOP_DESIGN_PID = "63619bfb-7621-074b-9355-88eff167800d";
const IMAGE_SERVICE = "https://davinci.lexinshengwen.com";

// 源图 826x1024 上的几何 (读网格得到)
const CROP = { left: 0, top: 0, width: 826, height: 490 };        // 顶部设计区矩形(含logo)
const API_KEY_OVERRIDE = process.argv[3] || null;

async function getApiKey() {
  if (API_KEY_OVERRIDE) return API_KEY_OVERRIDE;
  const env = await readFile(path.join(process.cwd(), ".env"), "utf8");
  const m = env.match(/^DAVINCI_API_KEY=(.+)$/m);
  return m ? m[1].trim() : null;
}

// 检测白色隔离框 (LOGO设计区边框), 返回框"内侧"矩形 (不含白边).
// 盒子: 上/左/右 有亮白边框; 下边无白线(直接灰底), 填充到裁切底即可.
async function detectWhiteBox(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const isWhite = (x, y) => {
    const i = (y * W + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return luma > 225 && sat < 20;
  };
  const x0 = Math.round(W * 0.15), x1 = Math.round(W * 0.85);
  const y0 = Math.round(H * 0.12), y1 = Math.round(H * 0.97);
  const rowCount = new Array(H).fill(0), colCount = new Array(W).fill(0);
  for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) if (isWhite(x, y)) rowCount[y]++;
  for (let x = 0; x < W; x++) for (let y = y0; y < y1; y++) if (isWhite(x, y)) colCount[x]++;
  const rowThr = (x1 - x0) * 0.85; // 上白边: 接近满带宽的白线
  const colThr = (y1 - y0) * 0.55; // 左右白边: 较长的竖白线
  // 上白边 = 第一条满宽白线
  let top = 0;
  for (let y = y0; y < H * 0.55; y++) if (rowCount[y] > rowThr) { top = y; break; }
  // 左/右白边: 聚类高 colCount 的列, 分左右组取内沿
  const leftCols = [], rightCols = [];
  for (let x = 0; x < W; x++) if (colCount[x] > colThr) (x < W / 2 ? leftCols : rightCols).push(x);
  const leftInner = leftCols.length ? Math.max(...leftCols) : Math.round(W * 0.09);
  const rightInner = rightCols.length ? Math.min(...rightCols) : Math.round(W * 0.91);
  const pad = 3;
  return {
    left: leftInner + pad,
    top: top + 4,
    right: rightInner - pad,
    bottom: H, // 下方无白线, 填到裁切底 (overflow无所谓)
    raw: { left: leftInner, top, right: rightInner, bottom: H },
  };
}

// 全图中性像素中位数 = 主导灰底色 (排除亮白边/暗色, 鲁棒)
async function sampleGray(buf) {
  const { data } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rs = [], gs = [], bs = [];
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat < 14 && luma > 150 && luma < 225) { rs.push(r); gs.push(g); bs.push(b); }
  }
  const med = (a) => { a.sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 185; };
  return { r: med(rs), g: med(gs), b: med(bs) };
}

// 连通域擦除: 擦掉 LOGO 及周围装饰(中央, 不碰外缘的前景分量), 保留顶部设计元素(碰外缘/从角落垂入的).
// 不用白框矩形, 避免切到溢出的装饰.
async function eraseLogoCluster(buf, gray) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  const fg = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    fg[i] = (sat > 20 || luma < 150) ? 1 : 0; // 彩色 或 深色 = 前景(装饰/LOGO)
  }
  const margin = 16; // 视为"碰到外缘"(顶/左/右)的边距
  const label = new Int32Array(N).fill(-1);
  const comps = [];
  const stack = [];
  for (let s = 0; s < N; s++) {
    if (!fg[s] || label[s] >= 0) continue;
    const id = comps.length; label[s] = id; stack.length = 0; stack.push(s);
    let count = 0, touch = false, minx = W, maxx = 0, miny = H, maxy = 0;
    while (stack.length) {
      const p = stack.pop(); const x = p % W, y = (p / W) | 0; count++;
      if (y < margin || x < margin || x >= W - margin) touch = true; // 顶/左/右外缘(不含底)
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x > 0 && fg[p - 1] && label[p - 1] < 0) { label[p - 1] = id; stack.push(p - 1); }
      if (x < W - 1 && fg[p + 1] && label[p + 1] < 0) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && fg[p - W] && label[p - W] < 0) { label[p - W] = id; stack.push(p - W); }
      if (y < H - 1 && fg[p + W] && label[p + W] < 0) { label[p + W] = id; stack.push(p + W); }
    }
    comps.push({ id, count, touch, minx, maxx, miny, maxy });
  }
  // 擦除分量 = 不碰外缘 且 足够大 (中央 LOGO 簇)
  const eraseComps = comps.filter((c) => !c.touch && c.count > 120);
  if (!eraseComps.length) return { buf, eraseBox: null, comps: comps.length };
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
  for (const c of eraseComps) { bx0 = Math.min(bx0, c.minx); by0 = Math.min(by0, c.miny); bx1 = Math.max(bx1, c.maxx); by1 = Math.max(by1, c.maxy); }
  // 检测 LOGO 框的白色隔离边外缘, 并入填充区 (确保白框被盖掉)
  const isWpx = (p) => {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b, sat = Math.max(r, g, b) - Math.min(r, g, b);
    return luma > 222 && sat < 16;
  };
  const wx0 = Math.round(W * 0.2), wx1 = Math.round(W * 0.8), wy0 = Math.round(H * 0.1), wy1 = Math.round(H * 0.9);
  const rowW = new Array(H).fill(0), colW = new Array(W).fill(0);
  for (let y = 0; y < H; y++) for (let x = wx0; x < wx1; x++) if (isWpx(y * W + x)) rowW[y]++;
  for (let x = 0; x < W; x++) for (let y = wy0; y < wy1; y++) if (isWpx(y * W + x)) colW[x]++;
  let frameTop = by0, frameL = bx0, frameR = bx1;
  for (let y = wy0; y < H * 0.5; y++) if (rowW[y] > (wx1 - wx0) * 0.7) { frameTop = y; break; }
  const lc = [], rc = [];
  for (let x = 0; x < W; x++) if (colW[x] > (wy1 - wy0) * 0.4) (x < W / 2 ? lc : rc).push(x);
  if (lc.length) frameL = Math.min(...lc);
  if (rc.length) frameR = Math.max(...rc);
  // 填充区 = LOGO簇bbox ∪ 白框外缘, 各方向小扩
  bx0 = Math.max(0, Math.min(bx0, frameL) - 4);
  by0 = Math.max(0, Math.min(by0, frameTop) - 4);
  bx1 = Math.min(W - 1, Math.max(bx1, frameR) + 4);
  by1 = Math.min(H - 1, by1 + 12);
  // 保留掩码 = 碰外缘分量的像素 (含垂入中央的围巾), 膨胀3px防边缘被啃
  const keep = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (fg[p] && comps[label[p]]?.touch) keep[p] = 1;
  const keepD = new Uint8Array(keep);
  const R = 3;
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    if (!keep[y * W + x]) continue;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const nx = x + dx, ny = y + dy; if (nx >= 0 && nx < W && ny >= 0 && ny < H) keepD[ny * W + nx] = 1;
    }
  }
  // 在擦除簇 bbox 内填灰底, 但跳过保留(顶部设计)像素
  const out = Buffer.from(data);
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    const p = y * W + x;
    if (keepD[p]) continue;
    out[p * 4] = gray.r; out[p * 4 + 1] = gray.g; out[p * 4 + 2] = gray.b; out[p * 4 + 3] = 255;
  }
  const masked = await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  // 顶部设计元素(保留分量)的最低点 = 顶部设计区灰色底的下边界 -> 裁切到此, 去掉下方空灰
  let keepMaxY = 0;
  for (const c of comps) if (c.touch && c.count > 120) keepMaxY = Math.max(keepMaxY, c.maxy);
  return { buf: masked, eraseBox: { bx0, by0, bx1, by1 }, comps: comps.length, eraseCount: eraseComps.length, keepMaxY };
}

async function removeBg(buf, apiKey) {
  const fd = new FormData();
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  fd.set("images", new Blob([ab], { type: "image/png" }), "input.png");
  fd.set("metadata", JSON.stringify({ asset_id: "remove-bg", parameters: {} }));
  fd.set("is_batch", "false");
  const headers = { Authorization: `Bearer ${apiKey}` };
  const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, { method: "POST", body: fd, headers, cache: "no-store" });
  if (!res.ok) throw new Error(`抠图提交失败 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const d = await res.json();
  const taskId = d.task_id || d.task_ids?.[0];
  if (!taskId) throw new Error("无抠图任务ID");
  console.log("  抠图任务:", taskId);
  // poll
  const start = Date.now();
  while (Date.now() - start < 120000) {
    await new Promise((r) => setTimeout(r, 3000));
    const pr = await fetch(`${IMAGE_SERVICE}/api/tasks/${taskId}`, { headers, cache: "no-store" });
    if (!pr.ok) continue;
    const pd = await pr.json();
    if (pd.status === "completed") {
      const url = (pd.images || []).find((i) => i.image_role === "OUTPUT")?.image_url || pd.images?.[0]?.image_url;
      if (!url) throw new Error("抠图无输出");
      const ir = await fetch(url, { headers, cache: "no-store" });
      return Buffer.from(await ir.arrayBuffer());
    }
    if (pd.status === "failed" || pd.status === "error") throw new Error(pd.error_message || "抠图失败");
    process.stdout.write(".");
  }
  throw new Error("抠图超时");
}

// 本地兜底抠图: 去掉中性灰背景(#e8e8e8 + 页面灰), 软边
async function localCutout(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Buffer.from(data);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max - min;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    // 中性(低饱和) 且 处于灰背景亮度区 => 透明; 边缘软过渡
    if (sat <= 14 && luma >= 180 && luma <= 245) {
      px[i + 3] = 0;
    } else if (sat <= 22 && luma >= 175 && luma <= 248) {
      px[i + 3] = Math.round(px[i + 3] * 0.4);
    }
  }
  return await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png().toBuffer();
}

async function rawRGBA(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

// 抠图后自检修复: 与送抠图的原图(ref)对比, 原图明确是装饰(高饱和/深色)但抠图却透明的像素, 用原图补回.
// 只补"明确装饰", 不会补回背景灰. 修复阈值比擦除前景稍严以防误补.
async function repairCutout(cutBuf, refBuf) {
  const c = await sharp(cutBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let ref = await sharp(refBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // 尺寸对齐
  if (ref.info.width !== c.info.width || ref.info.height !== c.info.height) {
    ref = await sharp(refBuf).resize(c.info.width, c.info.height, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  }
  const out = Buffer.from(c.data);
  const rd = ref.data;
  let restored = 0;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] >= 60) continue; // DaVinci 已保留, 不动
    const r = rd[i], g = rd[i + 1], b = rd[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat > 26 || luma < 120) { // 原图明确是装饰 -> DaVinci 过抠, 补回
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; restored++;
    }
  }
  console.log(`  [修复] 补回过抠像素: ${restored}`);
  return await sharp(out, { raw: { width: c.info.width, height: c.info.height, channels: 4 } }).png().toBuffer();
}

// 抠图后清理中性灰残块 (DaVinci 对平灰底偶尔留残块). 只去纯中性灰, 不碰彩色装饰.
async function cleanGray(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Buffer.from(data);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat <= 12 && luma >= 158 && luma <= 226) px[i + 3] = 0;           // 中性灰残块 -> 透明
    else if (sat <= 18 && luma >= 150 && luma <= 232) px[i + 3] = Math.round(px[i + 3] * 0.35); // 边缘软化
  }
  return await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

// 统一抠图: 优先 DaVinci 智能抠图, 失败本地兜底
async function cutout(buf, apiKey, tag) {
  try {
    console.log(`提交 DaVinci 智能抠图 [${tag}]...`);
    const out = await removeBg(buf, apiKey);
    console.log(` [${tag}] DaVinci 抠图 OK`);
    return out;
  } catch (e) {
    console.warn(`\n [${tag}] DaVinci 抠图失败(${e.message})，本地兜底`);
    return await localCutout(buf);
  }
}

const RESUME = process.env.RESUME === "1"; // 复用已有 DaVinci 抠图, 只重跑修复+合成+写PSD (省一次API)

async function main() {
  await mkdir(OUTDIR, { recursive: true });

  let leftCut, rightCut;
  if (RESUME) {
    console.log("[RESUME] 复用已有抠图, 重跑修复+清灰...");
    const upscale = async (buf) => {
      const m = await sharp(buf).metadata();
      const factor = Math.max(1024, m.width) / m.width;
      return sharp(buf).resize(Math.round(m.width * factor), Math.round(m.height * factor), { kernel: "lanczos3" }).png().toBuffer();
    };
    const upL = await upscale(await readFile(path.join(OUTDIR, "03L-half.png")));
    const upR = await upscale(await readFile(path.join(OUTDIR, "03R-half.png")));
    leftCut = await cleanGray(await repairCutout(await readFile(path.join(OUTDIR, "03L-cutout.png")), upL));
    rightCut = await cleanGray(await repairCutout(await readFile(path.join(OUTDIR, "03R-cutout.png")), upR));
    await writeFile(path.join(OUTDIR, "03L-cutout.png"), leftCut);
    await writeFile(path.join(OUTDIR, "03R-cutout.png"), rightCut);
    return await assembleAndWrite(leftCut, rightCut);
  }

  const apiKey = await getApiKey();
  if (!apiKey) throw new Error("缺少 DAVINCI_API_KEY");

  // 1) 裁切
  const cropBuf = await sharp(SRC).extract(CROP).png().toBuffer();
  await writeFile(path.join(OUTDIR, "01-crop.png"), cropBuf);

  // 2) 吸取灰底色 + 连通域擦除 LOGO 及周围装饰 (保留顶部设计元素, 不用矩形)
  const gray = await sampleGray(cropBuf);
  console.log("吸取灰底色:", `rgb(${gray.r},${gray.g},${gray.b})`, `#${[gray.r, gray.g, gray.b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);
  const er = await eraseLogoCluster(cropBuf, gray);
  console.log("连通域:", er.comps, "擦除簇:", er.eraseCount, "擦除范围:", er.eraseBox);
  // 裁切下边界 = 顶部设计元素最低点 + 小余量 (去掉下方空灰, 提升抠图占比/质量)
  const effH = Math.min(CROP.height, er.keepMaxY + 18);
  console.log("顶部设计元素最低点:", er.keepMaxY, "=> 裁切高度:", effH, "(原", CROP.height, ")");
  const maskedBuf = await sharp(er.buf).extract({ left: 0, top: 0, width: CROP.width, height: effH }).png().toBuffer();
  await writeFile(path.join(OUTDIR, "02-masked.png"), maskedBuf);
  if (er.eraseBox) {
    const b = er.eraseBox;
    const dbgSvg = `<svg width="${CROP.width}" height="${CROP.height}" xmlns="http://www.w3.org/2000/svg"><rect x="${b.bx0}" y="${b.by0}" width="${b.bx1 - b.bx0}" height="${b.by1 - b.by0}" fill="none" stroke="red" stroke-width="3"/></svg>`;
    await sharp(cropBuf).composite([{ input: Buffer.from(dbgSvg), top: 0, left: 0 }]).png().toFile(path.join(OUTDIR, "02b-erase-debug.png"));
  }

  // 3) 沿中轴线切成左右两张 (抠图前), 各自跑 DaVinci 抠图 -> 更干净
  const cx = Math.round(CROP.width / 2);
  const leftHalfBuf = await sharp(maskedBuf).extract({ left: 0, top: 0, width: cx, height: effH }).png().toBuffer();
  const rightHalfBuf = await sharp(maskedBuf).extract({ left: cx, top: 0, width: CROP.width - cx, height: effH }).png().toBuffer();
  await writeFile(path.join(OUTDIR, "03L-half.png"), leftHalfBuf);
  await writeFile(path.join(OUTDIR, "03R-half.png"), rightHalfBuf);

  // 抠图前放大到 ~1024px 宽: DaVinci 低分辨率会过度腐蚀边缘/丢小元素
  const upscale = async (buf) => {
    const m = await sharp(buf).metadata();
    const target = Math.max(1024, m.width);
    const factor = target / m.width;
    return sharp(buf).resize(Math.round(m.width * factor), Math.round(m.height * factor), { kernel: "lanczos3" }).png().toBuffer();
  };
  // 抠图 -> 自检修复(补回 DaVinci 过抠的装饰) -> 清灰残块
  const upL = await upscale(leftHalfBuf);
  const upR = await upscale(rightHalfBuf);
  leftCut = await cleanGray(await repairCutout(await cutout(upL, apiKey, "左"), upL));
  rightCut = await cleanGray(await repairCutout(await cutout(upR, apiKey, "右"), upR));
  await writeFile(path.join(OUTDIR, "03L-cutout.png"), leftCut);
  await writeFile(path.join(OUTDIR, "03R-cutout.png"), rightCut);
  return await assembleAndWrite(leftCut, rightCut);
}

async function assembleAndWrite(leftCut, rightCut) {
  // 4) 自适配: 整框1080x430, 中轴分两半各540. 左图贴顶+左, 右图贴顶+右. 下方溢出无所谓.
  const PSB_W = 1080, PSB_H = 430;
  const halfW = Math.round(PSB_W / 2); // 540
  const lm = await sharp(leftCut).metadata(), rm = await sharp(rightCut).metadata();
  const leftScaledH = Math.round((halfW * lm.height) / lm.width);
  const rightScaledH = Math.round(((PSB_W - halfW) * rm.height) / rm.width);
  const leftScaled = await sharp(leftCut).resize(halfW, leftScaledH, { fit: "fill" }).png().toBuffer();
  const rightScaled = await sharp(rightCut).resize(PSB_W - halfW, rightScaledH, { fit: "fill" }).png().toBuffer();
  const leftRGBA = await rawRGBA(leftScaled);
  const rightRGBA = await rawRGBA(rightScaled);

  // 预览图: 1080x430 框内合成两半 (底部超出裁切)
  const clip = async (buf, h) => sharp(buf).extract({ left: 0, top: 0, width: (await sharp(buf).metadata()).width, height: Math.min(h, PSB_H) }).png().toBuffer();
  const previewBox = await sharp({ create: { width: PSB_W, height: PSB_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: await clip(leftScaled, leftScaledH), left: 0, top: 0 },
      { input: await clip(rightScaled, rightScaledH), left: halfW, top: 0 },
    ]).png().toBuffer();
  await writeFile(path.join(OUTDIR, "04-fit-preview.png"), previewBox);

  // 5) 读 PSD, 写入 PSB (两层: 左/右)
  console.log("读取主页 PSD...");
  const psdBuf = await readFile(PSD_PATH);
  const psd = readPsd(psdBuf, { skipLayerImageData: false, skipCompositeImageData: false, useImageData: true });
  const lf = (psd.linkedFiles || []).find((l) => l.id === TOP_DESIGN_PID);
  if (!lf?.data) throw new Error("找不到顶部设计区 linkedFile");

  const inner = readPsd(Buffer.from(lf.data), { skipLayerImageData: false, skipCompositeImageData: false, useImageData: true });
  const kids = inner.children || [];
  const idxForbidden = kids.findIndex((c) => c.name && c.name.includes("禁止作画区"));
  const mk = (name, L, R, h, rgba) => ({
    name, left: L, top: 0, right: R, bottom: h, imageData: rgba,
    opacity: 255, blendMode: "normal", clipping: false, transparencyProtected: false, hidden: false,
  });
  const rightLayer = mk("顶部设计区-AI-右", halfW, PSB_W, rightScaledH, rightRGBA);
  const leftLayer = mk("顶部设计区-AI-左", 0, halfW, leftScaledH, leftRGBA);
  // 放在 "禁止作画区" 之上, "顶部控件区" 之下
  const insertAt = idxForbidden >= 0 ? idxForbidden + 1 : kids.length;
  kids.splice(insertAt, 0, leftLayer, rightLayer);
  inner.children = kids;
  console.log("  PSB 新图层顺序:", kids.map((c) => c.name));
  lf.data = new Uint8Array(writePsdBuffer(inner, { psb: true }));

  // 6) 更新外层栅格缓存 (长屏+短屏 顶部设计区)
  const previewRGBA = await rawRGBA(previewBox);
  const updateOuter = (layers) => {
    for (const l of layers || []) {
      if (l.placedLayer?.id === TOP_DESIGN_PID) {
        const tf = l.placedLayer.transform;
        if (tf && tf.length >= 8) {
          const xs = [tf[0], tf[2], tf[4], tf[6]], ys = [tf[1], tf[3], tf[5], tf[7]];
          const L = Math.round(Math.min(...xs)), T = Math.round(Math.min(...ys));
          l.left = L; l.top = T; l.right = L + PSB_W; l.bottom = T + PSB_H;
          l.imageData = previewRGBA;
        }
      }
      if (l.children) updateOuter(l.children);
    }
  };
  updateOuter(psd.children);

  console.log("写出 PSD...");
  const outBuf = writePsdBuffer(psd, { generateThumbnail: false, trimImageData: false });
  const outPsd = path.join(OUTDIR, "主页-顶部设计区-trial.psd");
  await writeFile(outPsd, Buffer.from(outBuf));
  console.log("完成:");
  console.log("  左抠图:", path.join(OUTDIR, "03L-cutout.png"));
  console.log("  右抠图:", path.join(OUTDIR, "03R-cutout.png"));
  console.log("  PSD:", outPsd);
}

main().catch((e) => { console.error(e); process.exit(1); });
