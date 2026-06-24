// 节日主页·草图设计阶段提示词模板.
//
// 2026-06-01 v8 (用户精确指定模板, 配合 Opus 推导 dirA/dirB):
//   - 输入: theme + 由 Opus 推导出的 dirA/dirB (含 name + elements[])
//   - 输出: 用户给定的固定模板, 注入 theme + 渲染好的方向字符串
//   - 单垫图模式: 仅传 ref-05.png (上一版用 2 张, 已废)
//
// 历史版本 (v1~v7) 详细注释见 git history.
//
// 关键 Prompt Engineering 经验:
//   1. 抽象词具体化: "禁止发光" 列举 "glow / 光晕 / 星辉 / 高亮亮斑 / 辐射光"
//   2. 关键约束放最前面 / 结尾再重复
//   3. ⌒ 形凹弧 / 角高中低 = 描述整体造型, 不是描边线条 (AI 会误读)

import path from "node:path";
import {
  formatDirection,
  type FHDirectionPair,
} from "./festival-home-direction-deriver";

// 单垫图: 走 nano-pro 时只传 ref-05 (用户提供的灰底+白mock+橙按钮+装饰参考).
export const FESTIVAL_HOME_REF1_PATH = path.join(
  process.cwd(),
  "public",
  "festival-home-refs",
  "ref-05.png",
);
// 兼容旧引用 (redraw API 已切到单垫图, REF2_PATH 不再使用)
export const FESTIVAL_HOME_REF2_PATH = FESTIVAL_HOME_REF1_PATH;

export const FESTIVAL_HOME_REF1_WEB = "/festival-home-refs/ref-05.png";
export const FESTIVAL_HOME_REF2_WEB = FESTIVAL_HOME_REF1_WEB;

export const FESTIVAL_HOME_NANO_PRO_META = {
  asset_id: "nano-pro",
  aspect_ratio: "16:9" as const,
  resolution: "2K" as const,
};

// v8 模板: 用户精确指定. 仅 (主题) / (方向A) / (方向B) 是动态注入, 其余文字 1:1 固定.
export function buildFestivalHomePromptV8(
  theme: string,
  pair: FHDirectionPair,
): string {
  const t = theme.trim();
  const dA = formatDirection(pair.dirA);
  const dB = formatDirection(pair.dirB);
  return [
    `1.参考图1布局规律，仅参考布局、构图、区域划分，不要复制具体元素，将主题改成（${t}）主题，输出一张同尺寸图，左右两张4:5子图横向拼接成16:9。两个4:5子图都是（${t}）主题，但主视觉方向不同：`,
    ` - 左侧子图：${dA}`,
    ` - 右侧子图：${dB}`,
    ``,
    `2.每个4:5子图的6个浅灰色模块，白色区域为禁绘区，从上到下填充节日元素：`,
    `a. 顶部设计区（顶部浅灰色横条）：节日元素从左右两角往中间延伸，以悬挂的方式设计元素，左角和右角内容做出差异。`,
    `b. LOGO区（中央浅灰色面板）：vita mahjong LOGO主体不动，节日主元素围绕LOGO紧凑布置。`,
    `c. 吊饰1（LOGO下方左侧小方块）和吊饰2（右侧小方块）：节日小挂件，两个造型必须不同。`,
    `d. 按钮区（中间橙色长椭圆按钮）：按钮主体不动，在按钮左上角边缘加节日小装饰。`,
    `e. 粒子1-4（4个并列小方块）：4个不同的节日小图标，每个内容都不同。`,
    `f. 底部按钮区（底部浅灰色横条）：无背景的布置节日场景物件，左右两侧分布不同的大元素。`,
    ``,
    `3.禁止`,
    `g. 禁止恐怖、血腥、吓人元素。`,
    `h. 不能新增任何文字（中英文都不行）。`,
    `i. 不能有发光/glow效果。`,
    `j. 所有元素不要外描边/外勾线/outline/stroke，元素边界靠自身色彩区分。`,
  ].join("\n");
}

// 旧的 buildFestivalHomePrompt 兼容签名 (theme, dirA, dirB 字符串). 已废, 但保留以避免 import 链断.
// 内部走 V8 但需要把字符串方向再拆解 — 简化做法: 直接拼到模板里 (不经 Opus).
export function buildFestivalHomePrompt(
  theme: string,
  directionA: string,
  directionB: string,
): string {
  if (!theme.trim()) return "";
  // 把字符串方向当成"已经 formatDirection 过的成品"直接塞进模板.
  // 如果 dirA / dirB 为空, 模板里对应行就显示空, AI 自由发挥.
  const dA = directionA.trim();
  const dB = directionB.trim();
  return [
    `1.参考图1布局规律，仅参考布局、构图、区域划分，不要复制具体元素，将主题改成（${theme.trim()}）主题，输出一张同尺寸图，左右两张4:5子图横向拼接成16:9。两个4:5子图都是（${theme.trim()}）主题，但主视觉方向不同：`,
    ` - 左侧子图：${dA}`,
    ` - 右侧子图：${dB}`,
    ``,
    `2.每个4:5子图的6个浅灰色模块，白色区域为禁绘区，从上到下填充节日元素：`,
    `a. 顶部设计区（顶部浅灰色横条）：节日元素从左右两角往中间延伸，以悬挂的方式设计元素，左角和右角内容做出差异。`,
    `b. LOGO区（中央浅灰色面板）：vita mahjong LOGO主体不动，节日主元素围绕LOGO紧凑布置。`,
    `c. 吊饰1（LOGO下方左侧小方块）和吊饰2（右侧小方块）：节日小挂件，两个造型必须不同。`,
    `d. 按钮区（中间橙色长椭圆按钮）：按钮主体不动，在按钮左上角边缘加节日小装饰。`,
    `e. 粒子1-4（4个并列小方块）：4个不同的节日小图标，每个内容都不同。`,
    `f. 底部按钮区（底部浅灰色横条）：无背景的布置节日场景物件，左右两侧分布不同的大元素。`,
    ``,
    `3.禁止`,
    `g. 禁止恐怖、血腥、吓人元素。`,
    `h. 不能新增任何文字（中英文都不行）。`,
    `i. 不能有发光/glow效果。`,
    `j. 所有元素不要外描边/外勾线/outline/stroke，元素边界靠自身色彩区分。`,
  ].join("\n");
}

// FALLBACK 仍保留为空, 不再硬编码方向兜底 — 出错时让 Opus 报错, 别静默用错方向.
export const FALLBACK_DIRECTIONS: Record<string, { a: string; b: string }> = {};

export const GENERIC_FALLBACK_DIRECTION = {
  a: "",
  b: "",
};
