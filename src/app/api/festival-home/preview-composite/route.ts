import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { GENERATED_DIR } from "@/lib/davinci";
import {
  FH_ASSETS,
  FH_CANVAS,
  FH_LOGO,
} from "@/lib/festival-home-coords";

// Stage 4 · 节日主页·实时合成预览
//
// 输入: 一张 4:5 AI 子图 (来自 redraw API 的 savedUrls)
// 输出: 合成后的预览 PNG (base + 装饰 + LOGO + UI)
//
// 新参考图范式 (v7, 用户提供):
//   - AI 模仿 ref 输出: 外灰底 #b3b3b3 + 内浅灰 mock #d5~#e8 (LOGO/挂件/粒子框)
//     + 橙色按钮 mock #f7e4ac + 节日装饰
//   - 抠图: 干掉所有灰系 + 橙色按钮, 剩下的纯装饰元素 + AI 画的 LOGO drawing
//   - 合成: AI 装饰贴 base → 真 LOGO 覆盖 AI LOGO → 真 UI 覆盖 AI 按钮
//
// 抠图无白边的关键 = soft alpha + 反 premultiply (unmultiply):
//   边缘像素: alpha 用 0..255 渐变 (保留 AA 平滑感)
//   同时 RGB 用反 premultiply 反算: pure = (observed - bg*(1-α)) / α
//   这样消掉边缘 AA 像素里的灰色污染, 得到纯净边缘.
//
// 处理流程 (5 步):
//   1. softChromaKey: 干掉所有灰 + 橙按钮, soft alpha + unmultiply 消白边
//   2. fit:"fill" 拉伸到 base 画布 (Stage 5 再改 zone-by-zone 切片消拉伸感)
//   3. 真 LOGO 居中贴 LOGO bbox
//   4. 真 UI mask 贴满
//   5. composite 顺序: base → AI 装饰 → 真 LOGO → 真 UI

const PUBLIC_DIR = path.join(process.cwd(), "public");

// 灰底 key 平均色 (#b3 和 #e8 的中点, unmultiply 用)
const KEY_GREY: readonly [number, number, number] = [203, 203, 203] as const;
// 橙色按钮 mock
const KEY_ORANGE: readonly [number, number, number] = [247, 228, 172] as const;

// 灰 key 强度: sat + (140-bright if 暗于140), 越小越像灰底
// 0~18: 干灰底, 全透; 18~45: 边缘 soft + unmultiply; >45: 真彩色装饰, 不动
const GREY_CORE = 18;
const GREY_EDGE = 45;

// 橙 key 欧氏 RGB 距离: 0~22 全透; 22~55 soft + unmultiply; >55 不动
const ORANGE_CORE = 22;
const ORANGE_EDGE = 55;

async function softChromaKey(buf: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (channels !== 4) {
    throw new Error(`chroma-key expects 4 channels, got ${channels}`);
  }
  const out = Buffer.from(data);
  const px = width * height;

  let killed = 0;
  let soft = 0;
  let kept = 0;

  for (let i = 0; i < px; i++) {
    const o = i * 4;
    const r = out[o];
    const g = out[o + 1];
    const b = out[o + 2];
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const sat = maxC - minC;
    const bright = (r + g + b) / 3;

    // 灰底距离: sat 0 且 bright 高 → 0; 越彩色或越暗 → 越大
    const greyDist = sat + Math.max(0, 140 - bright);

    // 橙距离: 欧氏 RGB
    const dr = r - KEY_ORANGE[0];
    const dg = g - KEY_ORANGE[1];
    const db = b - KEY_ORANGE[2];
    const orangeDist = Math.sqrt(dr * dr + dg * dg + db * db);

    let alpha = 255;
    let ratio = 1; // 透明度比例, 1 = 完全不透
    let keyR = 0;
    let keyG = 0;
    let keyB = 0;
    let needUnmul = false;

    if (greyDist <= GREY_CORE) {
      alpha = 0;
      killed++;
    } else if (greyDist <= GREY_EDGE) {
      // 灰边缘 soft + unmultiply
      ratio = (greyDist - GREY_CORE) / (GREY_EDGE - GREY_CORE);
      alpha = Math.round(ratio * 255);
      keyR = KEY_GREY[0];
      keyG = KEY_GREY[1];
      keyB = KEY_GREY[2];
      needUnmul = true;
      soft++;
    } else if (orangeDist <= ORANGE_CORE) {
      alpha = 0;
      killed++;
    } else if (orangeDist <= ORANGE_EDGE) {
      // 橙边缘 soft + unmultiply
      ratio = (orangeDist - ORANGE_CORE) / (ORANGE_EDGE - ORANGE_CORE);
      alpha = Math.round(ratio * 255);
      keyR = KEY_ORANGE[0];
      keyG = KEY_ORANGE[1];
      keyB = KEY_ORANGE[2];
      needUnmul = true;
      soft++;
    } else {
      kept++;
    }

    if (needUnmul && ratio > 0.05) {
      // 反 premultiply: pure = (observed - bg*(1-α)) / α
      const inv = 1 / ratio;
      const oneMr = 1 - ratio;
      const nr = (r - keyR * oneMr) * inv;
      const ng = (g - keyG * oneMr) * inv;
      const nb = (b - keyB * oneMr) * inv;
      out[o] = Math.max(0, Math.min(255, Math.round(nr)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(ng)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(nb)));
    }
    out[o + 3] = alpha;
  }

  console.log(
    `[chroma-key/soft] ${width}×${height}: killed=${killed} (${((killed / px) * 100).toFixed(1)}%) soft=${soft} kept=${kept}`,
  );
  return sharp(out, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { subImageUrl?: string };
    const url = body.subImageUrl?.trim();
    if (!url) {
      return NextResponse.json(
        { error: "缺少 subImageUrl" },
        { status: 400 },
      );
    }

    // 解析本地文件路径 (subImageUrl 形如 /api/generated/xxx.png)
    const m = url.match(/\/api\/generated\/(.+)$/);
    if (!m) {
      return NextResponse.json(
        { error: "无效的 subImageUrl 格式" },
        { status: 400 },
      );
    }
    const subImgPath = path.join(GENERATED_DIR, m[1]);

    // 1. 读 sub-image + 白色 chroma-key
    let subBuf: Buffer;
    try {
      subBuf = await readFile(subImgPath);
    } catch {
      return NextResponse.json(
        { error: `子图不存在: ${m[1]}` },
        { status: 404 },
      );
    }
    const transparent = await softChromaKey(subBuf);

    // 2. resize sub-image 到 base 画布 (fill 模式 = 拉伸填满, 保留所有四角装饰)
    //    cover 会裁掉左右两侧的角落装饰, fill 会纵向略拉长但布局完整保留
    const fitted = await sharp(transparent)
      .resize(FH_CANVAS.w, FH_CANVAS.h, { fit: "fill" })
      .png()
      .toBuffer();

    // 3. base + LOGO + UI
    const baseBuf = await readFile(
      path.join(PUBLIC_DIR, FH_ASSETS.baseBg.replace(/^\//, "")),
    );
    const logoBuf = await readFile(
      path.join(PUBLIC_DIR, FH_ASSETS.logoAsset.replace(/^\//, "")),
    );
    const uiBuf = await readFile(
      path.join(PUBLIC_DIR, FH_ASSETS.topLayerUi.replace(/^\//, "")),
    );

    // LOGO 等比例缩放到 340 宽 (= bbox.w), 高自动算
    const logoMeta = await sharp(logoBuf).metadata();
    const logoTargetW = FH_LOGO.bbox.w;
    const logoTargetH = Math.round(
      (logoMeta.height! / logoMeta.width!) * logoTargetW,
    );
    const logoResized = await sharp(logoBuf)
      .resize(logoTargetW, logoTargetH)
      .png()
      .toBuffer();
    // 垂直居中: LOGO 比 bbox 高时上下溢出对称
    const logoTop =
      FH_LOGO.bbox.y + Math.floor((FH_LOGO.bbox.h - logoTargetH) / 2);

    // UI mask 直接 resize 到 base 画布 (因为 UI 跟 base 是同设计稿的不同图层, 比例一致)
    const uiResized = await sharp(uiBuf)
      .resize(FH_CANVAS.w, FH_CANVAS.h, { fit: "fill" })
      .png()
      .toBuffer();

    // 4. 合成: base 作底层, 然后依次叠 sub / LOGO / UI
    const composite = await sharp(baseBuf)
      .resize(FH_CANVAS.w, FH_CANVAS.h, { fit: "fill" })
      .composite([
        { input: fitted, top: 0, left: 0 },
        {
          input: logoResized,
          top: logoTop,
          left: FH_LOGO.bbox.x,
        },
        { input: uiResized, top: 0, left: 0 },
      ])
      .png()
      .toBuffer();

    // 5. 保存到 generated/composites/
    const compDir = path.join(GENERATED_DIR, "composites");
    await mkdir(compDir, { recursive: true });
    const compName = `composite-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 6)}.png`;
    await writeFile(path.join(compDir, compName), composite);

    return NextResponse.json({
      previewUrl: `/api/generated/composites/${compName}`,
      meta: {
        canvas: `${FH_CANVAS.w}×${FH_CANVAS.h}`,
        logoPlaced: {
          x: FH_LOGO.bbox.x,
          y: logoTop,
          w: logoTargetW,
          h: logoTargetH,
        },
      },
    });
  } catch (err) {
    console.error("[preview-composite] failed:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "合成预览失败" },
      { status: 500 },
    );
  }
}
