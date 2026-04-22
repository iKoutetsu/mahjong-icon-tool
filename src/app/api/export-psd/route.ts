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

interface IconEntry {
  url: string;
  layerName: string; // "01"-"36" or "金麻将01"-"金麻将03"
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
    for (const { url, layerName } of icons) {
      if (url) iconMap.set(layerName, url);
    }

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
        if (!pid || !iconMap.has(layer.name!)) continue;
        const url = iconMap.get(layer.name!)!;
        try {
          const imgBuf = await fetchImageBuffer(url);
          const soW = layer.placedLayer!.width || 246;
          const soH = layer.placedLayer!.height || 301;
          const rgbaPadded = await imageToRGBAPadded(imgBuf, soW, soH);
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
              layer.imageData = await imageToRGBAPadded(imgBuf, tw, th);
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
        if (!pid || !iconMap.has(goldName)) continue;
        const url = iconMap.get(goldName)!;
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
            const rgba = await imageToRGBAPadded(imgBuf, iW || 233, iH || 249);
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
              layer.imageData = await imageToRGBAPadded(imgBuf, tw, th);
            }
          }
        } catch (err) {
          console.warn(`[export-psd] skip 金麻将 ${layer.name}:`, err);
        }
      }
    }

    /* ── Sync 效果图 artboard imageData ── */
    const effectBoard = psd.children?.find((c) => c.name === "效果图");
    if (effectBoard?.children && updatedIcons.size > 0) {
      const walkAndSync = async (layers: Layer[]) => {
        for (const layer of layers) {
          if (layer.placedLayer?.id && updatedIcons.has(layer.placedLayer.id)) {
            const imgBuf = updatedIcons.get(layer.placedLayer.id)!;
            const tf = layer.placedLayer.transform;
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
                  layer.imageData = await imageToRGBAPadded(imgBuf, tw, th);
                } catch { /* skip */ }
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
