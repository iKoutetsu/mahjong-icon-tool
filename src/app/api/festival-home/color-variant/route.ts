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
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  decodeDataUrl,
  createNanoProTaskWithRef,
  pollTask,
  downloadAndSave,
  removeBackground,
  GENERATED_DIR,
} from "@/lib/davinci";

const COLOR_VARIANT_PROMPT = [
  "设计一套四个全新的配色方案。",
  "保持元素造型完全不变，只改变颜色。",
  "四个配色需要有明显差异，色彩鲜艳饱和。",
  "四个图标以2x2四宫格形式均匀排列在图片四个象限，每个图标之间留有明显间隔。",
  "背景纯净透明或白色，便于切图。",
  "图标内不能出现任何文字。",
].join("\n");

async function splitQuadGrid(localPath: string): Promise<string[]> {
  const absPath = path.join(GENERATED_DIR, path.basename(localPath));
  const imgBuf = await readFile(absPath);
  const meta = await sharp(imgBuf).metadata();
  const w = meta.width!;
  const h = meta.height!;
  const hw = Math.floor(w / 2);
  const hh = Math.floor(h / 2);

  const regions = [
    { left: 0, top: 0, width: hw, height: hh },
    { left: hw, top: 0, width: w - hw, height: hh },
    { left: 0, top: hh, width: hw, height: h - hh },
    { left: hw, top: hh, width: w - hw, height: h - hh },
  ];

  await mkdir(GENERATED_DIR, { recursive: true });
  const paths: string[] = [];
  for (let i = 0; i < 4; i++) {
    const tileBuf = await sharp(imgBuf).extract(regions[i]).png().toBuffer();
    const filename = `colorvar-tile-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}.png`;
    await writeFile(path.join(GENERATED_DIR, filename), tileBuf);
    paths.push(`/api/generated/${filename}`);
  }
  return paths;
}

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();
  const body = await req.json().catch(() => null);
  if (!body) {
    return new Response(JSON.stringify({ error: "无效请求" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { imageDataUrl, davinciApiKey } = body as {
    imageDataUrl?: string;
    davinciApiKey?: string;
  };

  if (!imageDataUrl) {
    return new Response(JSON.stringify({ error: "缺少图标数据" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      try {
        const decoded = decodeDataUrl(imageDataUrl);
        if (!decoded) throw new Error("无法解析图标数据");

        send("progress", { percent: 5, label: "准备参考图…" });

        const taskIds: string[] = [];
        for (let run = 0; run < 2; run++) {
          const taskId = await createNanoProTaskWithRef(
            decoded.buffer,
            decoded.mime,
            decoded.filename,
            COLOR_VARIANT_PROMPT,
            "1:1",
            "1K",
            davinciApiKey,
          );
          taskIds.push(taskId);
          console.log(`[color-variant] 任务${run + 1}已提交: ${taskId}`);
        }
        send("progress", { percent: 15, label: "2 个变色任务已提交，生图中…" });

        const pollResults = await Promise.allSettled(
          taskIds.map((tid, i) =>
            pollTask(tid, davinciApiKey, (p, label) => {
              const base = 15 + i * 30;
              const mapped = base + Math.round((p / 100) * 30);
              send("progress", { percent: Math.min(mapped, 75), label });
            }, 0, 100, 300000),
          ),
        );

        const sheetUrls: string[] = [];
        for (const r of pollResults) {
          if (r.status === "fulfilled" && r.value.length > 0) {
            sheetUrls.push(r.value[0]);
          }
        }
        if (sheetUrls.length === 0) throw new Error("变色牌生成失败");

        send("progress", { percent: 78, label: `${sheetUrls.length} 张四宫格图已生成，下载切图中…` });

        const allTiles: { original: string; cutout?: string }[] = [];

        for (let si = 0; si < sheetUrls.length; si++) {
          const localSheet = await downloadAndSave(sheetUrls[si], `colorvar-sheet-${si}`, davinciApiKey);
          send("progress", { percent: 80 + si * 4, label: `切图中 (${si + 1}/${sheetUrls.length})…` });

          const tilePaths = await splitQuadGrid(localSheet);

          for (let ti = 0; ti < tilePaths.length; ti++) {
            send("progress", {
              percent: 85 + si * 5 + ti,
              label: `抠图中 (${allTiles.length + 1}/8)…`,
            });
            let cutout: string | null = null;
            for (let retry = 0; retry < 3 && !cutout; retry++) {
              if (retry > 0) console.log(`[color-variant] 抠图重试 ${retry}/3: 第 ${allTiles.length + 1} 张`);
              cutout = await removeBackground(tilePaths[ti], davinciApiKey);
            }
            const tile = { original: tilePaths[ti], cutout: cutout ?? undefined };
            allTiles.push(tile);
            send("tile", tile);
          }
        }

        send("progress", { percent: 98, label: `完成，共 ${allTiles.length} 张变色图标` });
        send("done", { tiles: allTiles });
      } catch (error) {
        const message = error instanceof Error ? error.message : "变色牌生成失败";
        console.error(`[color-variant] 错误: ${message}`);
        send("error", { message });
      } finally {
        if (!closed) {
          try { controller.close(); } catch { /* already closed */ }
        }
        closed = true;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
