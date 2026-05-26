// ⚠ 节日主页专属 — 从对应位置的节日麻将 API 完整复制而来.
//
// 这个文件跟节日麻将的同名 API 完全隔离:
//   - 路径不同 (/api/festival-home/* vs /api/*)
//   - 改本文件不影响节日麻将 API, 反之亦然
//   - 通用 bug 修复需要两边各改一遍, 不要假设它们自动同步
//
// 共享依赖 (@/lib/*, @/app/merge-studio/*) 保持引用同一份, 这是有意的设计
// (lib 层稳定, 业务面板各自演化).
//
// 复制时间: 2026-05-19, 来源见 git log.
import { NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { readPsd, writePsdBuffer } from "ag-psd";
import type { Layer, Psd } from "ag-psd";
import { ensurePsdInit } from "@/lib/psd-init";

ensurePsdInit();

const GENERATED_DIR = path.join(process.cwd(), "generated");
const TEMPLATE_PATH = path.join(process.cwd(), "templates", "麻将块设计模板.psd");

interface IconTransform {
  sx: number; // x 缩放, 1 = 不变
  sy: number; // y 缩放
  dx: number; // x 平移, 单位是 canvas 宽度的百分比 (-40..40)
  dy: number; // y 平移
}

interface IconEntry {
  url: string;
  layerName: string; // "01"-"36" or "金麻将01"-"金麻将03"
  transform?: IconTransform; // 缺省 = 不变换
}

async function fetchImageBuffer(url: string): Promise<Buffer> {
  if (url.startsWith("/api/generated/")) {
    const filename = url.replace("/api/generated/", "");
    return readFile(path.join(GENERATED_DIR, filename));
  }
  if (url.startsWith("data:")) {
    const base64 = url.split(",")[1];
    return Buffer.from(base64, "base64");
  }
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Fetch failed ${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function imageToRGBA(
  buf: Buffer,
  targetW: number,
  targetH: number,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const { data, info } = await sharp(buf)
    .resize(targetW, targetH, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

async function imageToRGBAPadded(
  buf: Buffer,
  canvasW: number,
  canvasH: number,
  fillRatio = 0.85,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const innerW = Math.max(1, Math.round(canvasW * fillRatio));
  const innerH = Math.max(1, Math.round(canvasH * fillRatio));
  const iconResized = await sharp(buf)
    .resize(innerW, innerH, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .toBuffer();
  const { data, info } = await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: iconResized, gravity: "centre" }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

/**
 * 把 icon 按照用户在 PSD 预览里手调过的 transform (sx/sy 缩放 + dx/dy 平移)
 * 渲染到 canvasW × canvasH 的画布上, 模拟前端 CSS:
 *   <img class="absolute inset-0 h-full w-full object-contain"
 *        style="transform: translate(dx%, dy%) scale(sx, sy)" />
 *
 * 1. 先按 fillRatio 把 icon aspect-fit 进内框 (innerW × innerH)
 * 2. 按 sx/sy 拉伸 (允许非等比, 不保留 aspect)
 * 3. 按 dx/dy (canvas 宽高百分比) 平移中心
 * 4. 超出 canvas 的部分按矩形裁切 (相当于 overflow:hidden)
 *
 * 没传 transform 或全等于恒等变换 → 走原 imageToRGBAPadded 快路径.
 */
async function imageToRGBATransformed(
  buf: Buffer,
  canvasW: number,
  canvasH: number,
  fillRatio: number,
  transform?: IconTransform,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  if (
    !transform ||
    (transform.sx === 1 && transform.sy === 1 && transform.dx === 0 && transform.dy === 0)
  ) {
    return imageToRGBAPadded(buf, canvasW, canvasH, fillRatio);
  }

  const meta = await sharp(buf).metadata();
  const iconW = meta.width || canvasW;
  const iconH = meta.height || canvasH;
  const iconRatio = iconW / iconH;

  const innerW = Math.max(1, Math.round(canvasW * fillRatio));
  const innerH = Math.max(1, Math.round(canvasH * fillRatio));
  const innerRatio = innerW / innerH;
  let fitW: number;
  let fitH: number;
  if (iconRatio > innerRatio) {
    fitW = innerW;
    fitH = Math.max(1, Math.round(innerW / iconRatio));
  } else {
    fitH = innerH;
    fitW = Math.max(1, Math.round(innerH * iconRatio));
  }

  const stretchedW = Math.max(1, Math.round(fitW * transform.sx));
  const stretchedH = Math.max(1, Math.round(fitH * transform.sy));
  const cx = canvasW / 2 + (transform.dx / 100) * canvasW;
  const cy = canvasH / 2 + (transform.dy / 100) * canvasH;
  const drawX = Math.round(cx - stretchedW / 2);
  const drawY = Math.round(cy - stretchedH / 2);

  const stretchedIcon = await sharp(buf)
    .resize(stretchedW, stretchedH, { fit: "fill" })
    .ensureAlpha()
    .toBuffer();

  // 计算需要裁掉的区域 (超出 canvas 的部分)
  const cropLeft = Math.max(0, -drawX);
  const cropTop = Math.max(0, -drawY);
  const cropRight = Math.max(0, drawX + stretchedW - canvasW);
  const cropBottom = Math.max(0, drawY + stretchedH - canvasH);

  const newW = stretchedW - cropLeft - cropRight;
  const newH = stretchedH - cropTop - cropBottom;

  // 完全溢出 (一个像素都不剩) → 返回纯透明画布
  if (newW <= 0 || newH <= 0) {
    const blank = await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(blank.data), width: blank.info.width, height: blank.info.height };
  }

  let toComposite = stretchedIcon;
  let composeLeft = drawX;
  let composeTop = drawY;
  if (cropLeft || cropTop || cropRight || cropBottom) {
    toComposite = await sharp(stretchedIcon)
      .extract({ left: cropLeft, top: cropTop, width: newW, height: newH })
      .toBuffer();
    composeLeft = drawX + cropLeft;
    composeTop = drawY + cropTop;
  }

  const { data, info } = await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: toComposite, left: composeLeft, top: composeTop }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
}

/**
 * 生成一个 w×h 的全透明 RGBA buffer（所有字节 0 = R/G/B/A 全 0）.
 * 用于"未填充槽位"——把模板里残留的旧主题图标从智能对象内容里擦掉.
 * 故意不走 sharp（空槽位用纯零 buffer 比开 sharp pipeline 快好几倍）.
 */
function makeTransparentRGBA(
  w: number,
  h: number,
): { data: Uint8Array; width: number; height: number } {
  return { data: new Uint8Array(w * h * 4), width: w, height: h };
}

function createIconPSB(
  rgba: { data: Uint8Array; width: number; height: number },
): Uint8Array {
  const inner: Psd = {
    width: rgba.width,
    height: rgba.height,
    children: [
      {
        name: "Layer 0",
        top: 0,
        left: 0,
        bottom: rgba.height,
        right: rgba.width,
        imageData: rgba,
      },
    ],
    imageData: rgba,
  };
  return new Uint8Array(writePsdBuffer(inner, { psb: true }));
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { icons } = body as { icons: IconEntry[] };

    if (!icons || icons.length === 0) {
      return Response.json({ error: "没有图标数据" }, { status: 400 });
    }

    const templateBuf = await readFile(TEMPLATE_PATH);
    const psd = readPsd(templateBuf, {
      skipLayerImageData: false,
      skipCompositeImageData: false,
      useImageData: true,
    });

    const iconMap = new Map<string, string>();
    const transformMap = new Map<string, IconTransform>();
    for (const { url, layerName, transform } of icons) {
      if (url) iconMap.set(layerName, url);
      if (transform) transformMap.set(layerName, transform);
    }
    // 用 placedLayer.id 反向查找 transform (用于效果图同步)
    const transformByPid = new Map<string, IconTransform>();
    // 已被"清空"成透明的 linked file id 集合 (一个 lf 可能被多处槽位/效果图共用, 防止重复重写)
    const clearedLinkedFiles = new Set<string>();
    // 已被判定为"空槽位"的 placedLayer.id 集合 (供效果图同步阶段擦掉对应 raster 缓存)
    const clearedPids = new Set<string>();

    const board = psd.children?.find((c) => c.name === "麻将块");
    if (!board?.children) {
      return Response.json(
        { error: "模板结构异常：找不到麻将块画板" },
        { status: 500 },
      );
    }

    const paiHuaGroup = board.children.find((c) => c.name === "牌花");
    const goldGroup = board.children.find((c) => c.name === "金麻将");

    const lfMap = new Map<string, (typeof psd.linkedFiles extends (infer T)[] | undefined ? T : never)>();
    for (const lf of psd.linkedFiles || []) {
      lfMap.set(lf.id, lf);
    }

    const transformBounds = (tf: number[]) => {
      const xs = [tf[0], tf[2], tf[4], tf[6]];
      const ys = [tf[1], tf[3], tf[5], tf[7]];
      return {
        left: Math.round(Math.min(...xs)),
        top: Math.round(Math.min(...ys)),
        right: Math.round(Math.max(...xs)),
        bottom: Math.round(Math.max(...ys)),
      };
    };

    const updatedIcons = new Map<string, Buffer>();

    if (paiHuaGroup?.children) {
      for (const layer of paiHuaGroup.children) {
        const pid = layer.placedLayer?.id;
        if (!pid) continue;
        if (!iconMap.has(layer.name!)) {
          // 用户没在这个槽位放图: 把模板里残留的旧主题图标 (如母亲节) 抹成透明,
          // 但保留智能对象容器本身, 用户在 PS 里看到的就是空格子.
          const lf = lfMap.get(pid);
          if (lf?.data && !clearedLinkedFiles.has(pid)) {
            try {
              const orig = readPsd(Buffer.from(lf.data), {
                skipLayerImageData: true,
                skipCompositeImageData: true,
                useImageData: false,
              });
              const w = orig.width || layer.placedLayer!.width || 246;
              const h = orig.height || layer.placedLayer!.height || 301;
              lf.data = createIconPSB(makeTransparentRGBA(w, h));
              clearedLinkedFiles.add(pid);
            } catch (err) {
              console.warn(`[export-psd] clear empty 牌花 ${layer.name}:`, err);
            }
          }
          // raster 缓存 (PS 之外的看图工具用) 也要抹平, 不然预览仍是旧主题图.
          const tf = layer.placedLayer!.transform;
          if (tf && tf.length >= 8) {
            const b = transformBounds(tf);
            const tw = b.right - b.left;
            const th = b.bottom - b.top;
            if (tw > 0 && th > 0) {
              layer.left = b.left;
              layer.top = b.top;
              layer.right = b.right;
              layer.bottom = b.bottom;
              layer.imageData = makeTransparentRGBA(tw, th);
            }
          }
          clearedPids.add(pid);
          continue;
        }
        const url = iconMap.get(layer.name!)!;
        const userTf = transformMap.get(layer.name!);
        if (userTf) transformByPid.set(pid, userTf);
        try {
          const imgBuf = await fetchImageBuffer(url);
          const soW = layer.placedLayer!.width || 246;
          const soH = layer.placedLayer!.height || 301;
          // 把用户调过的 transform 烤进 linked file 的 icon 画布:
          // 这样不用动 placedLayer.transform / 不会破坏 slot 在 artboard 上的占位.
          const rgbaPadded = await imageToRGBATransformed(imgBuf, soW, soH, 0.85, userTf);
          const lf = lfMap.get(pid);
          if (lf) lf.data = createIconPSB(rgbaPadded);
          updatedIcons.set(pid, imgBuf);

          const tf = layer.placedLayer!.transform;
          if (tf && tf.length >= 8) {
            const b = transformBounds(tf);
            const tw = b.right - b.left;
            const th = b.bottom - b.top;
            if (tw > 0 && th > 0) {
              layer.left = b.left;
              layer.top = b.top;
              layer.right = b.right;
              layer.bottom = b.bottom;
              // layer.imageData 是 PS 之外的看图工具用的栅格化缓存, 也要应用 transform 才一致.
              layer.imageData = await imageToRGBATransformed(imgBuf, tw, th, 0.85, userTf);
            }
          }
        } catch (err) {
          console.warn(`[export-psd] skip 牌花 ${layer.name}:`, err);
        }
      }
    }

    if (goldGroup?.children) {
      for (const layer of goldGroup.children) {
        const pid = layer.placedLayer?.id;
        const goldName = `金麻将${layer.name!}`;
        if (!pid) continue;
        if (!iconMap.has(goldName)) {
          // 空金麻将槽位: 不能整把覆盖 lf (会把金牌底纹也擦掉),
          // 只把内层"图层 1"(图标层) 的 imageData 抹成透明, 保留金底纹结构.
          const lf = lfMap.get(pid);
          if (lf?.data && !clearedLinkedFiles.has(pid)) {
            try {
              const goldInner = readPsd(Buffer.from(lf.data), {
                skipLayerImageData: false,
                skipCompositeImageData: false,
                useImageData: true,
              });
              const iconLayer = goldInner.children?.find((c) => c.name === "图层 1");
              if (iconLayer) {
                const iW = (iconLayer.right || 0) - (iconLayer.left || 0);
                const iH = (iconLayer.bottom || 0) - (iconLayer.top || 0);
                iconLayer.imageData = makeTransparentRGBA(iW || 233, iH || 249);
                lf.data = new Uint8Array(writePsdBuffer(goldInner));
                clearedLinkedFiles.add(pid);
              }
            } catch (err) {
              console.warn(`[export-psd] clear empty 金麻将 ${layer.name}:`, err);
            }
          }
          const tf = layer.placedLayer!.transform;
          if (tf && tf.length >= 8) {
            const b = transformBounds(tf);
            const tw = b.right - b.left;
            const th = b.bottom - b.top;
            if (tw > 0 && th > 0) {
              layer.left = b.left;
              layer.top = b.top;
              layer.right = b.right;
              layer.bottom = b.bottom;
              layer.imageData = makeTransparentRGBA(tw, th);
            }
          }
          clearedPids.add(pid);
          continue;
        }
        const url = iconMap.get(goldName)!;
        const userTf = transformMap.get(goldName);
        if (userTf) transformByPid.set(pid, userTf);
        try {
          const imgBuf = await fetchImageBuffer(url);
          const lf = lfMap.get(pid);
          if (!lf?.data) continue;

          const goldInner = readPsd(Buffer.from(lf.data), {
            skipLayerImageData: false,
            skipCompositeImageData: false,
            useImageData: true,
          });

          const iconLayer = goldInner.children?.find(
            (c) => c.name === "图层 1",
          );
          if (iconLayer) {
            const iW = (iconLayer.right || 0) - (iconLayer.left || 0);
            const iH = (iconLayer.bottom || 0) - (iconLayer.top || 0);
            const rgba = await imageToRGBATransformed(imgBuf, iW || 233, iH || 249, 0.85, userTf);
            iconLayer.imageData = rgba;
          }

          lf.data = new Uint8Array(writePsdBuffer(goldInner));
          updatedIcons.set(pid, imgBuf);

          const tf = layer.placedLayer!.transform;
          if (tf && tf.length >= 8) {
            const b = transformBounds(tf);
            const tw = b.right - b.left;
            const th = b.bottom - b.top;
            if (tw > 0 && th > 0) {
              layer.left = b.left;
              layer.top = b.top;
              layer.right = b.right;
              layer.bottom = b.bottom;
              layer.imageData = await imageToRGBATransformed(imgBuf, tw, th, 0.85, userTf);
            }
          }
        } catch (err) {
          console.warn(`[export-psd] skip 金麻将 ${layer.name}:`, err);
        }
      }
    }

    /* ── Sync 效果图 artboard imageData ── */
    const effectBoard = psd.children?.find((c) => c.name === "效果图");
    if (effectBoard?.children && (updatedIcons.size > 0 || clearedPids.size > 0)) {
      const walkAndSync = async (layers: Layer[]) => {
        for (const layer of layers) {
          const pid = layer.placedLayer?.id;
          if (pid && updatedIcons.has(pid)) {
            const imgBuf = updatedIcons.get(pid)!;
            const userTf = transformByPid.get(pid);
            const tf = layer.placedLayer!.transform;
            if (tf && tf.length >= 8) {
              const b = transformBounds(tf);
              const tw = b.right - b.left;
              const th = b.bottom - b.top;
              if (tw > 0 && th > 0) {
                try {
                  layer.left = b.left;
                  layer.top = b.top;
                  layer.right = b.right;
                  layer.bottom = b.bottom;
                  layer.imageData = await imageToRGBATransformed(imgBuf, tw, th, 0.85, userTf);
                } catch { /* skip */ }
              }
            }
          } else if (pid && clearedPids.has(pid)) {
            // 效果图里如果共享了被清空的智能对象 id, 同步把这层的 raster 缓存也抹平,
            // 否则虽然智能对象内容已经透明, 但 PS 之外的看图工具仍会渲染旧缓存.
            const tf = layer.placedLayer!.transform;
            if (tf && tf.length >= 8) {
              const b = transformBounds(tf);
              const tw = b.right - b.left;
              const th = b.bottom - b.top;
              if (tw > 0 && th > 0) {
                layer.left = b.left;
                layer.top = b.top;
                layer.right = b.right;
                layer.bottom = b.bottom;
                layer.imageData = makeTransparentRGBA(tw, th);
              }
            }
          }
          if (layer.children) await walkAndSync(layer.children);
        }
      };
      await walkAndSync(effectBoard.children);
    }

    const tileGroup = board.children.find((c) => c.name === "麻将牌");
    if (tileGroup?.children) {
      [18, 19, 20].forEach((i) => {
        if (tileGroup.children![i]) tileGroup.children![i].name = "金麻将";
      });
    }

    const psdBuffer = writePsdBuffer(psd, {
      generateThumbnail: false,
      trimImageData: false,
    });

    return new Response(Buffer.from(psdBuffer), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="mahjong-icons.psd"',
      },
    });
  } catch (error) {
    console.error("[export-psd] Error:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "导出PSD失败" },
      { status: 500 },
    );
  }
}
