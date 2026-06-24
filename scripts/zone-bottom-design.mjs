// 分区2「底部设计区」全自动流水线 trial
// 裁切(灰底最上方=禁止作画区白框顶) -> 涂抹粒子区(白) -> 放大 -> DaVinci智能抠图 -> 修复 -> 清残块
// -> 写入主页PSD底部设计区智能对象(放最上层) -> 自适配(贴底)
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
const OUTDIR = path.join(process.cwd(), "generated", "zone-bottom");
const PSD_PATH = "d:/0vita mahjong/节日工具网页/主页.psd";
const BOTTOM_DESIGN_PID = "b01cda45-d899-d841-8171-9aaedcea1926";
const IMAGE_SERVICE = "https://davinci.lexinshengwen.com";
const API_KEY_OVERRIDE = process.argv[3] || null;
const PSB_W = 1080, PSB_H = 420; // 底部设计区智能对象尺寸

async function getApiKey() {
  if (API_KEY_OVERRIDE) return API_KEY_OVERRIDE;
  const env = await readFile(path.join(process.cwd(), ".env"), "utf8");
  const m = env.match(/^DAVINCI_API_KEY=(.+)$/m);
  return m ? m[1].trim() : null;
}

// 裁切上边界 = 底部「禁止作画区」白框的最上沿 (= 不规则灰底最上方).
// 在下半部分自下而上找最后一条"长白行"作为白框顶.
async function detectCropTop(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const isWhite = (x, y) => {
    const i = (y * W + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return 0.299 * r + 0.587 * g + 0.114 * b > 240 && Math.max(r, g, b) - Math.min(r, g, b) < 14;
  };
  const whiteRow = new Array(H).fill(0);
  for (let y = Math.floor(H * 0.55); y < H; y++) { let c = 0; for (let x = 0; x < W; x++) if (isWhite(x, y)) c++; whiteRow[y] = c; }
  const thr = W * 0.5;
  // 从下半部顶端往下找第一条长白行 = 白框顶
  let top = Math.floor(H * 0.68);
  for (let y = Math.floor(H * 0.55); y < H; y++) if (whiteRow[y] > thr) { top = y; break; }
  return Math.max(0, top - 2);
}

// 涂抹粒子区: 裁切后, 白框内"上部、四周被白色包围、不碰底/侧边"的孤立非白连通块 = 粒子缩略图 -> 填白.
async function eraseParticles(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  const isWhite = (p) => {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
    return 0.299 * r + 0.587 * g + 0.114 * b > 238 && Math.max(r, g, b) - Math.min(r, g, b) < 16;
  };
  const nonWhite = new Uint8Array(N);
  for (let p = 0; p < N; p++) nonWhite[p] = isWhite(p) ? 0 : 1;
  const label = new Int32Array(N).fill(-1);
  const stack = [];
  const upperLimit = Math.floor(H * 0.55); // 粒子区只在上半部 (装饰在下方)
  const margin = 6;
  const fill = new Uint8Array(N);
  let particleCount = 0;
  for (let s = 0; s < N; s++) {
    if (!nonWhite[s] || label[s] >= 0) continue;
    label[s] = s; stack.length = 0; stack.push(s);
    const pts = [];
    let minx = W, maxx = 0, miny = H, maxy = 0, touchEdge = false;
    while (stack.length) {
      const p = stack.pop(); const x = p % W, y = (p / W) | 0; pts.push(p);
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x < margin || x >= W - margin || y >= H - margin) touchEdge = true; // 碰左/右/底 = 装饰, 不是粒子
      if (x > 0 && nonWhite[p - 1] && label[p - 1] < 0) { label[p - 1] = s; stack.push(p - 1); }
      if (x < W - 1 && nonWhite[p + 1] && label[p + 1] < 0) { label[p + 1] = s; stack.push(p + 1); }
      if (y > 0 && nonWhite[p - W] && label[p - W] < 0) { label[p - W] = s; stack.push(p - W); }
      if (y < H - 1 && nonWhite[p + W] && label[p + W] < 0) { label[p + W] = s; stack.push(p + W); }
    }
    // 粒子缩略图判定: 完全在上半部 + 不碰边 + 体量适中 (排除大装饰/噪点)
    const w = maxx - minx, h = maxy - miny, area = pts.length;
    const isParticle = !touchEdge && maxy < upperLimit && area > 300 && area < 0.06 * N && w < W * 0.25 && h < H * 0.4;
    if (isParticle) {
      particleCount++;
      // 填充该连通块的外接矩形(小扩), 用白色 -> 后续抠图变透明
      const ex = 4;
      for (let y = Math.max(0, miny - ex); y <= Math.min(H - 1, maxy + ex); y++)
        for (let x = Math.max(0, minx - ex); x <= Math.min(W - 1, maxx + ex); x++) fill[y * W + x] = 1;
    }
  }
  const out = Buffer.from(data);
  for (let p = 0; p < N; p++) if (fill[p]) { out[p * 4] = 255; out[p * 4 + 1] = 255; out[p * 4 + 2] = 255; out[p * 4 + 3] = 255; }
  const masked = await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  return { buf: masked, particleCount };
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

// 本地兜底抠图: 去掉白底(禁止作画区) + 中性灰底, 软边
async function localCutout(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Buffer.from(data);
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (sat <= 16 && luma >= 175) px[i + 3] = 0;                       // 白底 + 浅灰底 -> 透明
    else if (sat <= 14 && luma >= 150 && luma < 175) px[i + 3] = 0;    // 中灰底 -> 透明
    else if (sat <= 22 && luma >= 165) px[i + 3] = Math.round(px[i + 3] * 0.35);
  }
  return await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

async function rawRGBA(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

// 抠图后自检修复: 与送抠图的原图(ref)对比, 原图明确是装饰(高饱和/深色)但抠图却透明的像素, 用原图补回.
async function repairCutout(cutBuf, refBuf) {
  const c = await sharp(cutBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let ref = await sharp(refBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (ref.info.width !== c.info.width || ref.info.height !== c.info.height) {
    ref = await sharp(refBuf).resize(c.info.width, c.info.height, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  }
  const out = Buffer.from(c.data);
  const rd = ref.data;
  let restored = 0;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] >= 60) continue;
    const r = rd[i], g = rd[i + 1], b = rd[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat > 26 || luma < 120) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; restored++; }
  }
  console.log(`  [修复] 补回过抠像素: ${restored}`);
  return await sharp(out, { raw: { width: c.info.width, height: c.info.height, channels: 4 } }).png().toBuffer();
}

// 抠图后清理中性灰/白残块. 只去低饱和的灰白, 不碰彩色装饰.
async function cleanGray(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Buffer.from(data);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat <= 12 && luma >= 158) px[i + 3] = 0;                          // 中性灰/白残块 -> 透明
    else if (sat <= 18 && luma >= 150) px[i + 3] = Math.round(px[i + 3] * 0.35);
  }
  return await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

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

const upscale = async (buf) => {
  const m = await sharp(buf).metadata();
  const factor = Math.max(1536, m.width) / m.width;
  return sharp(buf).resize(Math.round(m.width * factor), Math.round(m.height * factor), { kernel: "lanczos3" }).png().toBuffer();
};

const RESUME = process.env.RESUME === "1"; // 复用已有抠图, 只重跑修复+合成+写PSD

async function main() {
  await mkdir(OUTDIR, { recursive: true });

  let cut;
  if (RESUME) {
    console.log("[RESUME] 复用已有抠图, 重跑修复+清灰...");
    const up = await upscale(await readFile(path.join(OUTDIR, "02-masked.png")));
    cut = await cleanGray(await repairCutout(await readFile(path.join(OUTDIR, "03-cutout.png")), up));
    await writeFile(path.join(OUTDIR, "03-cutout.png"), cut);
    return await assembleAndWrite(cut);
  }

  const apiKey = await getApiKey();
  if (!apiKey) throw new Error("缺少 DAVINCI_API_KEY");

  // 1) 裁切: 自动识别底部灰底最上方(白框顶) -> 裁到图底
  const full = await sharp(SRC).ensureAlpha().png().toBuffer();
  const meta = await sharp(full).metadata();
  const cropTop = await detectCropTop(full);
  console.log("裁切上边界(白框顶):", cropTop, "源高:", meta.height);
  const cropBuf = await sharp(full).extract({ left: 0, top: cropTop, width: meta.width, height: meta.height - cropTop }).png().toBuffer();
  await writeFile(path.join(OUTDIR, "01-crop.png"), cropBuf);

  // 2) 涂抹粒子区 (孤立非白块 -> 白)
  const er = await eraseParticles(cropBuf);
  console.log("涂抹粒子缩略图:", er.particleCount, "个");
  const maskedBuf = er.buf;
  await writeFile(path.join(OUTDIR, "02-masked.png"), maskedBuf);

  // 3) 放大 -> 抠图 -> 修复 -> 清残块
  const up = await upscale(maskedBuf);
  cut = await cleanGray(await repairCutout(await cutout(up, apiKey, "底部"), up));
  await writeFile(path.join(OUTDIR, "03-cutout.png"), cut);

  return await assembleAndWrite(cut);
}

async function assembleAndWrite(cut) {
  // 4) 自适配: 先取不透明内容外接框, 再缩放使内容"贴合左右", 贴底对齐 -> 三边(左/右/底)贴边, 上方无所谓.
  const { data, info } = await sharp(cut).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  let minx = W, maxx = -1, miny = H, maxy = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (data[(y * W + x) * 4 + 3] > 20) { if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
  }
  if (maxx < 0) { minx = 0; maxx = W - 1; miny = 0; maxy = H - 1; }
  const bboxW = maxx - minx + 1, bboxH = maxy - miny + 1;
  console.log("不透明内容外接框:", { minx, miny, bboxW, bboxH });
  const content = await sharp(cut).extract({ left: minx, top: miny, width: bboxW, height: bboxH }).png().toBuffer();
  // 内容宽缩到 1080 => 贴合左右; 高按比例; 贴底放置 (超高则顶部溢出裁切, "上方无所谓")
  const scaledH = Math.round((PSB_W * bboxH) / bboxW);
  const scaled = await sharp(content).resize(PSB_W, scaledH, { fit: "fill" }).png().toBuffer();
  const top = PSB_H - scaledH; // 贴底
  const previewBox = await sharp({ create: { width: PSB_W, height: PSB_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: scaled, left: 0, top }]).png().toBuffer();
  await writeFile(path.join(OUTDIR, "04-fit-preview.png"), previewBox);
  const layerRGBA = await rawRGBA(previewBox);

  // 5) 写入 PSD 底部设计区 PSB: 新图层放到最上层 (children 数组末尾)
  console.log("读取主页 PSD...");
  const psdBuf = await readFile(PSD_PATH);
  const psd = readPsd(psdBuf, { skipLayerImageData: false, skipCompositeImageData: false, useImageData: true });
  const lf = (psd.linkedFiles || []).find((l) => l.id === BOTTOM_DESIGN_PID);
  if (!lf?.data) throw new Error("找不到底部设计区 linkedFile");
  const inner = readPsd(Buffer.from(lf.data), { skipLayerImageData: false, skipCompositeImageData: false, useImageData: true });
  const kids = inner.children || [];
  const layer = {
    name: "底部设计区-AI", left: 0, top: 0, right: PSB_W, bottom: PSB_H, imageData: layerRGBA,
    opacity: 255, blendMode: "normal", clipping: false, transparencyProtected: false, hidden: false,
  };
  kids.push(layer); // 末尾 = 最上层
  inner.children = kids;
  console.log("  PSB 图层顺序:", kids.map((c) => `${c.name}${c.hidden ? "(隐)" : ""}`));
  lf.data = new Uint8Array(writePsdBuffer(inner, { psb: true }));

  // 6) 更新外层栅格缓存 (长屏+短屏 底部设计区)
  const updateOuter = (layers) => {
    for (const l of layers || []) {
      if (l.placedLayer?.id === BOTTOM_DESIGN_PID) {
        const tf = l.placedLayer.transform;
        if (tf && tf.length >= 8) {
          const xs = [tf[0], tf[2], tf[4], tf[6]], ys = [tf[1], tf[3], tf[5], tf[7]];
          const L = Math.round(Math.min(...xs)), T = Math.round(Math.min(...ys));
          l.left = L; l.top = T; l.right = L + PSB_W; l.bottom = T + PSB_H;
          l.imageData = layerRGBA;
        }
      }
      if (l.children) updateOuter(l.children);
    }
  };
  updateOuter(psd.children);

  console.log("写出 PSD...");
  const outBuf = writePsdBuffer(psd, { generateThumbnail: false, trimImageData: false });
  const outPsd = path.join(OUTDIR, "主页-底部设计区-trial.psd");
  await writeFile(outPsd, Buffer.from(outBuf));
  console.log("完成:");
  console.log("  抠图:", path.join(OUTDIR, "03-cutout.png"));
  console.log("  预览:", path.join(OUTDIR, "04-fit-preview.png"));
  console.log("  PSD:", outPsd);
}

main().catch((e) => { console.error(e); process.exit(1); });
