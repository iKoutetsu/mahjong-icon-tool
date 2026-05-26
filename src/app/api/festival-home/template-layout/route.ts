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
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { readPsd } from "ag-psd";
import type { Layer } from "ag-psd";
import { ensurePsdInit } from "@/lib/psd-init";

ensurePsdInit();

const TEMPLATE_PATH = path.join(
  process.cwd(),
  "templates",
  "麻将块设计模板.psd",
);
const CACHE_DIR = path.join(process.cwd(), "generated", "template");

export interface SlotInfo {
  name: string;
  type: "normal" | "gold";
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TileInfo {
  name: string;
  type: "normal" | "gold";
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectSlotInfo {
  slotName: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectGoldFrameInfo {
  slotName: string;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectGroupLayer {
  groupName: string;
  staticUrl: string;
  slots: EffectSlotInfo[];
  goldFrames: EffectGoldFrameInfo[];
}

interface LayoutData {
  mahjongBoard: {
    width: number;
    height: number;
    slots: SlotInfo[];
    tiles: TileInfo[];
  };
  effectBoard: {
    width: number;
    height: number;
    bgUrl: string;
    layers: EffectGroupLayer[];
  } | null;
  images: {
    mahjongBg: string;
  };
}

let cachedLayout: LayoutData | null = null;

function tfBounds(tf: number[]) {
  const xs = [tf[0], tf[2], tf[4], tf[6]];
  const ys = [tf[1], tf[3], tf[5], tf[7]];
  return {
    left: Math.round(Math.min(...xs)),
    top: Math.round(Math.min(...ys)),
    right: Math.round(Math.max(...xs)),
    bottom: Math.round(Math.max(...ys)),
  };
}

async function layerToPng(
  imageData: { data: unknown; width: number; height: number },
): Promise<Buffer> {
  const raw = imageData.data as Uint8Array;
  return sharp(Buffer.from(raw), {
    raw: { width: imageData.width, height: imageData.height, channels: 4 },
  })
    .png()
    .toBuffer();
}

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (cachedLayout) return Response.json(cachedLayout);

    const templateBuf = await readFile(TEMPLATE_PATH);
    const psd = readPsd(templateBuf, {
      skipLayerImageData: false,
      skipCompositeImageData: false,
      useImageData: true,
    });

    const lfMap = new Map<string, Uint8Array>();
    if (psd.linkedFiles) {
      for (const lf of psd.linkedFiles) {
        if (lf.id && lf.data) lfMap.set(lf.id, lf.data as Uint8Array);
      }
    }

    const mahjongBoard = psd.children?.find((c) => c.name === "麻将块");
    const effectBoard = psd.children?.find((c) => c.name === "效果图");

    if (!mahjongBoard?.children) {
      return Response.json(
        { error: "找不到麻将块画板" },
        { status: 500 },
      );
    }

    const artboardRect = (mahjongBoard as Record<string, unknown>).artboard as
      | { rect?: { top: number; left: number; bottom: number; right: number } }
      | undefined;

    let mbLeft: number, mbTop: number, mbWidth: number, mbHeight: number;

    if (artboardRect?.rect) {
      const r = artboardRect.rect;
      mbLeft = r.left;
      mbTop = r.top;
      mbWidth = r.right - r.left;
      mbHeight = r.bottom - r.top;
    } else if (
      mahjongBoard.left !== undefined &&
      mahjongBoard.right !== undefined &&
      mahjongBoard.right > mahjongBoard.left
    ) {
      mbLeft = mahjongBoard.left;
      mbTop = mahjongBoard.top || 0;
      mbWidth = mahjongBoard.right - mbLeft;
      mbHeight = (mahjongBoard.bottom || 0) - mbTop;
    } else {
      mbLeft = 0;
      mbTop = 0;
      mbWidth = psd.width;
      mbHeight = psd.height;
    }

    if (mbWidth <= 0 || mbHeight <= 0) {
      return Response.json(
        { error: `画板尺寸无效: ${mbWidth}x${mbHeight}` },
        { status: 500 },
      );
    }

    const paiHuaGroup = mahjongBoard.children.find(
      (c) => c.name === "牌花",
    );
    const goldGroup = mahjongBoard.children.find(
      (c) => c.name === "金麻将",
    );
    const tileGroup = mahjongBoard.children.find(
      (c) => c.name === "麻将牌",
    );

    const slots: SlotInfo[] = [];
    const linkedIdToSlot = new Map<string, string>();

    if (paiHuaGroup?.children) {
      for (const layer of paiHuaGroup.children) {
        const tf = layer.placedLayer?.transform;
        if (!tf || tf.length < 8) continue;
        const b = tfBounds(tf);
        const name = layer.name || "";
        slots.push({
          name,
          type: "normal",
          x: b.left - mbLeft,
          y: b.top - mbTop,
          w: b.right - b.left,
          h: b.bottom - b.top,
        });
        if (layer.placedLayer?.id) {
          linkedIdToSlot.set(layer.placedLayer.id, name);
        }
      }
    }

    if (goldGroup?.children) {
      for (const layer of goldGroup.children) {
        const tf = layer.placedLayer?.transform;
        if (!tf || tf.length < 8) continue;
        const b = tfBounds(tf);
        const name = `金麻将${layer.name || ""}`;
        slots.push({
          name,
          type: "gold",
          x: b.left - mbLeft,
          y: b.top - mbTop,
          w: b.right - b.left,
          h: b.bottom - b.top,
        });
        if (layer.placedLayer?.id) {
          linkedIdToSlot.set(layer.placedLayer.id, name);
        }
      }
    }

    const tiles: TileInfo[] = [];
    if (tileGroup?.children) {
      tileGroup.children.forEach((layer, idx) => {
        const isGold = [18, 19, 20].includes(idx);
        tiles.push({
          name: layer.name || "",
          type: isGold ? "gold" : "normal",
          x: (layer.left || 0) - mbLeft,
          y: (layer.top || 0) - mbTop,
          w: (layer.right || 0) - (layer.left || 0),
          h: (layer.bottom || 0) - (layer.top || 0),
        });
      });
    }

    await mkdir(CACHE_DIR, { recursive: true });

    /* ── 麻将块 background: green + tile bases (no icons) ── */
    const mahjongBgPath = path.join(CACHE_DIR, "mahjong-bg.png");
    if (!existsSync(mahjongBgPath)) {
      const overlays: sharp.OverlayOptions[] = [];

      const addOverlay = async (layer: Layer) => {
        if (!layer.imageData) return;
        const lx = Math.max(0, (layer.left || 0) - mbLeft);
        const ly = Math.max(0, (layer.top || 0) - mbTop);
        const lw = layer.imageData.width;
        const lh = layer.imageData.height;
        if (lx + lw > mbWidth || ly + lh > mbHeight) return;
        try {
          overlays.push({ input: await layerToPng(layer.imageData), left: lx, top: ly });
        } catch { /* skip */ }
      };

      for (const child of mahjongBoard.children) {
        if (child.name === "牌花" || child.name === "金麻将") continue;
        if (child.children) {
          for (const sub of child.children) await addOverlay(sub);
        } else {
          await addOverlay(child);
        }
      }

      /* Overlay the gold frame ("底框对齐位置") from 金麻将 group smart objects */
      if (goldGroup?.children) {
        for (const layer of goldGroup.children) {
          const pid = layer.placedLayer?.id;
          if (!pid) continue;
          const psbData = lfMap.get(pid);
          if (!psbData) continue;
          const tf = layer.placedLayer?.transform;
          if (!tf || tf.length < 8) continue;
          const b = tfBounds(tf);
          const slotX = b.left - mbLeft;
          const slotY = b.top - mbTop;
          const slotW = b.right - b.left;
          const slotH = b.bottom - b.top;
          if (slotW <= 0 || slotH <= 0) continue;
          try {
            const inner = readPsd(Buffer.from(psbData), {
              useImageData: true,
              skipLayerImageData: false,
              skipCompositeImageData: true,
            });
            if (!inner.children || inner.width <= 0 || inner.height <= 0) continue;
            const frameLayer = inner.children.find((c) => c.name === "底框对齐位置");
            if (!frameLayer?.imageData) continue;
            const fPng = await layerToPng(frameLayer.imageData);
            const sx = slotW / inner.width;
            const sy = slotH / inner.height;
            const fx = Math.max(0, slotX + Math.round((frameLayer.left || 0) * sx));
            const fy = Math.max(0, slotY + Math.round((frameLayer.top || 0) * sy));
            const fw = Math.round(frameLayer.imageData.width * sx);
            const fh = Math.round(frameLayer.imageData.height * sy);
            if (fw > 0 && fh > 0) {
              const resized = await sharp(fPng).resize(fw, fh, { fit: "fill" }).png().toBuffer();
              overlays.push({ input: resized, left: fx, top: fy });
            }
          } catch { /* skip */ }
        }
      }

      const bg = await sharp({
        create: {
          width: mbWidth,
          height: mbHeight,
          channels: 4,
          background: { r: 26, g: 78, b: 61, alpha: 255 },
        },
      })
        .composite(overlays.length > 0 ? overlays : [])
        .png({ quality: 80 })
        .toBuffer();
      await writeFile(mahjongBgPath, bg);
    }
    const mbMtime = statSync(mahjongBgPath).mtimeMs;

    /* ── 效果图: layered extraction with z-order ── */
    let effectData: LayoutData["effectBoard"] = null;

    if (effectBoard?.children) {
      const ebArtboard = (effectBoard as Record<string, unknown>).artboard as
        | { rect?: { top: number; left: number; bottom: number; right: number } }
        | undefined;

      let ebLeft: number, ebTop: number, ebW: number, ebH: number;

      if (ebArtboard?.rect) {
        ebLeft = ebArtboard.rect.left;
        ebTop = ebArtboard.rect.top;
        ebW = ebArtboard.rect.right - ebArtboard.rect.left;
        ebH = ebArtboard.rect.bottom - ebArtboard.rect.top;
      } else {
        ebLeft = effectBoard.left || 0;
        ebTop = effectBoard.top || 0;
        ebW = (effectBoard.right || 0) - ebLeft;
        ebH = (effectBoard.bottom || 0) - ebTop;
      }

      if (ebW > 0 && ebH > 0) {
        const collectOverlays = async (layers: Layer[]): Promise<sharp.OverlayOptions[]> => {
          const overlays: sharp.OverlayOptions[] = [];
          for (const layer of layers) {
            if (layer.children) {
              overlays.push(...await collectOverlays(layer.children));
            } else if (layer.imageData) {
              const lx = Math.max(0, (layer.left || 0) - ebLeft);
              const ly = Math.max(0, (layer.top || 0) - ebTop);
              const lw = layer.imageData.width;
              const lh = layer.imageData.height;
              if (lx + lw > ebW || ly + lh > ebH) continue;
              try {
                overlays.push({ input: await layerToPng(layer.imageData), left: lx, top: ly });
              } catch { /* skip */ }
            }
          }
          return overlays;
        };

        const collectFlowerSlots = (layers: Layer[], oX: number, oY: number): EffectSlotInfo[] => {
          const result: EffectSlotInfo[] = [];
          for (const layer of layers) {
            if (layer.placedLayer?.id) {
              const slotName = linkedIdToSlot.get(layer.placedLayer.id);
              if (slotName) {
                const tf = layer.placedLayer.transform;
                if (tf && tf.length >= 8) {
                  const b = tfBounds(tf);
                  result.push({ slotName, x: b.left - oX, y: b.top - oY, w: b.right - b.left, h: b.bottom - b.top });
                }
              }
            }
            if (layer.children) result.push(...collectFlowerSlots(layer.children, oX, oY));
          }
          return result;
        };

        const mahjongInEffect = effectBoard.children.find(c => c.name === "麻将");

        const numberedGroups: { name: string; children: Layer[] }[] = [];
        const baseLayers: Layer[] = [];

        if (mahjongInEffect?.children) {
          for (const child of mahjongInEffect.children) {
            if (child.children && child.name && /^\d+$/.test(child.name)) {
              numberedGroups.push({ name: child.name, children: child.children });
            } else {
              baseLayers.push(child);
            }
          }
        }
        for (const child of effectBoard.children) {
          if (child !== mahjongInEffect) baseLayers.push(child);
        }

        numberedGroups.sort((a, b) => a.name.localeCompare(b.name));

        const effectBasePath = path.join(CACHE_DIR, "effect-base-bg.png");
        if (!existsSync(effectBasePath)) {
          const baseOverlays = await collectOverlays(baseLayers);
          const bg = await sharp({
            create: { width: ebW, height: ebH, channels: 4, background: { r: 26, g: 78, b: 61, alpha: 255 } },
          })
            .composite(baseOverlays.length > 0 ? baseOverlays : [])
            .png({ quality: 80 })
            .toBuffer();
          await writeFile(effectBasePath, bg);
        }
        const ebBaseMtime = statSync(effectBasePath).mtimeMs;

        const effectLayers: EffectGroupLayer[] = [];

        for (const group of numberedGroups) {
          const shadowFolders = group.children.filter(c => c.name === "影");
          const tileFolders = group.children.filter(c => c.name === "牌");
          const flowerFolder = group.children.find(c => c.name === "花");

          const groupStaticPath = path.join(CACHE_DIR, `effect-group-${group.name}.png`);
          if (!existsSync(groupStaticPath)) {
            const shadowOverlays: sharp.OverlayOptions[] = [];
            for (const sf of shadowFolders) {
              shadowOverlays.push(...await collectOverlays(sf.children ?? [sf]));
            }
            const tileOverlays: sharp.OverlayOptions[] = [];
            for (const tf of tileFolders) {
              tileOverlays.push(...await collectOverlays(tf.children ?? [tf]));
            }

            const allOverlays = [...shadowOverlays, ...tileOverlays];
            if (allOverlays.length > 0) {
              const groupImg = await sharp({
                create: { width: ebW, height: ebH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
              })
                .composite(allOverlays)
                .png({ quality: 80 })
                .toBuffer();
              await writeFile(groupStaticPath, groupImg);
            }
          }

          /* Gold frame independent layers (not baked into static PNG,
             rendered as separate <img> in frontend for crisp scaling) */
          const goldFrames: EffectGoldFrameInfo[] = [];
          if (flowerFolder?.children) {
            for (const fLayer of flowerFolder.children) {
              const pid = fLayer.placedLayer?.id;
              if (!pid) continue;
              const slotName = linkedIdToSlot.get(pid);
              if (!slotName || !slotName.startsWith("金麻将")) continue;
              const psbData = lfMap.get(pid);
              if (!psbData) continue;
              const ftf = fLayer.placedLayer?.transform;
              if (!ftf || ftf.length < 8) continue;
              const fb = tfBounds(ftf);
              const fSlotX = fb.left - ebLeft;
              const fSlotY = fb.top - ebTop;
              const fSlotW = fb.right - fb.left;
              const fSlotH = fb.bottom - fb.top;
              if (fSlotW <= 0 || fSlotH <= 0) continue;

              const framePath = path.join(CACHE_DIR, `effect-goldframe-${group.name}-${slotName}.png`);
              try {
                if (!existsSync(framePath)) {
                  const inner = readPsd(Buffer.from(psbData), {
                    useImageData: true,
                    skipLayerImageData: false,
                    skipCompositeImageData: true,
                  });
                  if (!inner.children || inner.width <= 0 || inner.height <= 0) continue;
                  const frameLayer = inner.children.find((c) => c.name === "底框对齐位置");
                  if (!frameLayer?.imageData) continue;
                  const fPng = await layerToPng(frameLayer.imageData);
                  await writeFile(framePath, fPng);
                }
                const inner = readPsd(Buffer.from(psbData), {
                  useImageData: true,
                  skipLayerImageData: false,
                  skipCompositeImageData: true,
                });
                const frameLayer = inner.children?.find((c) => c.name === "底框对齐位置");
                if (!frameLayer?.imageData || !inner.width || !inner.height) continue;
                const sxRatio = fSlotW / inner.width;
                const syRatio = fSlotH / inner.height;
                const fx = fSlotX + (frameLayer.left || 0) * sxRatio;
                const fy = fSlotY + (frameLayer.top || 0) * syRatio;
                const fw = frameLayer.imageData.width * sxRatio;
                const fh = frameLayer.imageData.height * syRatio;
                const frameMtime = statSync(framePath).mtimeMs;
                goldFrames.push({
                  slotName,
                  url: `/api/generated/template/effect-goldframe-${group.name}-${slotName}.png?v=${frameMtime}`,
                  x: fx,
                  y: fy,
                  w: fw,
                  h: fh,
                });
              } catch { /* skip */ }
            }
          }

          const groupSlots = flowerFolder?.children
            ? collectFlowerSlots(flowerFolder.children, ebLeft, ebTop)
            : [];

          let groupStaticUrl = "";
          if (existsSync(groupStaticPath)) {
            groupStaticUrl = `/api/generated/template/effect-group-${group.name}.png?v=${statSync(groupStaticPath).mtimeMs}`;
          }

          effectLayers.push({ groupName: group.name, staticUrl: groupStaticUrl, slots: groupSlots, goldFrames });
        }

        effectData = {
          width: ebW,
          height: ebH,
          bgUrl: `/api/generated/template/effect-base-bg.png?v=${ebBaseMtime}`,
          layers: effectLayers,
        };
      }
    }

    const layout: LayoutData = {
      mahjongBoard: {
        width: mbWidth,
        height: mbHeight,
        slots,
        tiles,
      },
      effectBoard: effectData,
      images: {
        mahjongBg: `/api/generated/template/mahjong-bg.png?v=${mbMtime}`,
      },
    };

    cachedLayout = layout;
    return Response.json(layout);
  } catch (error) {
    console.error("[template-layout] Error:", error);
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to extract layout",
      },
      { status: 500 },
    );
  }
}
