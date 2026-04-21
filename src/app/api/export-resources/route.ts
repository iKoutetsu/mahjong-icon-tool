import { NextRequest } from "next/server";
import sharp from "sharp";
import { readPsd } from "ag-psd";
import JSZip from "jszip";
import type { Layer, PixelData } from "ag-psd";
import { ensurePsdInit } from "@/lib/psd-init";

ensurePsdInit();

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const TILE_BASE_PLACED_ID = "4f439b66-bcd5-3f49-9887-cdf4516125f5";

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

    const baseLf = lfMap.get(TILE_BASE_PLACED_ID);
    if (baseLf?.data) {
      try {
        const baseInner = readPsd(Buffer.from(baseLf.data), {
          useImageData: true,
        });
        const paiMian = baseInner.children?.find((c) => c.name === "牌面");
        const goldFace = baseInner.children?.find((c) => c.name === "金麻将");
        if (paiMian?.imageData) {
          normalBase = await pixelsToSharp(paiMian.imageData)
            .resize(271, 333)
            .png()
            .toBuffer();
        }
        if (goldFace?.imageData) {
          goldBase = await pixelsToSharp(goldFace.imageData)
            .resize(271, 333)
            .png()
            .toBuffer();
        }
      } catch (e) {
        console.warn("[export-resources] tile base parse error:", e);
      }
    }

    const cutFolder = root.folder("节日麻将切图")!;
    const fullFolder = root.folder("完整麻将块")!;

    if (paiHua?.children) {
      for (const layer of paiHua.children) {
        const pid = layer.placedLayer?.id;
        if (!pid) continue;
        const lf = lfMap.get(pid);
        const iconPng = await extractIconFromPSB(
          lf?.data as Uint8Array | undefined,
          false,
        );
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
        const lf = lfMap.get(pid);
        const iconPng = await extractIconFromPSB(
          lf?.data as Uint8Array | undefined,
          true,
        );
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
