import path from "node:path";

// 节日主页·草图设计阶段固定参数和提示词模板.
//
// 来源: 用户对话指令 (2026-05-19).
// 改动这些会影响节日主页所有生图调用, 改前确认是否真的要全局调整.

// 2 张固定垫图: 走 nano-pro 时同时传给达芬奇 (image1=场景图, image2=UI 底版).
// 物理文件存在 public/festival-home-refs/ 里, 也可通过 web 访问做缩略图.
export const FESTIVAL_HOME_REF1_PATH = path.join(
  process.cwd(),
  "public",
  "festival-home-refs",
  "ref-05.png",
);
export const FESTIVAL_HOME_REF2_PATH = path.join(
  process.cwd(),
  "public",
  "festival-home-refs",
  "ref-06.png",
);

export const FESTIVAL_HOME_REF1_WEB = "/festival-home-refs/ref-05.png";
export const FESTIVAL_HOME_REF2_WEB = "/festival-home-refs/ref-06.png";

// nano-pro 任务参数 (固定, 不由前端覆盖)
export const FESTIVAL_HOME_NANO_PRO_META = {
  asset_id: "nano-pro",
  aspect_ratio: "3:2" as const,
  resolution: "2K" as const,
};

// 提示词模板 — 严格按用户给的原文.
// 注意第二个 "c." 是用户原文 (设计区里 c/d 编号略乱), 不擅自修.
// "生成3版" 也按字面保留, AI 实际能拿到 1 张图, 这里只是给它一个语义提示.
export function buildFestivalHomePrompt(theme: string): string {
  const t = theme.trim();
  return [
    `1.将图1改成（${t}）主题，背景ui保持图2不变，生成3版。`,
    `2.设计区域包括：a.顶部两角（基本对称，一般可以用平铺的叶子，花等简单重复的元素），b.logo周围（紧凑横向构图），c.顶部两侧的小吊坠（设计简单，左右完全对称），c.底部两侧(位置较低，元素不遮挡按钮，左右不对称）d.空中飞舞着小的小元素（例如小花瓣，小叶子等小元素）。e.第一个按钮的左上角有小装饰。`,
    `3.新增元素不能包含文字，不能有发光效果，不能有过于恐怖血腥的元素。`,
  ].join("\n");
}
