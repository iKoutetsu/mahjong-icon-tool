// 节日主页·主视觉方向推导 (Opus 4.8 调用)
//
// 流程: theme → Opus → { dirA: {name, elements}, dirB: {name, elements} }
//   - dirA / dirB: 该主题下两个不同的主视觉方向 (例: 万圣节 → "魔法 / 南瓜城堡")
//   - elements: 该方向下 10 个具体节日元素 (全部实物名词, 不含色调词), 用于喂给 nano-pro 的 prompt
//
// 模型: 默认 "claude-opus-4-5", 可用 env FESTIVAL_HOME_DIRECTION_MODEL 覆盖.
// 不开思考模式 (用户要求): 走纯文本生成路径, 不带 thinking/reasoning 参数.

import { getOpenAICompatibleClient } from "@/lib/openai-client";

export type FHDirection = {
  name: string; // 主视觉方向名称, 例: "玫瑰" / "魔法" / "南瓜城堡"
  elements: string[]; // 10 个该方向下的具体节日元素 (全部实物名词, 不含色调), 例: ["玫瑰花", "绿叶", "戒指", ..., "红酒杯"]
};

export type FHDirectionPair = {
  dirA: FHDirection;
  dirB: FHDirection;
};

// Learnings 代理 (llm-proxy.learnings.ai) 实际可用的 Opus 4.8 模型名 = "claude-opus-4.8".
// 用 /v1/models 查到的名字, 不要再瞎猜. 可用 env FESTIVAL_HOME_DIRECTION_MODEL 覆盖.
const DEFAULT_MODEL =
  process.env.FESTIVAL_HOME_DIRECTION_MODEL?.trim() || "claude-opus-4.8";

function extractJson(t: string): string {
  const s = t.trim();
  if (s.startsWith("{") && s.endsWith("}")) return s;
  const a = s.indexOf("{"),
    b = s.lastIndexOf("}");
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
}

export async function deriveFestivalHomeDirections(
  theme: string,
  apiKey?: string,
  previousDirections?: string[],
): Promise<FHDirectionPair> {
  const client = getOpenAICompatibleClient(apiKey);
  if (!client) {
    throw new Error(
      "未配置 Learnings/OpenAI API Key, 无法用 Opus 4.8 推导方向. 请先在右上角登录填写 Learnings API Key.",
    );
  }

  // 去重: 历史已用过的方向名, 本次必须给出全新的方向, 不能重复.
  const usedDirs = (previousDirections || [])
    .map((d) => d.trim())
    .filter((d) => d.length > 0);

  const userPrompt = [
    `你是一位资深节日设计策划师, 帮我为节日主题"${theme}"推导出两个不同的主视觉方向, 每个方向再给出正好 10 个具体的节日元素 (全部是实物名词, 不含色调/颜色词, 用于喂给 AI 绘图).`,
    ``,
    `要求:`,
    `1. 两个方向必须是该主题下截然不同的子方向, 视觉风格要拉开. 例 (元素数量仅示意, 实际每个方向要凑满 10 个):`,
    `   · 主题"万圣节" → 方向A="魔法 (萌系小女巫/魔法棒/星星/大锅/扫把/药水瓶/黑猫/水晶球/月亮/魔法书)" + 方向B="南瓜城堡 (笑脸南瓜灯/糖果/卡通小幽灵/可爱蝙蝠/城堡剪影/蜘蛛网/糖果袋/南瓜马车/枯叶/木牌)"`,
    `   · 主题"花卉" → 方向A="玫瑰 (玫瑰花/绿叶/花瓣/戒指/蜡烛/电话/情书/丝带/花篮/红酒杯)" + 方向B="紫丁香 (紫丁香/紫丁花瓣/绿叶/蜡烛/信封/蝴蝶/花瓶/藤蔓/羽毛笔/小鸟)"`,
    `   · 主题"圣诞节" → 方向A="圣诞老人 (圣诞老人/驯鹿/雪橇/礼物盒/铃铛/拐杖糖/圣诞袜/姜饼人/彩灯/烟囱)" + 方向B="冰雪森林 (雪人/松树/雪花/糖果手杖/冰晶/驯鹿/松果/木屋/星星/围巾)"`,
    ``,
    `2. 每个方向 elements 数组里正好 10 个元素, 每个元素 2-6 个字, 必须全部是【具体的节日物品 / 角色 / 符号】.`,
    `   ⚠ 严禁出现任何"色调 / 颜色 / 色系"类的抽象词 (如 "紫色调" / "红色调" / "暖色调" / "蓝白调"). 原因: 这类词会让绘图模型把整张图的灰色背景底也染上颜色, 破坏垫图的灰底结构. 只列实物名词.`,
    ``,
    `3. 元素必须跟方向名强相关, 不能列与该方向无关的通用物品.`,
    ``,
    `4. 元素之间不重复.`,
    ...(usedDirs.length
      ? [
          ``,
          `5. 【去重·重要】以下方向是该主题之前已经用过的, 本次必须给出【全新的、与它们都不同】的两个方向, 严禁重复或换皮 (近义/同物不同名也算重复):`,
          `   已用过的方向: ${usedDirs.join("、")}`,
        ]
      : []),
    ``,
    `严格输出 JSON, 不要代码块, 不要任何解释:`,
    `{"dirA":{"name":"...", "elements":["...", "..."]}, "dirB":{"name":"...", "elements":["...", "..."]}}`,
    ``,
    `主题: ${theme}`,
  ].join("\n");

  console.log(
    `[deriveDirections] model=${DEFAULT_MODEL} theme="${theme}" 已用方向(${usedDirs.length}): ${usedDirs.join("、") || "(无)"}`,
  );

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 60_000);
  let raw = "";
  try {
    const completion = await client.chat.completions.create(
      {
        model: DEFAULT_MODEL,
        temperature: 0.7,
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: userPrompt }],
          },
        ],
      },
      { signal: ac.signal },
    );
    raw = completion.choices[0]?.message?.content?.trim() || "";
  } finally {
    clearTimeout(timer);
  }

  if (!raw) {
    throw new Error("Opus 返回空内容");
  }

  let parsed: Partial<{
    dirA: Partial<FHDirection>;
    dirB: Partial<FHDirection>;
  }>;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch (err) {
    throw new Error(
      `Opus 返回的 JSON 解析失败: ${err instanceof Error ? err.message : String(err)}. 原文: ${raw.slice(0, 300)}`,
    );
  }

  const normalize = (d: Partial<FHDirection> | undefined, fallbackName: string): FHDirection => {
    const name = d?.name?.toString().trim() || fallbackName;
    const elements = Array.isArray(d?.elements)
      ? (d!.elements as unknown[])
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim())
      : [];
    if (elements.length < 6) {
      throw new Error(
        `方向"${name}"的 elements 数量不足 (got ${elements.length}, expected 10)`,
      );
    }
    return { name, elements: elements.slice(0, 10) };
  };

  return {
    dirA: normalize(parsed.dirA, "方向A"),
    dirB: normalize(parsed.dirB, "方向B"),
  };
}

// 把 FHDirection 渲染成 prompt 模板里要的字符串格式
//   "玫瑰方向（玫瑰花、绿叶、花瓣、戒指、蜡烛、电话、情书、红色调）"
export function formatDirection(d: FHDirection): string {
  return `${d.name}方向（${d.elements.join("、")}）`;
}

// 一次推导出 N 个【互不相同】的方向 (每个仍 10 元素).
//   用途: 节日主页"生成 N 张 = N 个不同方向" (2026-06-02).
//   - n 必须 >=1; 实际业务里是 2/4/6.
//   - previousDirections: 历史已用过的方向, 本次必须全部避开.
//   - 返回的 N 个方向彼此也不能重复.
export async function deriveFestivalHomeDirectionsN(
  theme: string,
  n: number,
  apiKey?: string,
  previousDirections?: string[],
): Promise<FHDirection[]> {
  const count = Math.max(1, Math.floor(n));
  const client = getOpenAICompatibleClient(apiKey);
  if (!client) {
    throw new Error(
      "未配置 Learnings/OpenAI API Key, 无法用 Opus 4.8 推导方向. 请先在右上角登录填写 Learnings API Key.",
    );
  }

  const usedDirs = (previousDirections || [])
    .map((d) => d.trim())
    .filter((d) => d.length > 0);

  const userPrompt = [
    `你是一位资深节日设计策划师, 帮我为节日主题"${theme}"推导出【正好 ${count} 个互不相同】的主视觉方向, 每个方向再给出正好 10 个具体的节日元素 (全部是实物名词, 不含色调/颜色词, 用于喂给 AI 绘图).`,
    ``,
    `要求:`,
    `1. ${count} 个方向必须是该主题下截然不同的子方向, 视觉风格彼此拉开, 不能换皮 (近义/同物不同名也算重复). 例 (仅示意):`,
    `   · 主题"圣诞节" → "圣诞老人 / 冰雪森林 / 姜饼烘焙屋 / 胡桃夹子童话 / 北欧极光 / 驯鹿雪橇"`,
    `   · 主题"万圣节" → "萌系魔法 / 南瓜城堡 / 糖果派对 / 小幽灵舞会 / 黑猫女巫 / 木乃伊乐园"`,
    ``,
    `2. 每个方向 elements 数组里正好 10 个元素, 每个元素 2-6 个字, 必须全部是【具体的节日物品 / 角色 / 符号】.`,
    `   ⚠ 严禁出现任何"色调 / 颜色 / 色系"类的抽象词 (如 "紫色调" / "暖色调"). 原因: 这类词会让绘图模型把整张图的灰色背景底也染上颜色, 破坏垫图的灰底结构. 只列实物名词.`,
    ``,
    `3. 元素必须跟方向名强相关; 元素之间不重复; 不同方向之间元素也尽量不重复.`,
    ...(usedDirs.length
      ? [
          ``,
          `4. 【去重·重要】以下方向是该主题之前已经用过的, 本次 ${count} 个方向必须【全部避开】, 不能重复或换皮:`,
          `   已用过的方向: ${usedDirs.join("、")}`,
        ]
      : []),
    ``,
    `严格输出 JSON, 不要代码块, 不要任何解释:`,
    `{"directions":[{"name":"...","elements":["...", "..."]}, ... 共 ${count} 个]}`,
    ``,
    `主题: ${theme}`,
  ].join("\n");

  console.log(
    `[deriveDirectionsN] model=${DEFAULT_MODEL} theme="${theme}" n=${count} 已用方向(${usedDirs.length}): ${usedDirs.join("、") || "(无)"}`,
  );

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 90_000);
  let raw = "";
  try {
    const completion = await client.chat.completions.create(
      {
        model: DEFAULT_MODEL,
        temperature: 0.8,
        messages: [{ role: "user", content: [{ type: "text", text: userPrompt }] }],
      },
      { signal: ac.signal },
    );
    raw = completion.choices[0]?.message?.content?.trim() || "";
  } finally {
    clearTimeout(timer);
  }

  if (!raw) throw new Error("Opus 返回空内容");

  let parsed: { directions?: Partial<FHDirection>[] };
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch (err) {
    throw new Error(
      `Opus 返回的 JSON 解析失败: ${err instanceof Error ? err.message : String(err)}. 原文: ${raw.slice(0, 300)}`,
    );
  }

  const rawDirs = Array.isArray(parsed.directions) ? parsed.directions : [];
  const normalizeOne = (d: Partial<FHDirection> | undefined, idx: number): FHDirection => {
    const name = d?.name?.toString().trim() || `方向${idx + 1}`;
    const elements = Array.isArray(d?.elements)
      ? (d!.elements as unknown[])
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .map((x) => x.trim())
      : [];
    if (elements.length < 6) {
      throw new Error(`方向"${name}"的 elements 数量不足 (got ${elements.length}, expected 10)`);
    }
    return { name, elements: elements.slice(0, 10) };
  };

  const dirs = rawDirs.map((d, i) => normalizeOne(d, i));
  if (dirs.length < count) {
    throw new Error(`Opus 只返回了 ${dirs.length} 个方向, 不足 ${count} 个`);
  }
  return dirs.slice(0, count);
}
