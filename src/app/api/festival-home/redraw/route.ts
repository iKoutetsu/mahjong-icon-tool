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
  FESTIVAL_HOME_NANO_PRO_META,
  buildFestivalHomePromptV8,
} from "@/lib/festival-home-prompts";
import {
  deriveFestivalHomeDirectionsN,
  type FHDirection,
} from "@/lib/festival-home-direction-deriver";

// 节日主页·草图设计跑图 (反推/few-shot 模式).
//
// 2026-05-26 改造: 从 "显式描述 3 拼图" 改成 "反推 16:9 双方向"
//
// 跟节日麻将的 /api/festival-home/theme-icons 是同一个 nano-pro asset, 但用法不同:
//   - theme-icons: 输出 1 张含 9 个图标的拼图, 给麻将牌组用 (节日麻将业务)
//   - redraw    : 用 1 张 16:9 范例图 (ref-05 = 圣帕+复活) 作 few-shot (2026-06-01 改单垫图, 茶/情人 ref-06 已弃用),
//                 跑 nano-pro 改主题, 单张输出 16:9 (左右两个不同方向的 4:5 子图横向拼接),
//                 然后识别中间灰色分隔条裁掉, 切成 2 张完整 4:5 子图 (每张一个方向).
//
// count 含义 (2026-05-27 改):
//   前端选 2 / 4 / 6 = 最终子图数 (= 用户拿到的总图数).
//   每个 nano-pro 任务出 1 张 16:9, 切成 2 张子图 (左方向 + 右方向).
//   任务数 = count / 2.  例: count=4 → 2 任务 → 4 张候选 (2 左 + 2 右).
//
// 流程:
//   POST  接 theme + count(2/4/6) + 可选 directionA/directionB + 可选 davinciApiKey,
//         串行提交 count/2 次 nano-pro, 返回 taskIds (长度 = count/2).
//         direction 没传时按 FALLBACK_DIRECTIONS 兜底 (查 theme, 找不到用通用兜底).
//   GET   ?task=<id> 查询单个任务状态, 完成时:
//         1. 下载原图 (16:9)
//         2. 识别中间 #b3b3b3 灰色分隔条并裁掉, 切成左右 2 张完整 4:5 子图
//         3. 保存到 generated/, 返回 savedUrls (长度 2: [left, right])
//         (不再做 sharp.trim — 会裁掉子图的灰底/白框结构, 破坏后续布局合成)

// 串行提交避免 429 (达芬奇并发限流, multi-split 项目踩过这个坑)

// 把 nano-pro 输出的 16:9 图切成 2 张 4:5 子图 (左方向 + 右方向).
//
// 2026-06-01 新切图规则: 识别中间的 #888888 深灰分隔条并裁掉, 得到两张干净完整子图.
//   - 16:9 图结构 = [左 4:5 子图][中间深灰分隔条 #888888][右 4:5 子图]
//   - 分隔条特征: 纯深灰 #888888, 贯穿整个高度 → 该列"分隔灰像素占比"接近 100%
//   - 2026-06-01 更新: 分隔条从 #b3b3b3 改成 #888888, 跟子图内部的浅灰块 (#b3b3b3) 拉开,
//     避免误把子图内部浅灰区当成分隔条 (136 vs 179, 差 43, 容差 22 互不重叠)
//   - 子图内容列即使有浅灰背景, 颜色是 #b3b3b3 不是 #888888 → 不会被算进分隔灰占比
//   - 算法: 在中央区域扫描每列分隔灰占比, 找到分隔条带 [sepStart, sepEnd], 裁掉它
//   - 兜底: 检测不到明显分隔条时, 退回中线对半切
const SEP_GRAY: readonly [number, number, number] = [0x88, 0x88, 0x88]; // #888888 深灰分隔条
const SEP_TOL = 22; // 单通道容差 (#888888 ±22 = [114,158], 不会碰到浅灰 #b3b3b3=179)
const SEP_SAT_MAX = 16; // 最大饱和度 (max-min), 排除彩色

function isSepGray(r: number, g: number, b: number): boolean {
  if (Math.abs(r - SEP_GRAY[0]) > SEP_TOL) return false;
  if (Math.abs(g - SEP_GRAY[1]) > SEP_TOL) return false;
  if (Math.abs(b - SEP_GRAY[2]) > SEP_TOL) return false;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx - mn <= SEP_SAT_MAX;
}

async function splitDoubleHalf(buf: Buffer): Promise<Buffer[]> {
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  if (!w || !h) throw new Error(`无法读取图片尺寸 (width=${w}, height=${h})`);
  const ch = info.channels; // 4 (ensureAlpha)

  // 每列灰占比
  const grayFrac = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let gray = 0;
    for (let y = 0; y < h; y++) {
      const o = (y * w + x) * ch;
      if (isSepGray(data[o], data[o + 1], data[o + 2])) gray++;
    }
    grayFrac[x] = gray / h;
  }

  // 在中央区域 [0.40w, 0.60w] 找灰占比最高的列作为种子
  const cLo = Math.floor(w * 0.4);
  const cHi = Math.ceil(w * 0.6);
  let seed = -1;
  let seedFrac = 0;
  for (let x = cLo; x < cHi; x++) {
    if (grayFrac[x] > seedFrac) {
      seedFrac = grayFrac[x];
      seed = x;
    }
  }

  const SEED_MIN = 0.9; // 种子列灰占比至少 90% 才认为是分隔条
  const EXPAND_MIN = 0.8; // 向两侧扩张时灰占比阈值
  const MAX_SEP_W = Math.ceil(w * 0.15); // 分隔条最多占 15% 宽 (防止误吞子图)

  let halfW = Math.floor(w / 2);
  let leftW: number;
  let rightLeft: number;
  let rightW: number;

  if (seed >= 0 && seedFrac >= SEED_MIN) {
    // 从种子向左右扩张
    let sepStart = seed;
    let sepEnd = seed;
    while (sepStart - 1 >= 0 && grayFrac[sepStart - 1] >= EXPAND_MIN && seed - (sepStart - 1) <= MAX_SEP_W) {
      sepStart--;
    }
    while (sepEnd + 1 < w && grayFrac[sepEnd + 1] >= EXPAND_MIN && (sepEnd + 1) - seed <= MAX_SEP_W) {
      sepEnd++;
    }
    leftW = sepStart; // 左子图 = [0, sepStart)
    rightLeft = sepEnd + 1; // 右子图 = [sepEnd+1, w)
    rightW = w - rightLeft;
    console.log(
      `[splitDoubleHalf] 原图 ${w}×${h}, 检测到分隔条 [${sepStart}, ${sepEnd}] (宽 ${sepEnd - sepStart + 1}, 种子列 ${seed} 灰占比 ${(seedFrac * 100).toFixed(0)}%) → 左 [0,${leftW}) 右 [${rightLeft},${w})`,
    );
  } else {
    // 兜底: 没检测到明显分隔条, 中线对半切
    leftW = halfW;
    rightLeft = halfW;
    rightW = w - halfW;
    console.log(
      `[splitDoubleHalf] 原图 ${w}×${h}, 未检测到分隔条 (中央最高灰占比 ${(seedFrac * 100).toFixed(0)}%), 退回中线切`,
    );
  }

  // 安全校验: 子图宽度必须正常
  if (leftW < w * 0.2 || rightW < w * 0.2) {
    console.warn(`[splitDoubleHalf] 切出的子图宽度异常 (左 ${leftW}, 右 ${rightW}), 退回中线切`);
    halfW = Math.floor(w / 2);
    leftW = halfW;
    rightLeft = halfW;
    rightW = w - halfW;
  }

  const leftExtracted = await sharp(buf)
    .extract({ left: 0, top: 0, width: leftW, height: h })
    .png()
    .toBuffer();
  const rightExtracted = await sharp(buf)
    .extract({ left: rightLeft, top: 0, width: rightW, height: h })
    .png()
    .toBuffer();

  return [leftExtracted, rightExtracted];
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      theme?: string;
      count?: number;
      davinciApiKey?: string;
      directionA?: string;
      directionB?: string;
      customPrompt?: string; // 优先级最高: 写了就直接用, 跳过 Opus 推方向 + 模板
      learningsApiKey?: string; // Opus 4.8 调用用的 key (走 Learnings 代理); 不传则用 davinciApiKey 兜底
      previousDirections?: string[]; // 该主题历史已用过的方向名, 本次去重
      // "拓展此方向" 模式: 传一个已有方向 → 跳过 Opus, 左右都用该方向跑 1 个任务 (出 2 张同方向图)
      expandDirection?: { name?: string; elements?: string[] };
    };

    const theme = (body.theme || "").trim();
    if (!theme) {
      return NextResponse.json({ error: "缺少 theme 主题词" }, { status: 400 });
    }

    // 2026-05-27: count = 最终子图数 (前端按钮值 2/4/6). 必须是偶数, 范围 2~6.
    // 每个 nano-pro 任务出 1 张 16:9, 中线切成 2 张 4:5 子图 → 任务数 = count / 2.
    const rawCount = Math.floor(Number(body.count) || 2);
    const clamped = Math.max(2, Math.min(6, rawCount));
    // 强制偶数; 奇数向下取整到偶数 (e.g. 3→2, 5→4)
    const count = clamped % 2 === 0 ? clamped : clamped - 1;
    const davinciApiKey = body.davinciApiKey;

    // "拓展此方向" 模式: 传了 expandDirection (含 name+elements) → 固定 1 个任务, 左右都用该方向.
    const expandDir: FHDirection | null =
      body.expandDirection?.name && Array.isArray(body.expandDirection.elements) && body.expandDirection.elements.length
        ? {
            name: body.expandDirection.name.trim(),
            elements: body.expandDirection.elements.filter((e): e is string => typeof e === "string" && e.trim().length > 0).map((e) => e.trim()),
          }
        : null;

    // 读单张垫图 (2026-06-01 v8: 单垫图模式)
    let ref1: Buffer;
    try {
      ref1 = await readFile(FESTIVAL_HOME_REF1_PATH);
    } catch (err) {
      return NextResponse.json(
        {
          error: `读取垫图失败: ${err instanceof Error ? err.message : String(err)}. 请确认 public/festival-home-refs/ref-05.png 存在.`,
        },
        { status: 500 },
      );
    }

    await mkdir(GENERATED_DIR, { recursive: true });

    // 每个 nano-pro 任务一份"计划": prompt + 该任务左右两个方向 (切图后左=dirA, 右=dirB).
    // 三条路径:
    //   1) expandDirection → 1 个任务, 左右都用该方向 (出 2 张同方向图, "拓展此方向")
    //   2) customPrompt    → count/2 个任务, 全部用同一段自定义 prompt (prompt 迭代用, 方向未知)
    //   3) 默认            → Opus 推 count 个【互不相同】方向, 两两配对成 count/2 个任务,
    //                        每个任务左右是两个不同方向 → N 张 = N 个不同方向
    type TaskPlan = { prompt: string; dirA: FHDirection | null; dirB: FHDirection | null };
    const customPrompt = (body.customPrompt || "").trim();
    const plans: TaskPlan[] = [];

    if (expandDir) {
      plans.push({ prompt: buildFestivalHomePromptV8(theme, { dirA: expandDir, dirB: expandDir }), dirA: expandDir, dirB: expandDir });
      console.log(`[redraw] 拓展此方向: "${expandDir.name}" (${expandDir.elements.length} 元素)`);
    } else if (customPrompt) {
      const rounds = count / 2;
      for (let i = 0; i < rounds; i++) plans.push({ prompt: customPrompt, dirA: null, dirB: null });
      console.log(`[redraw] 使用 customPrompt (${customPrompt.length} 字符) × ${rounds} 任务, 跳过 Opus 推方向`);
    } else {
      const opusKey = (body.learningsApiKey?.trim()) || davinciApiKey;
      const previousDirections = Array.isArray(body.previousDirections)
        ? body.previousDirections.filter((d): d is string => typeof d === "string")
        : [];
      let dirs: FHDirection[];
      try {
        // 推 count 个互不相同方向 (2/4/6)
        dirs = await deriveFestivalHomeDirectionsN(theme, count, opusKey, previousDirections);
      } catch (err) {
        return NextResponse.json(
          {
            error: `Opus 推导主视觉方向失败: ${err instanceof Error ? err.message : String(err)}`,
            hint: "可以在 \"自定义 Prompt\" 框里直接粘贴 prompt, 跳过 Opus 调用.",
          },
          { status: 500 },
        );
      }
      console.log(`[redraw] Opus 推导成功 ${dirs.length} 个方向: ${dirs.map((d) => d.name).join(" / ")}`);
      // 两两配对: (dirs[0],dirs[1]) (dirs[2],dirs[3]) ...
      for (let i = 0; i + 1 < dirs.length; i += 2) {
        const dirA = dirs[i];
        const dirB = dirs[i + 1];
        plans.push({ prompt: buildFestivalHomePromptV8(theme, { dirA, dirB }), dirA, dirB });
      }
    }

    // 完整 prompt 落日志 (取首个任务, 含全部元素), 方便事后复盘.
    console.log(
      `[redraw] ===== 任务数 ${plans.length} (theme="${theme}", count=${count}) 首个 PROMPT =====\n${plans[0]?.prompt || ""}\n[redraw] ===== PROMPT END =====`,
    );

    const headers = getDavinciHeaders(davinciApiKey);

    // 每个任务返回 { taskId, dirA, dirB } (dir 为 null 表示 customPrompt 路径, 不携带方向)
    const tasks: { taskId: string; dirA: FHDirection | null; dirB: FHDirection | null }[] = [];
    const submitErrors: string[] = [];

    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i];
      try {
        const fd = new FormData();
        const ab1 = ref1.buffer.slice(
          ref1.byteOffset,
          ref1.byteOffset + ref1.byteLength,
        ) as ArrayBuffer;
        // v8 单垫图: 只 append 一张 ref-05 (含左右两个 4:5 示例 panel)
        fd.append("images", new Blob([ab1], { type: "image/png" }), "ref1.png");
        fd.set(
          "metadata",
          JSON.stringify({ ...FESTIVAL_HOME_NANO_PRO_META, prompt: plan.prompt }),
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
        if (id) tasks.push({ taskId: id, dirA: plan.dirA, dirB: plan.dirB });
        else submitErrors.push(`第 ${i + 1} 张未返回 task_id`);
      } catch (err) {
        submitErrors.push(
          `第 ${i + 1} 张提交异常: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (tasks.length === 0) {
      return NextResponse.json(
        { error: "全部提交失败", details: submitErrors },
        { status: 502 },
      );
    }

    // 本次用到的所有方向名 (去重历史登记用); expand / customPrompt 路径为空
    const directionNames = expandDir
      ? [] // 拓展用的是已有方向, 不再登记
      : Array.from(new Set(tasks.flatMap((t) => [t.dirA?.name, t.dirB?.name]).filter((n): n is string => !!n)));

    return NextResponse.json({
      tasks, // [{ taskId, dirA, dirB }]
      prompt: plans[0]?.prompt || "",
      directionNames,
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

    // 下载原图 (16:9)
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

    // 中线切成 2 张 4:5 子图 + trim 灰/白边
    let tiles: Buffer[];
    try {
      tiles = await splitDoubleHalf(origBuf);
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
