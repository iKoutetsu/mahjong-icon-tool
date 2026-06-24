// 节日主页·画布坐标系统
//
// 单一坐标系 = base 图原始像素 (473 × 1024).
// 所有 zone 坐标都基于这个坐标系, AI 生成的装饰最终都要 resize/crop 到 zone 内合成.
//
// 数据来源 (2026-05-27 用户提供 14 张定位素材):
//   public/festival-home-base-assets/01..14*.png
//
// 提取脚本 (像素级 bbox 自动扫描, 不用肉眼估):
//   scripts/extract-festival-home-coords.mjs
//
// 后续每次 base 图改版, 只要重跑脚本即可同步坐标.
//
// ─── 关键设计原则 ───────────────────────────────────────
// 1. base 图 (01) = 永远在最底层
// 2. 节日装饰 = AI 生成 → 抠掉棕色背景 → 按 zone 坐标合成 (中间层)
// 3. LOGO (03) = 永远在节日装饰之上 (固定位置/尺寸, 不能被字母遮)
// 4. top-layer UI (05) = 永远最顶层 (panda 头像 / x99 / 设置按钮 / Level / Journey, 不被装饰盖)
// 5. 例外: button-deco-zone (06) 是个特例 — 装饰允许搭在 Level 按钮左上角
// 6. 吊饰 = 锚定 rope 尾端 (rope 是固定资产, 不生图)
// ────────────────────────────────────────────────────────

// ── 画布 ────────────────────────────────────────────────
//
// 双坐标系系统:
//
//   - 工作画布 (workW × workH) = 473 × 1024  → 用于前端预览合成、coords 计算
//     来源: 01-base-bg.png (Cursor 聊天 JPEG 缩水版)
//
//   - 真实画布 (realW × realH) = 1080 × 2338 → 用于最终输出/PSD 模板
//     来源: 用户磁盘 (D:\Desktop\03和05\) 上传的真透明 PNG, 设计稿原始尺寸
//     03-logo-asset = 1080 × 600
//     05-top-layer-ui = 1080 × 2338 (跟真实画布同尺寸)
//
//   比例系数 SCALE = realW / workW = 1080 / 473 ≈ 2.2833
//             (也 = realH / workH = 2338 / 1024 ≈ 2.2832, 比例一致)
//
//   合成时:
//     - 工作画布用 base bg (473×1024)
//     - LOGO 真资产 1080×600 → 缩放到 (340, ~189) 贴到 (67, 128)
//     - UI 真资产 1080×2338 → 缩放到 (473, 1024) 贴到 (0, 0)
//
export const FH_CANVAS = {
  w: 473,
  h: 1024,
  realW: 1080,
  realH: 2338,
  scale: 1080 / 473, // ≈ 2.2833
} as const;

// ── 关键色值 (chroma-key 用) ────────────────────────────
// 用户精确给出 (2026-05-27):
export const FH_COLORS = {
  // 主棕色 — 顶部/LOGO/吊饰/按钮/粒子设计区背景
  brownMain: "#6d3c18",
  brownMainRGB: [0x6d, 0x3c, 0x18] as const,
  // 深棕色 — 底部设计区背景 (故意更深, 避免抢上方 Level/Journey 按钮的视觉)
  brownDeep: "#3d1705",
  brownDeepRGB: [0x3d, 0x17, 0x05] as const,
  // 白色禁绘 — 抠图时直接去掉
  whiteForbid: "#ffffff",
  whiteForbidRGB: [0xff, 0xff, 0xff] as const,
  // 抠图容差 (经验值, 后续可调)
  chromaTolerance: 12,
} as const;

// ── Zone 元数据 ─────────────────────────────────────────
// 每个 zone:
//   - bbox: 像素矩形 (x, y, w, h, x2, y2) 都是 base 坐标系
//   - layer: 决定合成顺序 (越大越上层)
//   - decorated: 是否允许节日装饰进入 (UI/LOGO 这种 = false)
//   - aspect: 子图建议比例 (生图时给 AI 用)
//   - notes: 设计文档里的关键约束
export type FHZone = {
  id: string;
  cn: string;
  bbox: { x: number; y: number; w: number; h: number; x2: number; y2: number };
  layer: number;
  decorated: boolean;
  notes: string;
};

// 顶部设计区 — 全宽棕色横条, 装饰从左右两角往中间延伸, 不能溢出
export const FH_TOP_DESIGN: FHZone = {
  id: "top-design",
  cn: "顶部设计区",
  bbox: { x: 0, y: 0, w: 473, h: 189, x2: 472, y2: 188 },
  layer: 20,
  decorated: true,
  notes:
    "全宽 473×189. 装饰贴上边/左边/右边, 下方留白 (不要撑满). 左角和右角内容做差异.",
};

// LOGO 位置 — 固定木牌 + Vita MAHJONG 字母, 字母绝对不能遮
export const FH_LOGO: FHZone = {
  id: "logo",
  cn: "LOGO区",
  bbox: { x: 67, y: 128, w: 340, h: 144, x2: 406, y2: 271 },
  layer: 40, // 在装饰之上, 在 top-layer-ui 之下
  decorated: false,
  notes:
    "LOGO 原图 1024×568, 等比例缩放到 340×约189 高 (>144 会裁切), 或缩到 257×144 宽 (居中放). " +
    "字母绝对不能遮; 木质边框允许被'佩戴感'装饰物覆盖 (帽子/围巾/挂饰).",
};

// 吊饰 — 锚定在两根固定吊绳的末端, 左右对称
export const FH_HANGING_LEFT: FHZone = {
  id: "hanging-left",
  cn: "左吊饰",
  bbox: { x: 0, y: 280, w: 35, h: 88, x2: 34, y2: 367 },
  layer: 30,
  decorated: true,
  notes:
    "顶部要触碰左 rope 末端 (rope x≈22, y2=287). 不出屏左边. 节日小挂件造型, 顶部需有自然挂点.",
};
export const FH_HANGING_RIGHT: FHZone = {
  id: "hanging-right",
  cn: "右吊饰",
  bbox: { x: 432, y: 278, w: 33, h: 90, x2: 464, y2: 367 },
  layer: 30,
  decorated: true,
  notes:
    "顶部要触碰右 rope 末端 (rope x≈450, y2=287). 不出屏右边. 跟左吊饰造型不同但呼应.",
};

// 按钮装饰区 — Level 25 按钮 + 左右两侧装饰带 (装饰会超出按钮本体)
// 详细规则:
//   - 按钮主体不能被装饰覆盖中央 (但可被装饰从左/右角伸进来)
//   - 装饰资产画布 = 900 × 256 (用户规范), 装饰可放在 LEFT/RIGHT 走廊内
//   - 红色禁绘区 3 段 (在 900×256 资产坐标系内):
//       上: x=236-735, y=0-42   (顶部禁绘条, 防装饰太上)
//       中: x=170-729, y=61-231 (核心按钮区, 装饰禁入)
//       下: x=0-899,   y=241-255(底部禁绘条, 防装饰太下)
//   - 即装饰只能放在左走廊 (x=0-170, y=0-240) 和右走廊 (x=730-900, y=0-240)
export const FH_BUTTON: FHZone = {
  id: "button",
  cn: "按钮区",
  bbox: { x: 80, y: 736, w: 314, h: 102, x2: 393, y2: 837 },
  layer: 50,
  decorated: true,
  notes:
    "Level 25 橙色长椭圆按钮 + 左右装饰带 (装饰会超出按钮本体). " +
    "装饰严禁覆盖按钮文字中央; 只能伸进按钮的左/右角.",
};

// 按钮装饰禁绘子区 (资产 900×256 坐标系)
export const FH_BUTTON_DECO_ASSET = {
  canvasW: 900,
  canvasH: 256,
  forbidRects: [
    { id: "top", x: 236, y: 0, w: 500, h: 43 },
    { id: "middle", x: 170, y: 61, w: 560, h: 171 },
    { id: "bottom", x: 0, y: 241, w: 900, h: 15 },
  ],
  // 允许装饰区 (推算 = 总画布 - 禁绘区)
  allowedRects: [
    { id: "left-corridor", x: 0, y: 0, w: 170, h: 240 },
    { id: "right-corridor", x: 730, y: 0, w: 170, h: 240 },
  ],
} as const;

// 底部设计区 — 全宽棕色横条, 装饰贴下边/左边/右边, 上方留白
export const FH_BOTTOM_DESIGN: FHZone = {
  id: "bottom-design",
  cn: "底部设计区",
  bbox: { x: 0, y: 840, w: 473, h: 184, x2: 472, y2: 1023 },
  layer: 20,
  decorated: true,
  notes:
    "全宽 473×184. 装饰贴下边/左边/右边, 上方留白. 场景化大元素, 左右两侧分布不同.",
};

// 永久最顶层 UI mask — 头像/x99/三按钮/Level按钮/Journey按钮全在里面
// 注意: 这个 zone 不"放装饰", 它是个 mask, 用来防止装饰侵入 UI 控件位置
export const FH_TOP_LAYER_UI: FHZone = {
  id: "top-layer-ui",
  cn: "永久顶层UI",
  bbox: { x: 9, y: 16, w: 458, h: 922, x2: 466, y2: 937 },
  layer: 100,
  decorated: false,
  notes:
    "包含: panda 头像 / x99 叶子 / 右上 3 个圆按钮 / Level 按钮 / Journey 按钮. " +
    "节日装饰一律不能覆盖这里 (按钮区例外 — 只允许装饰压 Level 按钮左上角).",
};

// 吊绳 — 固定资产, 不生图. 左右两根复用同一份单根 PNG (12×651, 真透明)
// 资产 = public/festival-home-base-assets/15-rope-asset.png
// 该单根资产真实内容 bbox = (0, 0, 8, 650), 即 8px 宽 × 650px 高
export const FH_ROPE_ASSET = {
  path: "/festival-home-base-assets/15-rope-asset.png",
  canvasW: 12,
  canvasH: 651,
  contentBBox: { x: 0, y: 0, w: 8, h: 650 },
} as const;

export const FH_ROPE_LEFT = {
  id: "rope-left",
  cn: "左吊绳",
  bbox: { x: 17, y: 0, w: 11, h: 288, x2: 27, y2: 287 },
  centerX: 22,
  endY: 287,
};
export const FH_ROPE_RIGHT = {
  id: "rope-right",
  cn: "右吊绳",
  bbox: { x: 448, y: 0, w: 5, h: 288, x2: 452, y2: 287 },
  centerX: 450,
  endY: 287,
};

// 所有装饰 zone 的有序列表 (按 layer 升序, 合成时按这个顺序贴)
export const FH_DECORATED_ZONES: FHZone[] = [
  FH_TOP_DESIGN,
  FH_BOTTOM_DESIGN,
  FH_HANGING_LEFT,
  FH_HANGING_RIGHT,
  FH_BUTTON,
];

// 全部 zone (含 UI/LOGO, 给 mask 校验用)
export const FH_ALL_ZONES: FHZone[] = [
  FH_TOP_DESIGN,
  FH_BOTTOM_DESIGN,
  FH_HANGING_LEFT,
  FH_HANGING_RIGHT,
  FH_BUTTON,
  FH_LOGO,
  FH_TOP_LAYER_UI,
];

// ── 资产路径 ────────────────────────────────────────────
//
// 2026-05-27 update: 03 和 05 已替换为真透明 PNG (用户从 D:\Desktop 提供).
//   - 03-logo-asset.png: 1080 × 600, 4ch, hasAlpha=true ✓
//   - 05-top-layer-ui.png: 1080 × 2338, 4ch, hasAlpha=true ✓
//   - 12-rope-coords.png: 仍是 JPEG, 但 15-rope-asset.png 是真透明可用, 12 只作位置参考
//   - 01-base-bg.png: 仍是 473×1024 JPEG (没大问题, 因为只作背景)
//
export const FH_ASSETS = {
  // === 用于最终合成 (核心) ===
  baseBg: "/festival-home-base-assets/01-base-bg.png", // 底层背景 (473×1024 JPEG, OK)
  logoAsset: "/festival-home-base-assets/03-logo-asset.png", // LOGO ✓ 1080×600 透明 PNG
  topLayerUi: "/festival-home-base-assets/05-top-layer-ui.png", // 顶层 UI ✓ 1080×2338 透明 PNG
  ropeAsset: "/festival-home-base-assets/15-rope-asset.png", // 单根吊绳 ✓ 12×651 透明 PNG

  // === 按钮装饰参考 (新, 全部 ✓透明 PNG) ===
  buttonDecoExampleFlower: "/festival-home-base-assets/16-button-deco-example-flower.png",
  buttonDecoExampleMedal: "/festival-home-base-assets/17-button-deco-example-medal.png",
  decoPositionExample: "/festival-home-base-assets/18-deco-position-example.png",
  buttonDecoZoneMask: "/festival-home-base-assets/19-button-deco-zone-mask.png",
  buttonDecoZoneMaskOnly: "/festival-home-base-assets/20-button-deco-zone-mask-only.png",

  // === 定位参考 (文档/校准用, 不参与合成) ===
  baseWithUiLogo: "/festival-home-base-assets/02-base-with-ui-logo.png",
  logoPosRef: "/festival-home-base-assets/04-logo-position.png",
  buttonZoneRef: "/festival-home-base-assets/06-button-deco-zone.png",
  topZoneRef: "/festival-home-base-assets/07-top-design-zone.png",
  topZoneExample: "/festival-home-base-assets/08-top-design-example.png",
  bottomZoneRef: "/festival-home-base-assets/09-bottom-design-zone.png",
  bottomZoneExample: "/festival-home-base-assets/10-bottom-design-example.png",
  hangingZoneRef: "/festival-home-base-assets/11-hanging-deco-zone.png",
  ropeRef: "/festival-home-base-assets/12-rope-coords.png",
  hangingExample: "/festival-home-base-assets/13-hanging-rope-example.png",
  teaCultureFull: "/festival-home-base-assets/14-tea-culture-full.png",

  // === PSD 模板 (P2, 不直接读, 仅记录路径) ===
  psdTemplate: "d:\\0vita mahjong\\节日工具网页\\主页.psd", // 87 MB
  psdTemplateLong: "d:\\0vita mahjong\\节日工具网页\\主页一镜到底长屏.psd", // 67 MB
} as const;
