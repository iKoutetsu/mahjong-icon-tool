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
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getGeminiModel, getOpenAICompatibleClient } from "@/lib/openai-client";
import {
  buildThemeIconPrompt,
  MAHJONG_REFERENCE_PATH,
  getSheetAspectRatio,
} from "@/app/merge-studio/theme-icon-prompts";

type ThemeResult = { elements: string[] };
type TaskResponse = {
  success?: boolean;
  task_id?: string;
  task_ids?: string[];
  batch_id?: string;
};

const IMAGE_SERVICE = process.env.LOCAL_IMAGE_BASE_URL || "http://davinci.lexinshengwen.com";
const GENERATED_DIR = path.join(process.cwd(), "generated");
const ELEMENTS_PER_IMAGE = 9;

const REF_IMAGE_DIR = path.join(process.cwd(), "ref-images");
const REF_IMAGE_FILE = path.basename(MAHJONG_REFERENCE_PATH);

let refImageCache: Buffer | null = null;

// keyword cache: reuse keywords when image generation fails, skip re-splitting on retry
const keywordCache = new Map<string, { elements: string[]; ts: number }>();
const KEYWORD_CACHE_TTL = 30 * 60 * 1000;

function getDavinciApiKey(apiKey?: string) {
  const key = apiKey?.trim() || process.env.DAVINCI_API_KEY?.trim();
  return key && !key.includes("...") ? key : null;
}

function getDavinciCookieFallback() {
  return process.env.DAVINCI_COOKIE?.trim() || "";
}

// ── helpers ──

function getDavinciHeaders(davinciApiKey?: string) {
  const headers: Record<string, string> = {};
  const key = getDavinciApiKey(davinciApiKey);
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    return headers;
  }

  const cookie = getDavinciCookieFallback();
  if (cookie) headers.Cookie = cookie;
  return headers;
}

function decodeReferenceDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const [, mime, base64] = match;
  const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return {
    buffer: Buffer.from(base64, "base64"),
    mime,
    filename: `reference.${ext}`,
  };
}

async function getRefImage(): Promise<Buffer> {
  if (refImageCache) return refImageCache;
  const filePath = path.join(REF_IMAGE_DIR, REF_IMAGE_FILE);
  try {
    await access(filePath);
  } catch {
    throw new Error(`Nano-Pro 固定垫图不存在: ${filePath}，请将图片放到 ref-images/${REF_IMAGE_FILE}`);
  }
  refImageCache = await readFile(filePath);
  console.log(`[getRefImage] 已加载参考图: ${REF_IMAGE_FILE} (${refImageCache.length} bytes)`);
  return refImageCache;
}

async function getReferenceImageInput() {
  return {
    buffer: await getRefImage(),
    mime: "image/png",
    filename: REF_IMAGE_FILE,
  };
}

function getFallback(theme: string, previousElements: string[] = [], elementCount = 9): string[] {
  const pool = [
    "闪耀的金色徽章", "系蝴蝶结的奖杯", "迎风飘扬的旗帜", "缠绕藤蔓的花环", "打着蝴蝶结的丝带",
    "发光的红色灯笼", "滴着烛泪的蜡烛", "贴着蜡封的信封", "复古花纹的邮票", "圆角标签吊牌",
    "系丝带的礼物盒", "装满惊喜的购物袋", "五彩缤纷的气球串", "三角形彩色旗帜", "插着蜡烛的杯子蛋糕",
    "螺旋彩色棒棒糖", "包着糖纸的糖果", "印着图案的饼干", "三球甜筒冰淇淋", "多层奶油蛋糕",
    "闪闪发光的星星", "弯弯的金色月亮", "笑脸小太阳", "飘着的白云朵", "雨后七色彩虹",
    "六角晶莹雪花", "盛开的粉色花朵", "翠绿的橄榄叶", "幸运四叶草", "红点小蘑菇",
    "展翅的蓝蝴蝶", "站在树枝上的小鸟", "竖耳朵的白兔子", "打盹的橘猫", "摇尾巴的小狗",
    "抱竹子的熊猫", "粉色鬃毛独角兽", "跃出水面的金鱼", "橙色的海星", "粉色珍珠贝壳",
    "镶宝石的皇冠", "闪光的魔法棒", "金色复古钥匙", "切面闪耀的钻石", "粉红色爱心",
    "跳动的音符", "沾着颜料的调色板", "复古拍立得相机", "滴答走的闹钟", "蓝色地球仪",
    "缎面红色蝴蝶结", "泛光的许愿瓶", "七彩风车", "吐着泡泡的小鱼", "落着雪的小木屋",
    "系铃铛的驯鹿", "红帽子的圣诞老人", "闪光的水晶球", "金色小号角", "飘落的红枫叶",
    "鲜红的大苹果", "发光的宝箱", "竖着大拇指", "金色奖牌", "点缀彩灯的圣诞树",
    "手绘风的太阳花", "仙人掌小盆栽", "萌系小恐龙", "挂着露珠的蜘蛛网", "可爱的小幽灵",
    "黄色小鸭子", "胖嘟嘟的小企鹅", "戴墨镜的椰子", "彩虹色泡泡", "闪烁的霓虹灯",
    "红底金字的福字", "冒着热气的咖啡杯", "撑着小伞的蘑菇", "叮当作响的风铃", "像素风的小爱心",
    "转动的摩天轮", "小帐篷和篝火", "熟透的大西瓜", "萌系外星人", "古朴的航海罗盘",
    "点亮的小台灯", "闪闪发亮的金币", "手写的爱心信", "五角星形饼干", "毛绒小泰迪熊",
    "水晶蝴蝶发夹", "迷你小飞机", "缤纷糖果罐", "卡通小火箭", "闪电形状徽章",
  ];
  const prevSet = new Set(previousElements.map((e) => e.trim()));
  const available = pool.filter((e) => !prevSet.has(e));
  return available.slice(0, elementCount);
}

function extractJson(raw: string) {
  const t = raw.replace(/^```json\s*|\s*```$/g, "").trim();
  if (t.startsWith("{") && t.endsWith("}")) return t;
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

// ── core steps ──

async function analyzeTheme(
  theme: string,
  apiKey?: string,
  previousElements: string[] = [],
  elementCount = 9,
): Promise<{ elements: string[] }> {
  const client = getOpenAICompatibleClient(apiKey);
  if (!client) {
    const e = getFallback(theme, previousElements, elementCount);
    return { elements: e };
  }

  // Limit previousElements sent to Doubao to avoid oversized prompts
  const prevForPrompt = previousElements.slice(-80);

  const dedupBlock =
    prevForPrompt.length > 0
      ? [
          "",
          `=== 去重要求（铁律级别，必须严格遵守）===`,
          `以下是之前已经使用过的元素（共 ${prevForPrompt.length} 个），本次输出的 ${elementCount} 个关键词不得与其中任何一个相同或相似：`,
          prevForPrompt.join("、"),
          `请确保本次输出的每一个关键词都是全新的、未出现在上方列表中的。`,
          "",
        ].join("\n")
      : "";

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 60000);

    console.log(`[analyzeTheme] 请求 Gemini 兼容接口: theme="${theme}", need=${elementCount}, prevCount=${prevForPrompt.length}`);

    const completion = await client.chat.completions.create({
      model: getGeminiModel(),
      temperature: 0.7,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: [
                `你是一位资深主题图标策划师。你的任务是为「${theme}」生成 ${elementCount} 个图标关键词。`,
                `这些关键词将按每 9 个一组分配到不同的图片中，每组 9 个关键词会作为一张图的图标内容。`,
                dedupBlock,
                `=== 铁律（违反任何一条则全部作废）===`,
                `1. 每个关键词必须是「${theme}」的专属物品、符号或场景，一眼就能联想到「${theme}」。`,
                `2. 严禁出现与「${theme}」无关的通用物品，例如：贝壳、独角兽、地球仪、普通相机、普通蝴蝶、普通太阳等。`,
                `3. 自检方法：遮住主题名，只看关键词，如果无法判断是哪个主题，就必须替换。`,
                `4. 所有 ${elementCount} 个关键词之间不得重复或高度相似。`,
                prevForPrompt.length > 0
                  ? `5. 不得与上面列出的已用元素有任何重复或高度相似（换个说法也不行）。`
                  : "",
                "",
                `=== 描述要求 ===`,
                `每个关键词 4-12 字，必须同时包含：`,
                `  a) 明确属于「${theme}」的标志性物品或符号`,
                `  b) 简短的外观描述（配色、材质、装饰等）`,
                "",
                `以圣诞节为例（仅供格式参考，请根据实际主题输出）：`,
                `  ✗ 铃铛、贝壳、独角兽 → 太笼统或无关，禁止`,
                `  ✓ 金色圣诞铃铛、挂彩灯的圣诞树、红帽圣诞老人、红鼻子驯鹿、红白拐杖糖、红色圣诞袜、闪光圣诞球、雪人围巾帽、圣诞花环蝴蝶结`,
                "",
                `严格输出 JSON，不要代码块，不要解释。格式：{"elements":["..."]}`,
                `elements 正好 ${elementCount} 个。输出前请逐个自检是否与「${theme}」强相关，以及是否与已用元素重复。`,
              ].join("\n"),
            },
          ],
        },
      ],
    }, {
      signal: ac.signal,
    });

    clearTimeout(timer);

    const raw = completion.choices[0]?.message?.content?.trim() || "";
    if (!raw) throw new Error("empty");

    const parsed = JSON.parse(extractJson(raw)) as Partial<{ elements: string[] }>;
    const elements = (parsed.elements ?? [])
      .filter((x): x is string => typeof x === "string")
      .slice(0, elementCount);
    if (elements.length < Math.min(9, elementCount)) throw new Error("too few elements");

    console.log(`[analyzeTheme] Gemini 返回 ${elements.length} 个关键词`);
    return { elements };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[analyzeTheme] Gemini 兼容接口失败: ${msg}, 使用 fallback`);
    if (err instanceof Error && (err.message.includes("Gemini") || err.message.includes("OPENAI") || err.message.includes("API"))) {
      throw err;
    }
    const e = getFallback(theme, previousElements, elementCount);
    return { elements: e };
  }
}

async function createNanoProTask(
  prompt: string,
  aspectRatio: "1:1" | "3:2" | "16:9",
  davinciApiKey?: string,
) {
  const refImage = await getReferenceImageInput();

  const fd = new FormData();
  const refArrayBuf = refImage.buffer.buffer.slice(
    refImage.buffer.byteOffset,
    refImage.buffer.byteOffset + refImage.buffer.byteLength,
  ) as ArrayBuffer;
  fd.set("images", new Blob([refArrayBuf], { type: refImage.mime }), refImage.filename);
  fd.set(
    "metadata",
    JSON.stringify({
      asset_id: "nano-pro",
      prompt,
      aspect_ratio: aspectRatio,
      resolution: "2K",
    }),
  );

  const headers = getDavinciHeaders(davinciApiKey);

  const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, {
    method: "POST",
    body: fd,
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`提交 Nano-Pro 任务失败 (${res.status}): ${txt.slice(0, 200)}`);
  }
  const d = (await res.json()) as TaskResponse;
  const taskId = d.task_id || d.task_ids?.[0];
  if (!taskId) throw new Error("未获取到 Nano-Pro 任务 ID");
  return taskId;
}

type PollImage = { image_url: string; image_role?: string };
type PollResult = { status?: string; error_message?: string; images?: PollImage[] };

type ProgressCallback = (percent: number, label: string) => void;

async function pollTask(
  taskId: string,
  davinciApiKey?: string,
  onProgress?: ProgressCallback,
  progressMin = 0,
  progressMax = 100,
  timeoutMs = 300000,
): Promise<string[]> {
  const headers = getDavinciHeaders(davinciApiKey);

  const start = Date.now();
  const interval = 3000;
  const maxPolls = Math.floor(timeoutMs / interval);
  let pollCount = 0;

  let consecutiveErrors = 0;
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${IMAGE_SERVICE}/api/tasks/${taskId}`, { headers, cache: "no-store" });
    if (!res.ok) {
      consecutiveErrors++;
      if (consecutiveErrors > 10) throw new Error(`查询任务状态失败: ${res.status}`);
      await new Promise((r) => setTimeout(r, interval));
      continue;
    }
    consecutiveErrors = 0;
    const d = (await res.json()) as PollResult;

    pollCount++;
    if (onProgress) {
      const ratio = Math.min(pollCount / maxPolls, 0.95);
      const p = Math.round(progressMin + (progressMax - progressMin) * ratio);
      onProgress(p, "Nano-Pro 生图中…");
    }

    if (d.status === "completed") {
      return (d.images ?? []).filter((img) => img.image_role === "OUTPUT").map((img) => img.image_url);
    }
    if (d.status === "failed" || d.status === "error") {
      throw new Error(d.error_message || "生图失败");
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error("生图超时");
}

async function downloadAndSave(url: string, prefix: string, davinciApiKey?: string) {
  const headers: Record<string, string> = {};
  if (url.includes(new URL(IMAGE_SERVICE).hostname)) {
    Object.assign(headers, getDavinciHeaders(davinciApiKey));
  }

  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`下载图片失败: ${res.status}`);
  const ct = res.headers.get("content-type") || "image/png";
  const ext = ct.includes("jpeg") || ct.includes("jpg") ? ".jpg" : ct.includes("webp") ? ".webp" : ".png";
  const bytes = Buffer.from(await res.arrayBuffer());
  await mkdir(GENERATED_DIR, { recursive: true });
  const filename = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
  await writeFile(path.join(GENERATED_DIR, filename), bytes);
  return `/api/generated/${filename}`;
}

type ImagePair = { original: string; cutout?: string };
type TilePair = { original: string; cutout?: string };

async function removeBackground(localPath: string, davinciApiKey?: string): Promise<string | null> {
  try {
    const absPath = path.join(GENERATED_DIR, path.basename(localPath));
    const imgBuf = await readFile(absPath);

    const fd = new FormData();
    const ab = imgBuf.buffer.slice(imgBuf.byteOffset, imgBuf.byteOffset + imgBuf.byteLength) as ArrayBuffer;
    fd.set("images", new Blob([ab], { type: "image/png" }), "input.png");
    fd.set("metadata", JSON.stringify({ asset_id: "remove-bg", parameters: {} }));
    fd.set("is_batch", "false");

    const headers = getDavinciHeaders(davinciApiKey);

    const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, { method: "POST", body: fd, headers, cache: "no-store" });
    if (!res.ok) throw new Error(`抠图任务提交失败: ${res.status}`);
    const d = (await res.json()) as TaskResponse;
    const taskId = d.task_id || d.task_ids?.[0];
    if (!taskId) throw new Error("未获取到抠图任务 ID");

    console.log(`[removeBackground] 任务已提交: ${taskId}`);

    const urls = await pollTask(taskId, davinciApiKey, undefined, 0, 100, 120000);
    if (!urls.length) throw new Error("抠图未返回图片");

    const cutoutLocal = await downloadAndSave(urls[0], `cutout-${taskId}`, davinciApiKey);
    console.log(`[removeBackground] 抠图完成: ${cutoutLocal}`);
    return cutoutLocal;
  } catch (err) {
    console.warn(`[removeBackground] 抠图失败: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

async function trimToContent(imgPath: string, padding = 8): Promise<string> {
  const absPath = path.join(GENERATED_DIR, path.basename(imgPath));
  const imgBuf = await readFile(absPath);
  try {
    const trimmed = await sharp(imgBuf)
      .trim({ threshold: 10 })
      .toBuffer({ resolveWithObject: true });
    const tw = trimmed.info.width;
    const th = trimmed.info.height;
    const padded = await sharp({
      create: { width: tw + padding * 2, height: th + padding * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    }).composite([{ input: trimmed.data, left: padding, top: padding }]).png().toBuffer();
    const filename = `trimmed-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.png`;
    await writeFile(path.join(GENERATED_DIR, filename), padded);
    return `/api/generated/${filename}`;
  } catch {
    return imgPath;
  }
}

async function splitSheetIntoTiles(localPath: string, cols: number, rows: number): Promise<string[]> {
  const absPath = path.join(GENERATED_DIR, path.basename(localPath));
  const imgBuf = await readFile(absPath);
  const meta = await sharp(imgBuf).metadata();
  const w = meta.width!;
  const h = meta.height!;
  const tileW = Math.floor(w / cols);
  const tileH = Math.floor(h / rows);

  await mkdir(GENERATED_DIR, { recursive: true });
  const paths: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const region = {
        left: c * tileW,
        top: r * tileH,
        width: c === cols - 1 ? w - c * tileW : tileW,
        height: r === rows - 1 ? h - r * tileH : tileH,
      };
      const tileBuf = await sharp(imgBuf).extract(region).png().toBuffer();
      const filename = `tile-${Date.now()}-${r}x${c}-${Math.random().toString(36).slice(2, 5)}.png`;
      await writeFile(path.join(GENERATED_DIR, filename), tileBuf);
      paths.push(`/api/generated/${filename}`);
    }
  }
  return paths;
}

async function generateOneImage(
  prompt: string,
  iconCount: number,
  davinciApiKey?: string,
  onProgress?: ProgressCallback,
  progressMin = 0,
  progressMax = 100,
): Promise<{ original: string; tiles: TilePair[] }> {
  onProgress?.(progressMin, "提交生图任务…");
  const taskId = await createNanoProTask(prompt, getSheetAspectRatio(iconCount), davinciApiKey);
  const taskSubmitP = progressMin + Math.round((progressMax - progressMin) * 0.05);
  onProgress?.(taskSubmitP, "Nano-Pro 生图中…");

  const pollMax = progressMin + Math.round((progressMax - progressMin) * 0.55);
  const urls = await pollTask(taskId, davinciApiKey, onProgress, taskSubmitP, pollMax, 300000);
  if (!urls.length) throw new Error("Nano-Pro 未返回图片");

  onProgress?.(pollMax, "下载保存原图…");
  const original = await downloadAndSave(urls[0], taskId, davinciApiKey);

  onProgress?.(pollMax + 2, "切分图标中…");
  const cols = iconCount > 9 ? 5 : 3;
  const rows = iconCount > 9 ? Math.ceil(iconCount / 5) : 3;
  const tilePaths = await splitSheetIntoTiles(original, cols, rows);

  const cutStartP = pollMax + 4;
  const cutEndP = progressMax;
  const tiles: TilePair[] = [];
  for (let i = 0; i < tilePaths.length; i++) {
    const pct = cutStartP + Math.round(((cutEndP - cutStartP) * (i + 1)) / tilePaths.length);
    onProgress?.(pct, `智能抠图 ${i + 1}/${tilePaths.length}…`);
    const rawCutout = await removeBackground(tilePaths[i], davinciApiKey);
    const cutout = rawCutout ? await trimToContent(rawCutout) : undefined;
    tiles.push({ original: tilePaths[i], cutout: cutout ?? undefined });
  }

  onProgress?.(progressMax, "图片已保存");
  return { original, tiles };
}

// ── SSE API handler ──

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  const body = await req.json().catch(() => null);
  if (!body) {
    return new Response(
      JSON.stringify({ error: "无效请求" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const { theme, count = 1, apiKey, davinciApiKey, previousElements = [], elementsOverride = [], extraPrompt = "", rawPrompt = "" } = body as {
    theme?: string;
    count?: number;
    apiKey?: string;
    davinciApiKey?: string;
    previousElements?: string[];
    elementsOverride?: string[];
    extraPrompt?: string;
    rawPrompt?: string;
  };

  const normalizedTheme = theme?.trim();
  if (!normalizedTheme) {
    return new Response(
      JSON.stringify({ error: "请输入主题名称" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const imageCount = Math.max(1, Math.min(4, Math.round(count)));
  const totalImages = imageCount;
  const requestedElements = Array.isArray(elementsOverride)
    ? elementsOverride.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const singleSheetMode = requestedElements.length > 0;
  const totalElements = Math.max(totalImages * ELEMENTS_PER_IMAGE, requestedElements.length);

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: Record<string, unknown>) => {
        if (closed) return;
        try {
          const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(msg));
        } catch {
          closed = true;
        }
      };

      try {
        console.log(`[POST] 开始: theme="${normalizedTheme}", count=${imageCount}, totalImages=${totalImages}, totalElements=${totalElements}, prevElements=${previousElements.length}`);

        let elements: string[];

        if (requestedElements.length > 0) {
          elements = requestedElements;
          console.log(`[POST] 使用外部传入关键词: ${elements.length} 个`);
          send("progress", { percent: 25, label: "使用链路规划好的关键词" });
        } else {
          const cached = keywordCache.get(normalizedTheme);
          if (cached && Date.now() - cached.ts < KEYWORD_CACHE_TTL && cached.elements.length >= totalElements) {
            elements = cached.elements.slice(0, totalElements);
            console.log(`[POST] 命中关键词缓存: 复用 ${elements.length} 个`);
            send("progress", { percent: 25, label: "复用上次关键词（跳过拆分）" });
          } else {
            send("progress", { percent: 5, label: `分析主题 · 拆分 ${totalElements} 个关键词…` });
            const result = await analyzeTheme(normalizedTheme, apiKey, previousElements, totalElements);
            elements = result.elements;
            keywordCache.set(normalizedTheme, { elements, ts: Date.now() });
            console.log(`[POST] 关键词拆分完成: 得到 ${elements.length} 个（已缓存）`);
          }
        }

        const elementBatches: string[][] = [];
        if (singleSheetMode) {
          elementBatches.push(elements);
        } else {
          for (let i = 0; i < totalImages; i++) {
            const start = i * ELEMENTS_PER_IMAGE;
            const batch = elements.slice(start, start + ELEMENTS_PER_IMAGE);
            if (batch.length > 0) elementBatches.push(batch);
          }
          while (elementBatches.length < totalImages) {
            elementBatches.push(elements.slice(0, Math.min(ELEMENTS_PER_IMAGE, elements.length)));
          }
        }

        const useRawPrompt = rawPrompt.trim().length > 0;
        const firstPrompt = useRawPrompt ? rawPrompt.trim() : buildThemeIconPrompt(normalizedTheme, elementBatches[0], extraPrompt);

        send("progress", {
          percent: 30,
          label: singleSheetMode
            ? `已整理 ${elements.length} 个图标为单张整版输出`
            : `已拆分 ${elementBatches.length} 组关键词`,
        });
        send("progress", { percent: 35, label: "准备参考图…" });
        await getRefImage();
        send("progress", { percent: 42, label: "参考图就绪" });

        // ── Step 3: Generate images (partial success allowed) ──
        const imgProgressArr = new Array(totalImages).fill(45);
        const imagePromises: Promise<{ original: string; tiles: TilePair[] }>[] = [];
        let slotIdx = 0;

        for (let i = 0; i < imageCount; i++) {
          const idx = slotIdx;
          const batch = elementBatches[slotIdx];
          const imgPrompt = useRawPrompt ? rawPrompt.trim() : buildThemeIconPrompt(normalizedTheme, batch, extraPrompt);
          slotIdx++;

          const slotMin = 45;
          const slotMax = 92;
          const onSlotProgress: ProgressCallback = (p, label) => {
            const mapped = Math.round(slotMin + ((p - slotMin) / (slotMax - slotMin)) * (slotMax - slotMin));
            imgProgressArr[idx] = Math.max(imgProgressArr[idx], Math.min(mapped, slotMax));
            const minP = Math.min(...imgProgressArr);
            send("progress", { percent: minP, label });
          };

          imagePromises.push(
            generateOneImage(imgPrompt, batch.length, davinciApiKey, onSlotProgress, slotMin, slotMax),
          );
        }

        send("progress", {
          percent: 45,
          label: singleSheetMode
            ? `开始生成 1 张图片（包含 ${elements.length} 个图标）…`
            : `开始生成 ${totalImages} 张图片（每张 9 个图标）…`,
        });

        const settled = await Promise.allSettled(imagePromises);
        const results: { original: string; tiles: TilePair[] }[] = [];
        const failedReasons: string[] = [];

        for (const r of settled) {
          if (r.status === "fulfilled") {
            results.push(r.value);
          } else {
            failedReasons.push(r.reason instanceof Error ? r.reason.message : "生图失败");
          }
        }

        if (results.length === 0) {
          throw new Error(failedReasons[0] || "所有图片生成失败");
        }

        const imageUrls = results.map((r) => r.original);
        const cutoutUrls = results.map((r) => r.original);
        const tileData = results.map((r) => r.tiles.map((t) => ({
          original: t.original,
          cutout: t.cutout,
        })));

        let warning: string | undefined;
        if (failedReasons.length > 0) {
          const uniqueReason = Array.from(new Set(failedReasons))[0];
          warning = `${failedReasons.length} 张图片生成失败（${uniqueReason}），成功 ${results.length} 张`;
          console.log(`[POST] 部分成功: ${results.length}/${totalImages}, 失败原因: ${uniqueReason}`);
        } else if (requestedElements.length === 0) {
          keywordCache.delete(normalizedTheme);
          console.log(`[POST] 全部成功: ${results.length} 张，清除关键词缓存`);
        }

        send("progress", { percent: 95, label: warning ? `${results.length} 张已保存` : "所有图片已保存" });

        send("result", {
          theme: normalizedTheme,
          elements,
          prompt: firstPrompt,
          imageUrls,
          cutoutUrls,
          tileData,
          imageUrl: imageUrls[0],
          downloadUrl: imageUrls[0],
          ...(warning ? { warning } : {}),
        });

        send("progress", { percent: 100, label: "完成" });
        send("done", {});
      } catch (error) {
        const message = error instanceof Error ? error.message : "生成失败";
        console.error(`[POST] 流程出错: ${message}`);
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
