export const NANO_PRO_MODEL_LABEL = "DaVinci Nano Pro";
export const FIXED_NANO_REFERENCE_PATH = "ref-images/nanopro-reference.png";
export const MAHJONG_REFERENCE_PATH = "ref-images/style1.png";
export const THEME_ICON_RESOLUTION_LABEL = "2K";

export function getSheetAspectRatio(iconCount: number) {
  return iconCount > 9 ? "3:2" : "1:1";
}

function buildElementLines(elements: string[]) {
  return elements.map((item, index) => `${index + 1}. ${item}`).join("\n");
}

export function buildThemeIconPrompt(theme: string, elements: string[], extraPrompt?: string, style: number = 1) {
  const iconCount = elements.length;

  if (style === 2) {
    return [
      `创建一套（${iconCount}）个全新的（${theme}）主题图标。`,
      `参考图1的风格，2.5D Q版卡通渲染，物体胖乎乎的，造型非常简洁、圆润、非常可爱，像幼儿玩具的造型。物体敦实厚度明显。省略复杂结构，内部无结构线。`,
      `采用斜45度等距视角，画面有明确立体感。`,
      `统一左上角柔和光源，带有明显高光和柔和阴影。`,
      `严格遵循"合成链"的进化与递进逻辑。每个图标的造型都必须不同，不能只是简单地在上一个图标上增加物品。相邻级别图标的左右朝向需要不同。`,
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

  return [
    `创建一套（${iconCount}）个全新的（${theme}）节日主题图标。`,
    `参考图1中图标的画风和渲染质感（扁平化+微立体、柔和高光、圆润造型），但不要模仿参考图的配色。`,
    `只参考图标本身的绘制风格，不要参考或复制参考图中的麻将牌底、卡片底板、圆角方块等任何背景容器元素。`,
    `只绘制图标物品本身，不要给图标添加任何底板、卡片、方块、圆角矩形等容器背景。`,
    `每个图标必须使用该物品真实的、多样化的颜色，严禁所有图标使用同一种色调。不同图标之间的主色调必须明显不同。`,
    `每个图标是一个独立的${theme}相关物品或符号，造型简洁可爱，辨识度高。`,
    `采用正面或轻微俯视角度，确保图标在小尺寸下也清晰可辨。`,
    `统一光源方向，带有柔和高光和淡阴影，增加质感。`,
    `每个图标造型各不相同，涵盖该节日的多种代表性元素。`,
    `整体色彩丰富多样，每个图标用符合其物品本身特征的颜色，避免全部使用同一色调（如全部金色、全部红色等）。`,
    extraPrompt?.trim() || "",
    `无黑色描边，通过色彩明暗区分轮廓。`,
    `图标元素描述如下：`,
    buildElementLines(elements),
    `输出要求：`,
    iconCount > 9
      ? `生成 1 张 3:2 横图，容纳全部图标，整体排版清晰，方便后续按顺序切图。`
      : `生成 1 张 1:1 正方形 2K 图，采用 9 宫格版式。`,
    `每个图标之间留有明显间隔，便于切图。`,
    `图标内不能出现任何中文、英文或数字。`,
    `严禁绘制麻将牌、卡片底板、圆角方块等容器元素，图标必须是无背景的独立物品。`,
    `背景为纯净的浅色或透明，便于后续抠图。`,
  ].join("\n");
}
