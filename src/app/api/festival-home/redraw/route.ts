import { NextRequest, NextResponse } from "next/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  IMAGE_SERVICE,
  GENERATED_DIR,
  getDavinciHeaders,
} from "@/lib/davinci";
import {
  FESTIVAL_HOME_REF1_PATH,
  FESTIVAL_HOME_REF2_PATH,
  FESTIVAL_HOME_NANO_PRO_META,
  buildFestivalHomePrompt,
} from "@/lib/festival-home-prompts";

// 节日主页·草图设计跑图.
//
// 跟节日麻将的 /api/festival-home/theme-icons 是同一个 nano-pro asset, 但用法不同:
//   - theme-icons: 输出 1 张含 9 个图标的拼图, 给麻将牌组用 (节日麻将业务)
//   - redraw    : 用 2 张固定垫图 (ref-05 是 3 拼场景图, ref-06 是 UI 底版),
//                 跑 nano-pro 改主题, 单张输出是 3:2 横向 3 拼图,
//                 然后切成 3 张 1:2 竖向子图 (每张一个完整节日主页方案).
//
// count 含义:
//   前端选 3 / 6 / 9 = 用户最终拿到的子图张数;
//   实际 nano-pro 任务数 = count / 3 (每个任务出 1 张拼图, 切成 3 张子图)
//
// 流程:
//   POST  接 theme + count(3/6/9) + 可选 davinciApiKey, 串行提交 count/3 次 nano-pro,
//         返回 taskIds (长度 = count/3).
//   GET   ?task=<id> 查询单个任务状态, 完成时:
//         1. 下载原图 (3:2 拼图)
//         2. 等分切 3 份 (每份 1:2 竖向)
//         3. 每份用 sharp.trim 去掉拼接缝的白边
//         4. 保存到 generated/, 返回 savedUrls (长度 3)

// 串行提交避免 429 (达芬奇并发限流, multi-split 项目踩过这个坑)

// 把 nano-pro 输出的 3 拼图切成 3 张子图.
// trim 阈值取较宽松的值, 去掉拼接缝白边但不误伤子图本体的浅色区域.
// 像素色被认为是"近白色"的判定阈值: RGB 都 >= 240 (255 是纯白).
const WHITE_PIX_THRESHOLD = 240;
// 一列被判定为"全白拼接缝"需要近白像素比例 >= 95%
const WHITE_COL_RATIO = 0.95;
// 拼接缝最小宽度 (px): 太窄的可能是子图内部偶尔出现的白带, 不算缝
const MIN_GAP_WIDTH = 3;

// 按拼接缝把 nano-pro 输出的 3 拼图切成 3 张独立子图.
//
// 流程:
//   1. trim 整张外白边 (sharp.trim, 阈值 20)
//   2. 用 raw 像素扫描每一列, 标记"整列近白"的列 (= 拼接缝候选)
//   3. 把连续的白色列合并成 region, 过滤掉过窄的
//   4. 期望找到 2 条拼接缝 → 把图切成 3 段
//   5. 找不到 2 条 → fallback 到等宽切 3 份 (旧策略)
//   6. 每段再单独 trim 清掉边角小白边
async function splitTripleTile(buf: Buffer): Promise<Buffer[]> {
  // Step 1: trim 外白边
  let workingBuf: Buffer;
  try {
    workingBuf = await sharp(buf).trim({ threshold: 20 }).png().toBuffer();
  } catch {
    // trim 失败 (整张图近白或别的怪情况), 用原图直接走
    workingBuf = buf;
  }

  const meta = await sharp(workingBuf).metadata();
  const w = meta.width;
  const h = meta.height;
  if (!w || !h) throw new Error(`无法读取图片尺寸 (width=${w}, height=${h})`);

  // Step 2: raw 像素扫描, 标记近白色列
  // 强制转 3 通道 RGB (丢 alpha) 简化处理 — 即便原图带 alpha, 白色背景区域 alpha 一般是 255.
  const { data, info } = await sharp(workingBuf)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const C = info.channels; // 3

  const isWhiteCol = new Array<boolean>(W).fill(false);
  for (let x = 0; x < W; x++) {
    let whiteCount = 0;
    for (let y = 0; y < H; y++) {
      const idx = (y * W + x) * C;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (r >= WHITE_PIX_THRESHOLD && g >= WHITE_PIX_THRESHOLD && b >= WHITE_PIX_THRESHOLD) {
        whiteCount++;
      }
    }
    isWhiteCol[x] = whiteCount / H >= WHITE_COL_RATIO;
  }

  // Step 3: 合并连续白列成 region [start, end]
  const whiteRegions: Array<[number, number]> = [];
  {
    let s = -1;
    for (let x = 0; x < W; x++) {
      if (isWhiteCol[x]) {
        if (s < 0) s = x;
      } else if (s >= 0) {
        whiteRegions.push([s, x - 1]);
        s = -1;
      }
    }
    if (s >= 0) whiteRegions.push([s, W - 1]);
  }

  // 过滤太窄的 + 排除最左 / 最右边缘 (trim 后应该没有, 但兜底)
  const candidateGaps = whiteRegions
    .filter(([s, e]) => e - s + 1 >= MIN_GAP_WIDTH && s > 5 && e < W - 5)
    // 按宽度降序, 取最宽的 2 条作为拼接缝
    .sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))
    .slice(0, 2)
    // 再按 x 升序排, 方便切图
    .sort((a, b) => a[0] - b[0]);

  let cutPoints: Array<[number, number]>; // [left, width] for each of 3 tiles

  if (candidateGaps.length === 2) {
    const [g1Start, g1End] = candidateGaps[0];
    const [g2Start, g2End] = candidateGaps[1];
    cutPoints = [
      [0, g1Start],
      [g1End + 1, g2Start - g1End - 1],
      [g2End + 1, W - g2End - 1],
    ];
    console.log(`[splitTripleTile] 检测到 2 条拼接缝: [${g1Start}-${g1End}] [${g2Start}-${g2End}], 切点: ${cutPoints.map(([l, w]) => `${l}+${w}`).join(", ")}`);
  } else {
    console.warn(`[splitTripleTile] 找到 ${candidateGaps.length} 条候选缝, 退回等分模式`);
    const w3 = Math.floor(W / 3);
    cutPoints = [
      [0, w3],
      [w3, w3],
      [w3 * 2, W - w3 * 2],
    ];
  }

  // Step 4: 切图 + 每段单独 trim
  const slices: Buffer[] = [];
  for (let i = 0; i < 3; i++) {
    const [left, width] = cutPoints[i];
    if (width <= 0) {
      throw new Error(`tile ${i + 1} 切片宽度无效 (left=${left}, width=${width})`);
    }
    try {
      const extracted = await sharp(workingBuf)
        .extract({ left, top: 0, width, height: H })
        .png()
        .toBuffer();
      let final: Buffer = extracted;
      try {
        final = await sharp(extracted).trim({ threshold: 20 }).png().toBuffer();
      } catch {
        // trim 失败 fallback 到未 trim 版本
      }
      slices.push(final);
    } catch (err) {
      throw new Error(`tile ${i + 1} (left=${left}, w=${width}): ${err instanceof Error ? err.message : err}`);
    }
  }
  return slices;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      theme?: string;
      count?: number;
      davinciApiKey?: string;
    };

    const theme = (body.theme || "").trim();
    if (!theme) {
      return NextResponse.json({ error: "缺少 theme 主题词" }, { status: 400 });
    }

    // count 是用户最终想要的子图数 (3/6/9), 必须是 3 的倍数;
    // 实际提交的 nano-pro 任务数 = count / 3
    const rawCount = Math.floor(Number(body.count) || 3);
    const count = Math.max(3, Math.min(9, rawCount));
    if (count % 3 !== 0) {
      return NextResponse.json(
        { error: `count 必须是 3 的倍数 (3/6/9), 收到 ${rawCount}` },
        { status: 400 },
      );
    }
    const rounds = count / 3;
    const davinciApiKey = body.davinciApiKey;

    // 读 2 张固定垫图
    let ref1: Buffer;
    let ref2: Buffer;
    try {
      ref1 = await readFile(FESTIVAL_HOME_REF1_PATH);
      ref2 = await readFile(FESTIVAL_HOME_REF2_PATH);
    } catch (err) {
      return NextResponse.json(
        {
          error: `读取垫图失败: ${err instanceof Error ? err.message : String(err)}. 请确认 public/festival-home-refs/ref-05.png 和 ref-06.png 存在.`,
        },
        { status: 500 },
      );
    }

    await mkdir(GENERATED_DIR, { recursive: true });

    const prompt = buildFestivalHomePrompt(theme);
    const headers = getDavinciHeaders(davinciApiKey);

    const taskIds: string[] = [];
    const submitErrors: string[] = [];

    for (let i = 0; i < rounds; i++) {
      try {
        const fd = new FormData();
        const ab1 = ref1.buffer.slice(
          ref1.byteOffset,
          ref1.byteOffset + ref1.byteLength,
        ) as ArrayBuffer;
        const ab2 = ref2.buffer.slice(
          ref2.byteOffset,
          ref2.byteOffset + ref2.byteLength,
        ) as ArrayBuffer;
        // 两张图按顺序 append (第一张 = 场景图 = "图1", 第二张 = UI 底版 = "图2")
        fd.append("images", new Blob([ab1], { type: "image/png" }), "ref1.png");
        fd.append("images", new Blob([ab2], { type: "image/png" }), "ref2.png");
        fd.set(
          "metadata",
          JSON.stringify({ ...FESTIVAL_HOME_NANO_PRO_META, prompt }),
        );
        fd.set("is_batch", "false");

        const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, {
          method: "POST",
          body: fd,
          headers,
          cache: "no-store",
          redirect: "follow",
        });
        const ct = res.headers.get("content-type") || "";
        if (!res.ok) {
          const txt = await res.text().catch(() => "");
          submitErrors.push(
            `第 ${i + 1} 张提交失败 (${res.status}): ${txt.slice(0, 200)}`,
          );
          continue;
        }
        // 防御性: 达芬奇 API 在认证失败时会返回 HTML 登录页 (但 status=200),
        // 必须检查 content-type, 否则后面 .json() 报神秘错.
        if (!ct.includes("json")) {
          submitErrors.push(
            `第 ${i + 1} 张返回非 JSON (${ct}, 被重定向到 ${res.url}). 通常是 API key 失效或 LOCAL_IMAGE_BASE_URL 未走 https.`,
          );
          continue;
        }
        const data = (await res.json()) as {
          task_id?: string;
          task_ids?: string[];
        };
        const id = data.task_id || data.task_ids?.[0];
        if (id) taskIds.push(id);
        else submitErrors.push(`第 ${i + 1} 张未返回 task_id`);
      } catch (err) {
        submitErrors.push(
          `第 ${i + 1} 张提交异常: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (taskIds.length === 0) {
      return NextResponse.json(
        { error: "全部提交失败", details: submitErrors },
        { status: 502 },
      );
    }

    return NextResponse.json({
      taskIds,
      prompt,
      submitErrors: submitErrors.length ? submitErrors : undefined,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "请求处理失败" },
      { status: 500 },
    );
  }
}

// 查询单个任务状态, 完成时把图下载到 generated/ 并返回 /api/generated/* URL
export async function GET(req: NextRequest) {
  const taskId = req.nextUrl.searchParams.get("task");
  const davinciApiKey =
    req.nextUrl.searchParams.get("davinciApiKey") || undefined;

  if (!taskId) {
    return NextResponse.json({ error: "缺少 task 参数" }, { status: 400 });
  }

  try {
    const headers = getDavinciHeaders(davinciApiKey);
    const res = await fetch(`${IMAGE_SERVICE}/api/tasks/${taskId}`, {
      headers,
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: `查询任务失败: ${res.status}` },
        { status: 502 },
      );
    }
    const data = (await res.json()) as {
      status?: string;
      error_message?: string;
      images?: { image_url: string; image_role?: string }[];
    };

    if (data.status === "failed" || data.status === "error") {
      return NextResponse.json({
        taskId,
        status: "failed",
        error: data.error_message || "生图失败",
      });
    }

    if (data.status !== "completed") {
      return NextResponse.json({ taskId, status: data.status || "pending" });
    }

    const outputs = (data.images ?? [])
      .filter((img) => img.image_role === "OUTPUT")
      .map((img) => img.image_url);
    if (outputs.length === 0) {
      return NextResponse.json({
        taskId,
        status: "failed",
        error: "完成但未返回 OUTPUT 图片",
      });
    }

    // 下载原图 (3 拼)
    const dlHeaders: Record<string, string> = {};
    if (outputs[0].includes(new URL(IMAGE_SERVICE).hostname)) {
      Object.assign(dlHeaders, getDavinciHeaders(davinciApiKey));
    }
    const dlRes = await fetch(outputs[0], { headers: dlHeaders, cache: "no-store" });
    if (!dlRes.ok) {
      return NextResponse.json({
        taskId,
        status: "failed",
        error: `下载原图失败: ${dlRes.status}`,
      });
    }
    const origBuf = Buffer.from(await dlRes.arrayBuffer());

    // 切成 3 张子图 + trim 白边
    let tiles: Buffer[];
    try {
      tiles = await splitTripleTile(origBuf);
    } catch (err) {
      return NextResponse.json({
        taskId,
        status: "failed",
        error: `切图失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    await mkdir(GENERATED_DIR, { recursive: true });
    const savedUrls: string[] = [];
    for (let i = 0; i < tiles.length; i++) {
      const filename = `festival-home-${taskId}-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
      await writeFile(path.join(GENERATED_DIR, filename), tiles[i]);
      savedUrls.push(`/api/generated/${filename}`);
    }

    return NextResponse.json({
      taskId,
      status: "completed",
      imageUrl: outputs[0],
      savedUrls,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "查询失败" },
      { status: 500 },
    );
  }
}
