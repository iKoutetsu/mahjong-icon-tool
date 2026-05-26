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
import sharp from "sharp";
import { readPsd } from "ag-psd";
import JSZip from "jszip";
import type { Layer, PixelData } from "ag-psd";
import { ensurePsdInit } from "@/lib/psd-init";

ensurePsdInit();

export const maxDuration = 120;
export const dynamic = "force-dynamic";


function findGroup(
  layers: Layer[] | undefined,
  name: string,
): Layer | undefined {
  return layers?.find((c) => c.name === name);
}

function pixelsToSharp(px: PixelData): sharp.Sharp {
  return sharp(Buffer.from(new Uint8Array(px.data).buffer), {
    raw: { width: px.width, height: px.height, channels: 4 },
  });
}

async function extractIconFromPSB(
  data: Uint8Array | undefined,
  isGold: boolean,
): Promise<Buffer | null> {
  if (!data) return null;
  try {
    const inner = readPsd(Buffer.from(data), {
      useImageData: true,
      skipCompositeImageData: false,
    });
    if (isGold) {
      const iconLayer = inner.children?.find((c) => c.name === "图层 1");
      if (iconLayer?.imageData)
        return pixelsToSharp(iconLayer.imageData).png().toBuffer();
      if (inner.imageData)
        return pixelsToSharp(inner.imageData).png().toBuffer();
      return null;
    }
    if (inner.imageData)
      return pixelsToSharp(inner.imageData).png().toBuffer();
    const first = inner.children?.[0];
    if (first?.imageData)
      return pixelsToSharp(first.imageData).png().toBuffer();
    return null;
  } catch {
    return null;
  }
}

const compositeIconOnTile = async (
  iconPng: Buffer,
  base: Buffer,
): Promise<Buffer> => {
  const iconMeta = await sharp(iconPng).metadata();
  const iw = iconMeta.width || 246;
  const ih = iconMeta.height || 301;

  const maxW = 246;
  const maxH = 301;
  const scale = Math.min(maxW / iw, maxH / ih, 1);
  const fitW = Math.round(iw * scale);
  const fitH = Math.round(ih * scale);

  const resizedIcon = await sharp(iconPng)
    .resize(fitW, fitH, { fit: "inside" })
    .png()
    .toBuffer();

  const left = Math.round((271 - fitW) / 2);
  const top = Math.round((333 - fitH) / 2) - 10;

  return sharp(base)
    .composite([
      {
        input: resizedIcon,
        left: Math.max(0, left),
        top: Math.max(0, top),
      },
    ])
    .png()
    .toBuffer();
};

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const psdFile = formData.get("psd") as File | null;
    const theme = ((formData.get("theme") as string) || "XX").trim();

    if (!psdFile) {
      return Response.json({ error: "请上传 PSD 文件" }, { status: 400 });
    }

    const folderName = `${theme}麻将块`;
    const psdArrayBuf = await psdFile.arrayBuffer();
    const psdBuffer = Buffer.from(psdArrayBuf);

    const psd = readPsd(psdBuffer, {
      useImageData: true,
      skipCompositeImageData: false,
    });

    const board = findGroup(psd.children, "麻将块");
    if (!board?.children) {
      return Response.json(
        { error: "PSD 结构异常：找不到 麻将块 画板" },
        { status: 500 },
      );
    }

    const paiHua = findGroup(board.children, "牌花");
    const goldGroup = findGroup(board.children, "金麻将");

    const lfMap = new Map<string, { data?: Uint8Array }>();
    for (const lf of psd.linkedFiles || []) {
      lfMap.set(lf.id, lf);
    }

    const zip = new JSZip();
    const root = zip.folder(folderName)!;

    root.file(`${folderName}.psd`, psdBuffer);

    if (psd.imageData) {
      const compositePng = await pixelsToSharp(psd.imageData)
        .png()
        .toBuffer();
      root.file(`${theme}麻将效果图.png`, compositePng);
    }

    let normalBase: Buffer | null = null;
    let goldBase: Buffer | null = null;

    const tileGroup = findGroup(board.children, "麻将牌");
    if (tileGroup?.children) {
      for (const child of tileGroup.children) {
        if (normalBase && goldBase) break;
        const pid = child.placedLayer?.id;
        if (pid) {
          const lf = lfMap.get(pid);
          if (lf?.data) {
            try {
              const inner = readPsd(Buffer.from(lf.data), { useImageData: true });
              if (!normalBase) {
                const paiMian = inner.children?.find((c) => c.name === "牌面");
                if (paiMian?.imageData) {
                  normalBase = await pixelsToSharp(paiMian.imageData)
                    .resize(271, 333)
                    .png()
                    .toBuffer();
                }
              }
              if (!goldBase) {
                const goldFace = inner.children?.find((c) => c.name === "金麻将");
                if (goldFace?.imageData) {
                  goldBase = await pixelsToSharp(goldFace.imageData)
                    .resize(271, 333)
                    .png()
                    .toBuffer();
                }
              }
            } catch (e) {
              console.warn("[export-resources] tile base parse error:", e);
            }
          }
        }
        if (!normalBase && child.imageData) {
          const isGold = child.name?.includes("金");
          const buf = await pixelsToSharp(child.imageData)
            .resize(271, 333)
            .png()
            .toBuffer();
          if (isGold && !goldBase) goldBase = buf;
          else if (!isGold) normalBase = buf;
        }
      }
    }

    const cutFolder = root.folder("节日麻将切图")!;
    const fullFolder = root.folder("完整麻将块")!;

    const layerToOuterPng = async (layer: Layer): Promise<Buffer | null> => {
      if (layer.imageData) {
        return pixelsToSharp(layer.imageData).png().toBuffer();
      }
      const pid = layer.placedLayer?.id;
      if (pid) {
        const lf = lfMap.get(pid);
        return extractIconFromPSB(lf?.data as Uint8Array | undefined, false);
      }
      return null;
    };

    if (paiHua?.children) {
      for (const layer of paiHua.children) {
        const iconPng = await layerToOuterPng(layer);
        if (!iconPng) continue;

        const name = layer.name!;
        cutFolder.file(`${name}.png`, iconPng);

        if (normalBase) {
          const full = await compositeIconOnTile(iconPng, normalBase);
          fullFolder.file(`${name}.png`, full);
        }
      }
    }

    if (goldGroup?.children) {
      for (const layer of goldGroup.children) {
        const pid = layer.placedLayer?.id;
        if (!pid) continue;
        let iconPng: Buffer | null = null;
        const lf = lfMap.get(pid);
        if (lf?.data) {
          try {
            const inner = readPsd(Buffer.from(lf.data as Uint8Array), {
              useImageData: true,
              skipCompositeImageData: false,
            });
            if (inner.imageData) {
              iconPng = await pixelsToSharp(inner.imageData).png().toBuffer();
            }
          } catch { /* skip */ }
        }
        if (!iconPng) iconPng = await layerToOuterPng(layer);
        if (!iconPng) continue;

        const name = `金麻将${layer.name!}`;
        cutFolder.file(`${name}.png`, iconPng);

        if (goldBase) {
          const full = await compositeIconOnTile(iconPng, goldBase);
          fullFolder.file(`${name}.png`, full);
        }
      }
    }

    const zipBuffer = await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });

    const encodedName = encodeURIComponent(`${folderName}.zip`);

    return new Response(
      new Uint8Array(zipBuffer),
      {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
        },
      },
    );
  } catch (error) {
    console.error("[export-resources] Error:", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "导出资源失败" },
      { status: 500 },
    );
  }
}
