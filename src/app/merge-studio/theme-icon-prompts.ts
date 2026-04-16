export const NANO_PRO_MODEL_LABEL = "DaVinci Nano Pro";
export const FIXED_NANO_REFERENCE_PATH = "ref-images/nanopro-reference.png";
export const THEME_ICON_RESOLUTION_LABEL = "2K";

export function getSheetAspectRatio(iconCount: number) {
  return iconCount > 9 ? "3:2" : "1:1";
}

function buildElementLines(elements: string[]) {
  return elements.map((item, index) => `${index + 1}. ${item}`).join("\n");
}

export function buildThemeIconPrompt(theme: string, elements: string[], extraPrompt?: string) {
  const iconCount = elements.length;
  return [
    `创建一套（${iconCount}）个全新的（${theme}）主题图标。`,
    `参考图1的风格，2.5D Q版卡通渲染，物体胖乎乎的，造型非常简洁、圆润、非常可爱，像幼儿玩具的造型。物体敦实厚度明显。省略复杂结构，内部无结构线。`,
    `采用斜45度等距视角，画面有明确立体感。`,
    `统一左上角柔和光源，带有明显高光和柔和阴影。`,
    `严格遵循“合成链”的进化与递进逻辑。每个图标的造型都必须不同，不能只是简单地在上一个图标上增加物品。相邻级别图标的左右朝向需要不同。`,
    `请按等级从低到高排列，整体顺序遵循从左到右、从上到下。`,
    `整体颜色鲜艳明快，采用高饱和度糖果色。`,
    extraPrompt?.trim() || "",
    `无黑色描边，通过色彩和光影界定轮廓。`,
    `图标元素描述如下：`,
    buildElementLines(elements),
    `输出要求：`,
    iconCount > 9
      ? `生成 1 张 3:2 横图，容纳全部图标，整体排版清晰，方便后续按顺序切图。`
      : `生成 1 张 1:1 正方形 2K 图，采用 9 宫格版式。`,
    `图标内不能出现任何中文、英文或数字。`,
    `背景保持干净，便于后续抠图。`,
  ].join("\n");
}
