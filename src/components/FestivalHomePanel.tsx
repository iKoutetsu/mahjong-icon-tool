"use client";

// ⚠ 节日主页专属 — 从 src/components/WorkflowPanel.tsx 完整复制而来.
//
// 这是节日主页 (festival-home) 的独立工作流面板, 跟节日麻将的 WorkflowPanel 完全隔离:
//   - 组件名 FestivalHomePanel
//   - 内部 moduleId 固定为 "festival-home", storage / IndexedDB key 自动加 festival-home- 前缀
//   - 引用 FestivalHomePsdPreview (复制版), 不引用麻将的 PsdPreview
//   - 所有 API 调用走 /api/festival-home/* (复制版后端)
//
// 维护准则:
//   1. 修改本文件不会影响节日麻将, 反之亦然
//   2. 通用 bug 修复需要两边各改一遍, 不要假设它们自动同步
//   3. 业务逻辑暂时保留节日麻将的麻将牌组业务 (主题词→拆元素→生图→排牌组),
//      后续按节日主页设计文档 (docs/festival-home-design-doc.png) 逐步替换为 6 区域装饰业务
//   4. 复制时间: 2026-05-19, 来源 commit 见 git log

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JSZip from "jszip";
import FestivalHomePsdPreview, { type FestivalHomePsdPreviewHandle } from "./FestivalHomePsdPreview";

export interface FestivalHomePanelProps {
  moduleName?: string;
  davinciLoggedIn: boolean;
}

type TilePairData = { original: string; cutout?: string };
type GenerationResult = {
  theme: string;
  elements: string[];
  prompt: string;
  imageUrl: string;
  downloadUrl: string;
  imageUrls?: string[];
  cutoutUrls?: string[];
  tileData?: TilePairData[][];
  warning?: string;
};

type HistoryItem = GenerationResult & { id: string; createdAt: number };

const API_KEY_STORAGE = "design-ref-studio-apikey";
const DAVINCI_API_KEY_STORAGE = "design-ref-studio-davinci-apikey";
const MAX_HISTORY = 50;

function storageKey(moduleId: string, base: string) {
  return moduleId === "festival" ? base : `${moduleId}-${base}`;
}

// 节日主页·每个 nano-pro 任务出 1 张 3 拼图, 切成 3 张子图;
// 用户选 3/6/9 = 最终子图总数, 实际 nano-pro 任务数 = count/3.
const COUNT_OPTIONS = [3, 6, 9] as const;

function loadHistory(mid: string): HistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const r = localStorage.getItem(storageKey(mid, "theme-icon-generator-history"));
    if (r) return JSON.parse(r);
  } catch {}
  return [];
}
function saveHistory(mid: string, items: HistoryItem[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(mid, "theme-icon-generator-history"), JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {}
}

function loadPrevElements(mid: string): Record<string, string[]> {
  if (typeof window === "undefined") return {};
  try {
    const r = localStorage.getItem(storageKey(mid, "theme-icon-generator-prev-elements"));
    if (r) return JSON.parse(r);
  } catch {}
  return {};
}
function savePrevElements(mid: string, data: Record<string, string[]>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(storageKey(mid, "theme-icon-generator-prev-elements"), JSON.stringify(data));
  } catch {}
}

type DraftSnapshot = { images: string[]; ts: number; label: string; tileTypes?: ("normal" | "gold")[] };

// IndexedDB helpers for draft history (localStorage can't hold base64 images)
// 节日主页用独立的 IndexedDB 数据库, 跟节日麻将完全物理隔离 (即便 store/key 同名也不冲突)
const IDB_NAME = "design-ref-studio-festival-home";
const IDB_STORE = "draft-history";

function getUserIDBKey(mid: string): string {
  if (typeof window === "undefined") return `${mid}_snapshots`;
  const key = localStorage.getItem(DAVINCI_API_KEY_STORAGE)?.trim();
  if (!key) return `${mid}_snapshots`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  }
  return `${mid}_snapshots_${(hash >>> 0).toString(36)}`;
}

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadDraftHistoryAsync(mid: string): Promise<DraftSnapshot[]> {
  if (typeof window === "undefined") return [];
  try {
    const db = await openIDB();
    const idbKey = getUserIDBKey(mid);
    const data: DraftSnapshot[] = await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(idbKey);
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => resolve([]);
    });
    if (data.length > 0) return data;
    if (idbKey !== "snapshots") {
      const legacy: DraftSnapshot[] = await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get("snapshots");
        req.onsuccess = () => resolve(req.result ?? []);
        req.onerror = () => resolve([]);
      });
      if (legacy.length > 0) return legacy;
    }
    return [];
  } catch { return []; }
}

async function saveDraftHistoryAsync(mid: string, items: DraftSnapshot[]) {
  if (typeof window === "undefined") return;
  try {
    const db = await openIDB();
    const idbKey = getUserIDBKey(mid);
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(items.slice(0, 20), idbKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("IDB transaction aborted"));
    });
  } catch (e) { console.warn("saveDraftHistory failed:", e); }
}

function saveDraftHistorySync(mid: string, items: DraftSnapshot[]) {
  if (typeof window === "undefined") return;
  try {
    const db = (indexedDB.open(IDB_NAME, 1) as any).result;
    if (!db) return;
    const idbKey = getUserIDBKey(mid);
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(items.slice(0, 20), idbKey);
  } catch {}
}

function fmtTime(ts: number) {
  const d = new Date(ts),
    p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// P0 — 节日主页只先开放「草图设计」阶段, 后 3 个阶段（草图调整 / 细化 / 资源输出）暂时隐藏.
// 等节日主页业务接入完成（6 区域装饰、双画板 PSD、按区域规范切图）后, 改成 true 逐个开放.
const SHOW_ADVANCED_STAGES = false;

// 节日主页·草图设计阶段的跑图任务 / 批次.
// 每个 nano-pro 任务出 1 张 3 拼图, 后端切成 3 张子图后回填到 savedUrls.
type FHTask = {
  taskId: string;
  status: "pending" | "completed" | "failed";
  savedUrls?: string[]; // 完成后是 3 张切好的子图 URL
  error?: string;
};
type FHBatch = {
  id: string;
  theme: string;
  count: number;  // 用户选的最终子图总数 (3/6/9)
  rounds: number; // count / 3 = nano-pro 任务数
  prompt: string;
  startedAt: number;
  tasks: FHTask[];
};

export default function FestivalHomePanel({ moduleName: _moduleName, davinciLoggedIn }: FestivalHomePanelProps) {
  // 固定 moduleId, 用于复用 storageKey / loadHistory / IDB 等内部函数;
  // 节日主页是独立组件, 不再由外部传入 moduleId.
  const moduleId = "festival-home";

  // 节日主页·草图设计阶段独立 state (不复用麻将的 result/history/draftImages 等).
  // 旧的 handleSubmit 跟 result 体系暂时保留, 给 SHOW_ADVANCED_STAGES 隐藏的 section 3/4/5 兜底.
  //
  // 数据流:
  //   fhBatches = 所有历史 batch (最新在 [0]), localStorage 持久化
  //   fhActiveId = 当前右侧展示的 batch id, 默认最新
  //   fhSelected = 选中的子图 savedUrl 集合 (跨 task, 仅在当前 active batch 内)
  //   fhTaskPage = 当前 active batch 内显示哪一组 (1 task = 3 子图)
  //   fhLightbox = 双击放大查看的图片 URL 数组 + 当前索引
  //   fhHistPage = 历史记录列表的分页
  const [fhBatches, setFhBatches] = useState<FHBatch[]>([]);
  const [fhActiveId, setFhActiveId] = useState<string | null>(null);
  const [fhLoading, setFhLoading] = useState(false);
  const [fhError, setFhError] = useState<string | null>(null);
  const fhPollingRef = useRef(new Set<string>());
  const [fhSelected, setFhSelected] = useState<Set<string>>(new Set());
  const [fhTaskPage, setFhTaskPage] = useState(0);
  const [fhLightbox, setFhLightbox] = useState<{ urls: string[]; idx: number } | null>(null);
  const [fhHistPage, setFhHistPage] = useState(0);
  const [fhConfirmClear, setFhConfirmClear] = useState(false);

  // localStorage 持久化 fhBatches (复用 storageKey: 当 moduleId="festival-home" 时自动加 festival-home- 前缀)
  const FH_HISTORY_KEY = storageKey(moduleId, "fh-batches");

  // mount 时从 localStorage 加载, 并把所有 pending task 重启轮询.
  // 这样刷新页面 / 浏览器抖动断流时, 后端达芬奇还在跑的任务能继续被拾起.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(FH_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as FHBatch[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setFhBatches(parsed);
          setFhActiveId(parsed[0].id);

          // 重启所有 pending task 的轮询
          const apiKey = localStorage.getItem(DAVINCI_API_KEY_STORAGE);
          for (const b of parsed) {
            for (const t of b.tasks) {
              if (t.status === "pending") {
                pollFestivalHomeTask(b.id, t.taskId, apiKey);
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn("[festival-home] 加载历史记录失败:", err);
    }
    // 故意空依赖, 仅 mount 时执行一次. FH_HISTORY_KEY 在 moduleId="festival-home" 下是常量.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 任何时候 fhBatches 变更, 同步到 localStorage (最多保留 50 条, 防膨胀)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(FH_HISTORY_KEY, JSON.stringify(fhBatches.slice(0, 50)));
    } catch (err) {
      console.warn("[festival-home] 保存历史记录失败:", err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fhBatches]);
  const [isCEP, setIsCEP] = useState(false);
  const [theme, setTheme] = useState("");
  const [count, setCount] = useState<number>(3);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const [prevElements, setPrevElements] = useState<Record<string, string[]>>({});
  const [pLabel, setPLabel] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [histPage, setHistPage] = useState(0);
  const [dhPage, setDhPage] = useState(0);

  // Section collapse states
  const [sec1Open, setSec1Open] = useState(true);
  const [sec3Open, setSec3Open] = useState(true);
  const [sec4Open, setSec4Open] = useState(true);

  // Draft adjust section: images imported from split or uploaded
  const [draftImages, setDraftImages] = useState<string[]>([]);
  const [draftChecked, setDraftChecked] = useState<boolean[]>([]);
  // "normal" or "gold" per group (index = group index)
  const [draftTileTypes, setDraftTileTypes] = useState<("normal" | "gold")[]>([]);
  const [draftSorting, setDraftSorting] = useState(false);
  const [draftIconScales, setDraftIconScales] = useState<Record<number, { sx: number; sy: number }>>({});
  const [draftIconOffsets, setDraftIconOffsets] = useState<Record<number, { dx: number; dy: number }>>({});
  const [draftResizing, setDraftResizing] = useState(false);
  type DraftUndoEntry = { images: string[]; checked: boolean[]; tileTypes: ("normal" | "gold")[]; scales?: Record<number, { sx: number; sy: number }>; offsets?: Record<number, { dx: number; dy: number }> };
  const draftUndoStack = useRef<DraftUndoEntry[]>([]);
  const draftRedoStack = useRef<DraftUndoEntry[]>([]);
  const pushDraftUndo = useCallback(() => {
    draftUndoStack.current.push({ images: [...draftImages], checked: [...draftChecked], tileTypes: [...draftTileTypes], scales: { ...draftIconScales }, offsets: { ...draftIconOffsets } });
    if (draftUndoStack.current.length > 200) draftUndoStack.current.shift();
    draftRedoStack.current = [];
  }, [draftImages, draftChecked, draftTileTypes, draftIconScales, draftIconOffsets]);
  const popDraftUndo = useCallback(() => {
    const entry = draftUndoStack.current.pop();
    if (!entry) return;
    draftRedoStack.current.push({ images: [...draftImages], checked: [...draftChecked], tileTypes: [...draftTileTypes], scales: { ...draftIconScales }, offsets: { ...draftIconOffsets } });
    if (draftRedoStack.current.length > 200) draftRedoStack.current.shift();
    setDraftImages(entry.images);
    setDraftChecked(entry.checked);
    setDraftTileTypes(entry.tileTypes);
    if (entry.scales) setDraftIconScales(entry.scales);
    if (entry.offsets) setDraftIconOffsets(entry.offsets);
  }, [draftImages, draftChecked, draftTileTypes, draftIconScales, draftIconOffsets]);
  const popDraftRedo = useCallback(() => {
    const entry = draftRedoStack.current.pop();
    if (!entry) return;
    draftUndoStack.current.push({ images: [...draftImages], checked: [...draftChecked], tileTypes: [...draftTileTypes], scales: { ...draftIconScales }, offsets: { ...draftIconOffsets } });
    if (draftUndoStack.current.length > 200) draftUndoStack.current.shift();
    setDraftImages(entry.images);
    setDraftChecked(entry.checked);
    setDraftTileTypes(entry.tileTypes);
    if (entry.scales) setDraftIconScales(entry.scales);
    if (entry.offsets) setDraftIconOffsets(entry.offsets);
  }, [draftImages, draftChecked, draftTileTypes, draftIconScales, draftIconOffsets]);
  const [draftHistory, setDraftHistory] = useState<DraftSnapshot[]>([]);
  const restoreSnapshot = useCallback((snap: DraftSnapshot) => {
    // Auto-save current before replacing
    const curFilled = draftImages.filter(Boolean);
    if (curFilled.length > 0) {
      const curImgs = [...draftImages];
      const alreadySaved = draftHistory.length > 0 && draftHistory[0].images.length === curImgs.length && draftHistory[0].images.every((v, i) => v === curImgs[i]);
      if (!alreadySaved) {
        setDraftHistory((p) => [{ images: curImgs, tileTypes: [...draftTileTypes], ts: Date.now(), label: "自动备份" }, ...p].slice(0, 20));
      }
    }
    const imgs = [...snap.images];
    while (imgs.length > 0 && !imgs[imgs.length - 1]) imgs.pop();
    const types = snap.tileTypes ? [...snap.tileTypes] : [];
    const minLen = types.length * 3;
    while (imgs.length < minLen) imgs.push("");
    setDraftImages(imgs);
    setDraftChecked(new Array(imgs.length).fill(false));
    setDraftTileTypes(types);
  }, [draftImages, draftTileTypes, draftHistory]);
  const draftHistLoaded = useRef(false);
  const draftHistoryRef = useRef(draftHistory);
  draftHistoryRef.current = draftHistory;
  const [draftHistBackup, setDraftHistBackup] = useState<DraftSnapshot[] | null>(null);
  const [showUndoClear, setShowUndoClear] = useState(false);
  const [confirmClearDraft, setConfirmClearDraft] = useState(false);
  const [confirmClearSketch, setConfirmClearSketch] = useState(false);
  const [dhOpen, setDhOpen] = useState(false);
  const [histPreview, setHistPreview] = useState<DraftSnapshot | null>(null);
  const [editingHistTs, setEditingHistTs] = useState<number | null>(null);
  const [editingHistLabel, setEditingHistLabel] = useState("");
  const [hpZoom, setHpZoom] = useState(1);
  const [hpPan, setHpPan] = useState({ x: 0, y: 0 });
  const hpZoomRef = useRef(1);
  const hpPanRef = useRef({ x: 0, y: 0 });
  const hpContainerRef = useRef<HTMLDivElement>(null);
  const hpContentRef = useRef<HTMLDivElement>(null);

  // Refine section
  type RefineItem = { original: string; cutout: string; origFile?: string; cutFile?: string };
  const [refineItems, setRefineItems] = useState<RefineItem[]>([]);
  const [refineChecked, setRefineChecked] = useState<boolean[]>([]);
  const [refineItemTypes, setRefineItemTypes] = useState<("normal" | "gold")[]>([]);
  const [refineProcessing, setRefineProcessing] = useState(false);
  const [refineProgress, setRefineProgress] = useState("");
  const [refinePct, setRefinePct] = useState(0);
  const refineAbort = useRef<AbortController | null>(null);
  const [refineRetryData, setRefineRetryData] = useState<string[] | null>(null);
  const [refinePreview, setRefinePreview] = useState<number | null>(null);
  const [refineCtxMenu, setRefineCtxMenu] = useState<{ x: number; y: number; idx: number } | null>(null);
  const [draftPreview, setDraftPreview] = useState<number | null>(null);
  const [draftFullscreen, setDraftFullscreen] = useState(false);
  const [resourcePsd, setResourcePsd] = useState<File | null>(null);
  const [resourceExporting, setResourceExporting] = useState(false);
  const [resourceTheme, setResourceTheme] = useState("");
  const [sec5Open, setSec5Open] = useState(true);
  const psdSlotAssignments = useRef<Map<string, number>>(new Map());
  const psdSlotScales = useRef<Map<string, { sx: number; sy: number }>>(new Map());
  const psdSlotOffsets = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  const psdPreviewRef = useRef<FestivalHomePsdPreviewHandle>(null);
  const [refineItemsCollapsed, setRefineItemsCollapsed] = useState(true);
  const prevRefineCountRef = useRef(0);
  useEffect(() => {
    if (refineItems.length > prevRefineCountRef.current) {
      setRefineItemsCollapsed(false);
    }
    prevRefineCountRef.current = refineItems.length;
  }, [refineItems.length]);
  const [draftZoom, setDraftZoom] = useState(1);
  const [draftPan, setDraftPan] = useState({ x: 0, y: 0 });
  const draftZoomRef = useRef(1);
  const draftPanRef = useRef({ x: 0, y: 0 });
  const draftContainerRef = useRef<HTMLDivElement>(null);
  const draftContentRef = useRef<HTMLDivElement>(null);

  // Draft context menu
  const [draftCtxMenu, setDraftCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const draftCtxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!draftCtxMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (draftCtxRef.current && !draftCtxRef.current.contains(e.target as Node)) {
        setDraftCtxMenu(null);
      }
    };
    const handleScroll = () => setDraftCtxMenu(null);
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("scroll", handleScroll, true);
    return () => { document.removeEventListener("mousedown", handleClick); window.removeEventListener("scroll", handleScroll, true); };
  }, [draftCtxMenu]);

  // Tile preview context menu (right-side generated tiles)
  const [tileCtxMenu, setTileCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const tileCtxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tileCtxMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (tileCtxRef.current && !tileCtxRef.current.contains(e.target as Node)) {
        setTileCtxMenu(null);
      }
    };
    const handleScroll = () => setTileCtxMenu(null);
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("scroll", handleScroll, true);
    return () => { document.removeEventListener("mousedown", handleClick); window.removeEventListener("scroll", handleScroll, true); };
  }, [tileCtxMenu]);

  const refineCtxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!refineCtxMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (refineCtxRef.current && !refineCtxRef.current.contains(e.target as Node)) setRefineCtxMenu(null);
    };
    const handleScroll = () => setRefineCtxMenu(null);
    document.addEventListener("mousedown", handleClick);
    window.addEventListener("scroll", handleScroll, true);
    return () => { document.removeEventListener("mousedown", handleClick); window.removeEventListener("scroll", handleScroll, true); };
  }, [refineCtxMenu]);

  // Color variant (变色牌) state
  const [colorVarProcessing, setColorVarProcessing] = useState(false);
  const [colorVarProgress, setColorVarProgress] = useState("");
  const [colorVarPct, setColorVarPct] = useState(0);
  const colorVarAbort = useRef<AbortController | null>(null);

  // Refine calls go through our proxy to avoid CORS
  const REFINE_API = "/api/festival-home/refine";

  const exportTilesetPng = useCallback(async (images: string[], tileTypes: ("normal" | "gold")[], scales?: Record<number, { sx: number; sy: number }>, offsets?: Record<number, { dx: number; dy: number }>) => {
    let lastFilledGroup = -1;
    for (let i = 0; i < images.length; i++) {
      if (images[i]) lastFilledGroup = Math.floor(i / 3);
    }
    const groups = lastFilledGroup + 1;
    if (groups === 0) return;
    const loadImg = (src: string) => new Promise<HTMLImageElement | null>((res) => {
      if (!src) { res(null); return; }
      const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
    });
    const tileNormal = await loadImg("/mahjong/tile-normal.png");
    const tileGold = await loadImg("/mahjong/tile-gold.png");
    if (!tileNormal) return;
    // Use the tile image's native width for maximum quality
    const TW = tileNormal.width;
    const TH = tileNormal.height;
    const GT = Math.round(TW * 0.02);
    const GGX = Math.round(TW * 0.25);
    const GGY = Math.round(TH * 0.12);
    const PAD = Math.round(TW * 0.25);
    const LH = Math.round(TW * 0.18);
    const COLS = 4;
    const GW = TW * 3 + GT * 2;
    const ROWS = Math.ceil(groups / COLS);
    const cw = PAD * 2 + COLS * GW + (COLS - 1) * GGX;
    const ch = PAD * 2 + ROWS * (LH + TH) + (ROWS - 1) * GGY;
    const canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#1b4840"; ctx.fillRect(0, 0, cw, ch);
    const icons = await Promise.all(images.map((s) => loadImg(s)));
    const fontSize = Math.max(16, Math.round(TW * 0.14));
    for (let gi = 0; gi < groups; gi++) {
      const col = gi % COLS, row = Math.floor(gi / COLS);
      const gx = PAD + col * (GW + GGX), gy = PAD + row * (LH + TH + GGY);
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.fillText(String(gi + 1), gx, gy + fontSize);
      for (let si = 0; si < 3; si++) {
        const idx = gi * 3 + si, tx = gx + si * (TW + GT), ty = gy + LH;
        const tImg = (tileTypes[gi] === "gold" && tileGold) ? tileGold : tileNormal;
        ctx.drawImage(tImg, tx, ty, TW, TH);
        const icon = idx < icons.length ? icons[idx] : null;
        if (icon) {
          const ix = tx + TW * 0.01, iy = ty + TH * 0.01;
          const iw = TW * 0.90, ih = TH * 0.90, pi = Math.min(iw, ih) * 0.06;
          const aw = iw - pi * 2, ah = ih - pi * 2;
          const baseSc = Math.min(aw / icon.width, ah / icon.height);
          const iconScale = scales?.[idx] || { sx: 1, sy: 1 };
          const iconOffset = offsets?.[idx] || { dx: 0, dy: 0 };
          const dw = icon.width * baseSc * iconScale.sx, dh = icon.height * baseSc * iconScale.sy;
          const cx = ix + pi + aw / 2 + (aw * iconOffset.dx / 100), cy = iy + pi + ah / 2 + (ah * iconOffset.dy / 100);
          ctx.drawImage(icon, cx - dw / 2, cy - dh / 2, dw, dh);
        }
      }
    }
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `mahjong-tileset-${groups}groups.png`;
      a.click(); URL.revokeObjectURL(a.href);
    }, "image/png");
  }, []);

  const THEME_STORAGE = storageKey(moduleId, "theme-icon-generator-theme");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const s = localStorage.getItem(THEME_STORAGE);
    if (s) setTheme(s);
    const raw = loadHistory(moduleId);

    if (raw.length > 0) {
      Promise.all(raw.map(async (item) => {
        const url = item.imageUrls?.[0] || item.imageUrl;
        if (!url) return false;
        try {
          const res = await fetch(url, { method: "HEAD" });
          return res.ok;
        } catch { return false; }
      })).then((valid) => {
        const cleaned = raw.filter((_, i) => valid[i]);
        if (cleaned.length < raw.length) saveHistory(moduleId, cleaned);
        setHistory(cleaned);
      });
    }
    setPrevElements(loadPrevElements(moduleId));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem(THEME_STORAGE, theme);
  }, [theme, THEME_STORAGE]);
  useEffect(() => {
    if (!draftHistLoaded.current) return;
    saveDraftHistoryAsync(moduleId, draftHistory);
  }, [draftHistory, moduleId]);
  useEffect(() => {
    let cancelled = false;
    loadDraftHistoryAsync(moduleId).then((loaded) => {
      if (cancelled) return;
      if (loaded.length > 0) setDraftHistory(loaded);
      draftHistLoaded.current = true;
    });
    const onBeforeUnload = () => {
      if (draftHistLoaded.current && draftHistoryRef.current.length > 0) {
        saveDraftHistorySync(moduleId, draftHistoryRef.current);
      }
    };
    const onVisChange = () => {
      if (document.visibilityState === "hidden" && draftHistLoaded.current) {
        saveDraftHistoryAsync(moduleId, draftHistoryRef.current);
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      cancelled = true;
      draftHistLoaded.current = false;
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);
  // CEP (Photoshop plugin) detection and message bridge
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    setIsCEP(params.get("cep") === "1");
  }, []);
  useEffect(() => {
    if (!isCEP) return;
    const handler = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === "import-result" && msg.data) {
        setDraftImages((prev) => {
          const next = [...prev];
          const emptyIdx = next.findIndex((s) => !s);
          if (emptyIdx >= 0) next[emptyIdx] = msg.data;
          else next.push(msg.data);
          return next;
        });
        setDraftChecked((prev) => [...prev, false]);
      }
      if (msg.type === "place-result") {
        // Could show a toast notification
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [isCEP]); // eslint-disable-line react-hooks/exhaustive-deps
  const sendToCEP = useCallback((type: string, data: unknown) => {
    if (isCEP && window.parent !== window) {
      window.parent.postMessage({ type, data }, "*");
    }
  }, [isCEP]);

  const urlToDataUrl = useCallback(async (url: string): Promise<string> => {
    if (!url || url.startsWith("data:")) return url;
    const r = await fetch(url);
    const blob = await r.blob();
    return new Promise<string>((res) => {
      const rd = new FileReader();
      rd.onload = () => res(rd.result as string);
      rd.readAsDataURL(blob);
    });
  }, []);

  const sendImagesToCEP = useCallback(async (urls: string[]) => {
    const filtered = urls.filter(Boolean);
    if (filtered.length === 0) return;
    const dataUrls = await Promise.all(filtered.map(urlToDataUrl));
    sendToCEP("place-in-psd", dataUrls);
  }, [sendToCEP, urlToDataUrl]);

  const prevCount = useMemo(() => {
    const key = theme.trim();
    return key ? (prevElements[key]?.length ?? 0) : 0;
  }, [theme, prevElements]);

  const addH = useCallback((d: GenerationResult) => {
    const it: HistoryItem = {
      ...d,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
    };
    setHistory((prev) => {
      const n = [it, ...prev].slice(0, MAX_HISTORY);
      saveHistory(moduleId, n);
      return n;
    });
  }, [moduleId]);
  const delH = useCallback((id: string) => {
    setHistory((prev) => {
      const n = prev.filter((i) => i.id !== id);
      saveHistory(moduleId, n);
      return n;
    });
    setSelected((p) => (p?.id === id ? null : p));
  }, [moduleId]);
  const clearH = useCallback(() => {
    setHistory([]);
    setSelected(null);
    saveHistory(moduleId, []);
  }, [moduleId]);


  const clearPrevElements = useCallback(() => {
    const key = theme.trim();
    if (!key) return;
    setPrevElements((prev) => {
      const next = { ...prev };
      delete next[key];
      savePrevElements(moduleId, next);
      return next;
    });
  }, [theme, moduleId]);

  // 节日主页右侧 UI 衍生数据.
  // active = 当前正在展示的 batch (历史记录里点切换或最新提交).
  const fhActive = useMemo(
    () => fhBatches.find((b) => b.id === fhActiveId) ?? null,
    [fhBatches, fhActiveId],
  );
  // 当前批次内的所有完成 URL (横跨所有 task) — 用于全选 / lightbox 翻页
  const fhAllUrls = useMemo(
    () => (fhActive?.tasks ?? []).flatMap((t) => t.savedUrls ?? []),
    [fhActive],
  );
  // 当前页对应的 task (一组 = 3 张子图)
  const fhCurrentTask = useMemo(() => {
    if (!fhActive) return null;
    const safeIdx = Math.min(Math.max(fhTaskPage, 0), fhActive.tasks.length - 1);
    return fhActive.tasks[safeIdx] ?? null;
  }, [fhActive, fhTaskPage]);

  // 切换单张子图选中状态
  const fhToggleSelect = useCallback((url: string) => {
    setFhSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }, []);
  // 全选 / 全不选 (作用范围: 当前 batch 所有已完成子图)
  const fhToggleAll = useCallback(() => {
    setFhSelected((prev) => {
      const allDone = fhAllUrls;
      const allSelected = allDone.length > 0 && allDone.every((u) => prev.has(u));
      return allSelected ? new Set() : new Set(allDone);
    });
  }, [fhAllUrls]);
  // 点切换历史记录里某条 batch
  const fhSelectBatch = useCallback((batchId: string) => {
    setFhActiveId(batchId);
    setFhSelected(new Set());
    setFhTaskPage(0);
  }, []);
  // "草图调整" 按钮 — section 3 还在 SHOW_ADVANCED_STAGES=false 隐藏,
  // 暂时占位告知用户; 等节日主页·草图调整阶段接入后再链接到对应 state.
  const fhPlaceSelected = useCallback(() => {
    if (fhSelected.size === 0) return;
    alert(`节日主页·草图调整阶段还在开发中，敬请期待。\n当前已选 ${fhSelected.size} 张子图。`);
  }, [fhSelected.size]);
  // 双击大图查看
  const fhOpenLightbox = useCallback((url: string) => {
    const idx = fhAllUrls.indexOf(url);
    if (idx < 0) return;
    setFhLightbox({ urls: fhAllUrls, idx });
  }, [fhAllUrls]);
  const fhCloseLightbox = useCallback(() => setFhLightbox(null), []);
  // 清空 + 删除单条
  const fhClearAll = useCallback(() => {
    setFhBatches([]);
    setFhActiveId(null);
    setFhSelected(new Set());
    setFhTaskPage(0);
  }, []);
  const fhRemoveBatch = useCallback((batchId: string) => {
    setFhBatches((prev) => {
      const next = prev.filter((b) => b.id !== batchId);
      if (fhActiveId === batchId) {
        setFhActiveId(next[0]?.id ?? null);
        setFhSelected(new Set());
        setFhTaskPage(0);
      }
      return next;
    });
  }, [fhActiveId]);

  // ── 节日主页·跑图: 调 /api/festival-home/redraw, 用 2 张固定垫图 + 主题词改主题 ──
  //
  // 容错策略 (避免单次 fetch 抖动就把整个 task 误判 failed):
  //   - 浏览器到我们后端 fetch 失败 / 非 2xx → 累计 transientErrors, 不立刻 fail
  //   - 连续 transient 失败超过 MAX_TRANSIENT (10 次, ≈ 50s) 才 fail, 错误信息保留最后一次
  //   - 后端明确返回 data.status="failed" 才直接 fail (这是 davinci 真的报失败)
  //   - 单次失败重试间隔 5s (比正常 3s 长, 避免重试风暴)
  const pollFestivalHomeTask = useCallback(
    (batchId: string, taskId: string, davinciApiKey: string | null) => {
      if (fhPollingRef.current.has(taskId)) return;
      fhPollingRef.current.add(taskId);

      const MAX_TRANSIENT = 10;
      let transientErrors = 0;
      let lastTransientErr = "";

      const failTask = (err: string) => {
        setFhBatches((prev) => prev.map((b) =>
          b.id !== batchId ? b : { ...b, tasks: b.tasks.map((t) => t.taskId !== taskId ? t : { ...t, status: "failed", error: err }) }
        ));
        fhPollingRef.current.delete(taskId);
      };

      const tick = async () => {
        let res: Response;
        try {
          const qs = new URLSearchParams({ task: taskId });
          if (davinciApiKey) qs.set("davinciApiKey", davinciApiKey);
          res = await fetch(`/api/festival-home/redraw?${qs.toString()}`, { cache: "no-store" });
        } catch (err) {
          // fetch 本身抛异常 (网络中断 / 浏览器抖动 / CORS 等)
          transientErrors += 1;
          lastTransientErr = err instanceof Error ? err.message : "轮询请求异常";
          if (transientErrors >= MAX_TRANSIENT) {
            failTask(`连续 ${MAX_TRANSIENT} 次轮询失败, 最后错误: ${lastTransientErr}`);
            return;
          }
          setTimeout(tick, 5000);
          return;
        }

        let data: { status?: string; error?: string; savedUrls?: string[] } = {};
        try { data = await res.json(); } catch { data = {}; }

        if (!res.ok) {
          // 后端 5xx / 4xx — 大多是临时性 (达芬奇侧繁忙), 也走 transient 计数
          transientErrors += 1;
          lastTransientErr = data?.error || `HTTP ${res.status}`;
          if (transientErrors >= MAX_TRANSIENT) {
            failTask(`连续 ${MAX_TRANSIENT} 次轮询失败, 最后错误: ${lastTransientErr}`);
            return;
          }
          setTimeout(tick, 5000);
          return;
        }

        // 成功获取响应, 重置 transient 计数器
        transientErrors = 0;

        if (data.status === "completed") {
          const urls: string[] = Array.isArray(data.savedUrls) ? data.savedUrls : [];
          setFhBatches((prev) => prev.map((b) =>
            b.id !== batchId ? b : { ...b, tasks: b.tasks.map((t) => t.taskId !== taskId ? t : { ...t, status: "completed", savedUrls: urls }) }
          ));
          fhPollingRef.current.delete(taskId);
          return;
        }
        if (data.status === "failed") { failTask(data.error || "生图失败"); return; }
        setTimeout(tick, 3000);
      };
      setTimeout(tick, 2000);
    },
    [],
  );

  // 重试某组 (failed → pending, 重新轮询; 适用于浏览器抖动导致误判 failed 的情况).
  // 必须定义在 pollFestivalHomeTask 之后, 否则 useCallback dependency array 会触发 TDZ.
  const fhRetryTask = useCallback((batchId: string, taskId: string) => {
    setFhBatches((prev) => prev.map((b) =>
      b.id !== batchId ? b : { ...b, tasks: b.tasks.map((t) => t.taskId !== taskId ? t : { taskId: t.taskId, status: "pending" }) }
    ));
    const apiKey = typeof window !== "undefined" ? localStorage.getItem(DAVINCI_API_KEY_STORAGE) : null;
    pollFestivalHomeTask(batchId, taskId, apiKey);
  }, [pollFestivalHomeTask]);

  const handleRedrawSubmit = useCallback(async (e: FormEvent) => {
    e.preventDefault();
    setFhError(null);
    if (!theme.trim()) { setFhError("请输入主题名称"); return; }

    const davinciApiKey = typeof window !== "undefined" ? localStorage.getItem(DAVINCI_API_KEY_STORAGE) : null;
    if (!davinciApiKey?.trim() && !davinciLoggedIn) {
      setFhError("请先点击右上角登录 Davinci API Key");
      return;
    }

    setFhLoading(true);
    try {
      const res = await fetch("/api/festival-home/redraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: theme.trim(), count, davinciApiKey: davinciApiKey?.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFhError(data?.error || `提交失败 (${res.status})`);
        if (Array.isArray(data?.details)) console.warn("[festival-home redraw] details:", data.details);
        return;
      }

      const batch: FHBatch = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        theme: theme.trim(),
        count,
        rounds: count / 3,
        prompt: data.prompt,
        startedAt: Date.now(),
        tasks: (data.taskIds as string[]).map((tid) => ({ taskId: tid, status: "pending" })),
      };
      setFhBatches((prev) => [batch, ...prev]);
      setFhActiveId(batch.id);
      setFhSelected(new Set());
      setFhTaskPage(0);
      for (const tid of data.taskIds as string[]) {
        pollFestivalHomeTask(batch.id, tid, davinciApiKey);
      }
    } catch (err) {
      setFhError(err instanceof Error ? err.message : "提交异常");
    } finally {
      setFhLoading(false);
    }
  }, [theme, count, davinciLoggedIn, pollFestivalHomeTask]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    // If already loading, abort
    if (loading) {
      abortRef.current?.abort();
      return;
    }

    if (!theme.trim()) {
      setError("请输入主题名称");
      return;
    }

    const davinciApiKey = typeof window !== "undefined" ? localStorage.getItem(DAVINCI_API_KEY_STORAGE) : null;
    const openaiApiKey = typeof window !== "undefined" ? localStorage.getItem(API_KEY_STORAGE) : null;
    if (!davinciApiKey?.trim() || !openaiApiKey?.trim()) {
      setError("请先点击右上角“登录”，填写 Davinci 和 Learnings 两个 API Key 后再生图。");
      return;
    }
    if (!/^[\x20-\x7e]+$/.test(davinciApiKey.trim()) || !/^[\x20-\x7e]+$/.test(openaiApiKey.trim())) {
      setError("API Key 格式不正确，请检查是否误输入了中文或特殊字符，请重新登录。");
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    setError("");
    setResult(null);
    setSelected(null);
    setProgress(2);
    setPLabel("连接服务器…");

    try {
      const apiKey = typeof window !== "undefined" ? localStorage.getItem(API_KEY_STORAGE) : null;
      const currentPrev = prevElements[theme.trim()] || [];
      const res = await fetch("/api/festival-home/theme-icons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        signal: ac.signal,
          body: JSON.stringify({
          theme: theme.trim(),
          count,
          previousElements: currentPrev,
            ...(apiKey ? { apiKey } : {}),
            ...(davinciApiKey ? { davinciApiKey } : {}),
          }),
        });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error((errData as { error?: string })?.error || `请求失败 (${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("浏览器不支持流式响应");
      const decoder = new TextDecoder();
      let buf = "";
      let gotResult = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const parts = buf.split("\n\n");
        buf = parts.pop() || "";

        for (const part of parts) {
          let eventType = "message";
          let dataStr = "";
          for (const line of part.split("\n")) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim();
            else if (line.startsWith("data: ")) dataStr = line.slice(6);
          }
          if (!dataStr) continue;

          try {
            const payload = JSON.parse(dataStr);

            if (eventType === "progress") {
              setProgress(payload.percent ?? 0);
              if (payload.label) setPLabel(payload.label);
            } else if (eventType === "result") {
              const data = payload as GenerationResult;
              setResult(data);
              addH(data);
              setPrevElements((prev) => {
                const key = theme.trim();
                const updated = { ...prev, [key]: [...(prev[key] || []), ...data.elements] };
                savePrevElements(moduleId, updated);
                return updated;
              });
              gotResult = true;
            } else if (eventType === "error") {
              throw new Error(payload.message || "生成失败");
            }
          } catch (parseErr) {
            if (parseErr instanceof SyntaxError) {
              continue;
            }
            throw parseErr;
          }
        }
      }

      if (!gotResult) throw new Error("服务端未返回结果");
      setProgress(100);
      setPLabel("完成");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setProgress(0);
        setPLabel("");
        setError("已取消生成");
      } else {
        setProgress(0);
        setPLabel("");
        setError(err instanceof Error ? err.message : "网络异常");
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

  const [lightbox, setLightbox] = useState<{ idx: number } | null>(null);
  // allTiles[imageIndex] = string[] of 9 tile data URLs (original)
  // allCutTiles[imageIndex] = string[] of 9 tile data URLs (cutout version)
  const [allTiles, setAllTiles] = useState<string[][]>([]);
  const [allCutTiles, setAllCutTiles] = useState<string[][]>([]);
  const [tileChecked, setTileChecked] = useState<boolean[]>([]);
  // which image's tiles to show; -1 = show all images' tiles combined
  const [tileSource, setTileSource] = useState(0);

  const active = selected || result;
  const imgs = active?.imageUrls ?? (active ? [active.imageUrl] : []);
  const cuts = active?.cutoutUrls ?? [];
  const multi = imgs.length > 1;
  const hasCutouts = cuts.length > 0;

  // Use backend pre-split tiles when available; fall back to client-side split for old history
  useEffect(() => {
    if (!active || imgs.length === 0) { setAllTiles([]); setAllCutTiles([]); setTileChecked([]); return; }
    let cancelled = false;

    const td = active.tileData;

    if (td && td.length > 0) {
      const results = td.map((group) => group.map((t) => t.original));
      const cutResults = td.map((group) => group.map((t) => t.cutout || ""));
      setAllTiles(results);
      setAllCutTiles(cutResults);
      const total = results.reduce((s, t) => s + t.length, 0);
      setTileChecked(new Array(total).fill(false));
      setTileSource(0);
      return;
    }

    // Fallback: client-side splitting for old history items without tileData
    function findGapSplits(profile: number[], count: number, total: number): number[] {
      const minGap = Math.floor(total * 0.015);
      const margin = Math.floor(total * 0.06);
      const thresholds = [0.75, 0.6, 0.45, 0.3];

      for (const thresh of thresholds) {
        const gaps: { start: number; end: number; score: number; center: number }[] = [];
        let gs = -1;
        for (let i = 0; i < profile.length; i++) {
          if (profile[i] >= thresh) {
            if (gs < 0) gs = i;
          } else {
            if (gs >= 0) {
              if (i - gs >= minGap) {
                const score = profile.slice(gs, i).reduce((a, b) => a + b, 0);
                gaps.push({ start: gs, end: i, score, center: Math.round((gs + i) / 2) });
              }
              gs = -1;
            }
          }
        }
        if (gs >= 0 && profile.length - gs >= minGap) {
          const score = profile.slice(gs).reduce((a, b) => a + b, 0);
          gaps.push({ start: gs, end: profile.length, score, center: Math.round((gs + profile.length) / 2) });
        }

        const inner = gaps.filter((g) => g.start > margin && g.end < total - margin);
        inner.sort((a, b) => b.score - a.score);
        const picks = inner.slice(0, count).sort((a, b) => a.start - b.start);

        if (picks.length === count) {
          const splitPoints = picks.map((g) => g.center);
          const bandSize = total / (count + 1);
          const reasonable = splitPoints.every((p, i) => {
            const expected = bandSize * (i + 1);
            return Math.abs(p - expected) < bandSize * 0.45;
          });
          if (reasonable) return splitPoints;
        }
      }

      return Array.from({ length: count }, (_, i) => Math.round((total * (i + 1)) / (count + 1)));
    }

    function loadImg(url: string): Promise<HTMLImageElement> {
      return new Promise((res, rej) => { const img = new Image(); img.crossOrigin = "anonymous"; img.onload = () => res(img); img.onerror = rej; img.src = url; });
    }

    function cropToContent(canvas: HTMLCanvasElement, pad = 4): string {
      const ctx = canvas.getContext("2d")!;
      const w = canvas.width, h = canvas.height;
      const data = ctx.getImageData(0, 0, w, h).data;
      let top = h, left = w, bottom = 0, right = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (data[(y * w + x) * 4 + 3] > 10) {
            if (y < top) top = y;
            if (y > bottom) bottom = y;
            if (x < left) left = x;
            if (x > right) right = x;
          }
        }
      }
      if (bottom <= top || right <= left) return canvas.toDataURL("image/png");
      const cx = Math.max(0, left - pad), cy = Math.max(0, top - pad);
      const cw = Math.min(w - cx, right - left + 1 + pad * 2);
      const ch = Math.min(h - cy, bottom - top + 1 + pad * 2);
      const out = document.createElement("canvas");
      out.width = cw; out.height = ch;
      out.getContext("2d")!.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
      return out.toDataURL("image/png");
    }

    function splitWithBands(img: HTMLImageElement, rowBands: number[], colBands: number[], trimAlpha: boolean): string[] {
      const tiles: string[] = [];
      const rows = rowBands.length - 1;
      const cols = colBands.length - 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const sx = colBands[c], sy = rowBands[r];
          const sw = colBands[c + 1] - sx, sh = rowBands[r + 1] - sy;
          if (sw <= 0 || sh <= 0) { tiles.push(""); continue; }
          const cv = document.createElement("canvas");
          cv.width = sw; cv.height = sh;
          cv.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          tiles.push(trimAlpha ? cropToContent(cv) : cv.toDataURL("image/png"));
        }
      }
      return tiles;
    }

    (async () => {
      const results: string[][] = [];
      const cutResults: string[][] = [];

      for (let ii = 0; ii < imgs.length; ii++) {
        try {
          const primaryUrl = cuts[ii] || imgs[ii];
          const primaryImg = await loadImg(primaryUrl);
          const w = primaryImg.naturalWidth, h = primaryImg.naturalHeight;

          const scanCv = document.createElement("canvas");
          scanCv.width = w; scanCv.height = h;
          const scanCtx = scanCv.getContext("2d")!;
          scanCtx.drawImage(primaryImg, 0, 0);
          const data = scanCtx.getImageData(0, 0, w, h).data;

          if (cuts[ii]) {
            const rowProfile: number[] = [];
            for (let y = 0; y < h; y++) {
              let tc = 0;
              for (let x = 0; x < w; x++) { if (data[(y * w + x) * 4 + 3] < 20) tc++; }
              rowProfile.push(tc / w);
            }
            const colProfile: number[] = [];
            for (let x = 0; x < w; x++) {
              let tc = 0;
              for (let y = 0; y < h; y++) { if (data[(y * w + x) * 4 + 3] < 20) tc++; }
              colProfile.push(tc / h);
            }
            const hSplits = findGapSplits(rowProfile, 2, h);
            const vSplits = findGapSplits(colProfile, 2, w);
            const rowBands = [0, ...hSplits, h];
            const colBands = [0, ...vSplits, w];

            cutResults.push(splitWithBands(primaryImg, rowBands, colBands, true));
            try {
              const origImg = await loadImg(imgs[ii]);
              results.push(splitWithBands(origImg, rowBands, colBands, false));
            } catch { results.push([]); }
          } else {
            const rowProfile: number[] = [];
            for (let y = 0; y < h; y++) {
              let wc = 0;
              for (let x = 0; x < w; x++) { const idx = (y * w + x) * 4; if (data[idx] > 230 && data[idx + 1] > 230 && data[idx + 2] > 230) wc++; }
              rowProfile.push(wc / w);
            }
            const colProfile: number[] = [];
            for (let x = 0; x < w; x++) {
              let wc = 0;
              for (let y = 0; y < h; y++) { const idx = (y * w + x) * 4; if (data[idx] > 230 && data[idx + 1] > 230 && data[idx + 2] > 230) wc++; }
              colProfile.push(wc / h);
            }
            const hSplits = findGapSplits(rowProfile, 2, h);
            const vSplits = findGapSplits(colProfile, 2, w);
            const rowBands = [0, ...hSplits, h];
            const colBands = [0, ...vSplits, w];
            results.push(splitWithBands(primaryImg, rowBands, colBands, false));
            cutResults.push([]);
          }
        } catch { results.push([]); cutResults.push([]); }
      }
      if (!cancelled) {
        setAllTiles(results);
        setAllCutTiles(cutResults);
        const total = results.reduce((s, t) => s + t.length, 0);
        setTileChecked(new Array(total).fill(false));
        setTileSource(0);
      }
    })();
    return () => { cancelled = true; };
  }, [active, imgs.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleTiles = useMemo(() => {
    if (allTiles.length === 0) return [];
    if (multi && tileSource === -1) return allTiles.flat();
    const idx = Math.min(tileSource, allTiles.length - 1);
    return allTiles[idx] ?? [];
  }, [allTiles, tileSource, multi]);

  const checkedOffset = useMemo(() => {
    if (!multi || tileSource === -1) return 0;
    let off = 0;
    for (let i = 0; i < tileSource && i < allTiles.length; i++) off += allTiles[i].length;
    return off;
  }, [allTiles, tileSource, multi]);

  const visibleCutTiles = useMemo(() => {
    if (allCutTiles.length === 0) return [];
    if (multi && tileSource === -1) return allCutTiles.flat();
    const idx = Math.min(tileSource, allCutTiles.length - 1);
    return allCutTiles[idx] ?? [];
  }, [allCutTiles, tileSource, multi]);

  const toggleTile = useCallback((localIdx: number) => {
    const globalIdx = checkedOffset + localIdx;
    setTileChecked((prev) => prev.map((v, j) => j === globalIdx ? !v : v));
  }, [checkedOffset]);

  const selectedCount = tileChecked.filter(Boolean).length;

  const downloadSelectedTiles = useCallback(() => {
    let gi = 0;
    allTiles.forEach((tiles, imgIdx) => {
      tiles.forEach((url, ti) => {
        if (tileChecked[gi]) {
          const a = document.createElement("a");
          a.href = url;
          a.download = `icon-${imgIdx + 1}-${ti + 1}.png`;
          a.click();
        }
        gi++;
      });
    });
  }, [allTiles, tileChecked]);

  const placeSelectedTiles = useCallback(() => {
    const flatOrig = allTiles.flat();
    const flatCut = allCutTiles.flat();
    const selIdxs = flatOrig.map((_, i) => tileChecked[i] ? i : -1).filter((i) => i >= 0);
    const selImgs = selIdxs.map((i) => flatCut[i] || flatOrig[i]);
    if (selImgs.length === 0) return;

    const existing = new Set(draftImages.filter(Boolean));
    const newOnes = selImgs.filter((s) => !existing.has(s));
    if (newOnes.length === 0) return;

    const nextImgs = [...draftImages];
    const nextChk = [...draftChecked];
    const nextTypes = [...draftTileTypes];

    const firstGoldGi = nextTypes.findIndex((t) => t === "gold");
    const normalEnd = firstGoldGi >= 0 ? firstGoldGi * 3 : nextImgs.length;

    let queue = [...newOnes];
    for (let i = 0; i < normalEnd && queue.length > 0; i++) {
      if (!nextImgs[i]) {
        nextImgs[i] = queue.shift()!;
        while (nextChk.length <= i) nextChk.push(false);
        nextChk[i] = false;
      }
    }

    if (queue.length > 0) {
      const insertAt = firstGoldGi >= 0 ? firstGoldGi * 3 : nextImgs.length;
      while (queue.length % 3 !== 0) queue.push("");
      nextImgs.splice(insertAt, 0, ...queue);
      nextChk.splice(insertAt, 0, ...new Array(queue.length).fill(false));
      if (firstGoldGi >= 0) {
        const newGroupCount = queue.length / 3;
        nextTypes.splice(firstGoldGi, 0, ...new Array(newGroupCount).fill("normal" as const));
      }
    }

    if (firstGoldGi < 0) {
      while (nextImgs.length > 0 && !nextImgs[nextImgs.length - 1]) {
        nextImgs.pop(); nextChk.pop();
      }
    } else {
      const gStart = nextTypes.findIndex((t) => t === "gold");
      while (gStart * 3 > 0) {
        const checkIdx = gStart * 3 - 1;
        if (checkIdx < nextImgs.length && !nextImgs[checkIdx]) {
          const groupBase = Math.floor(checkIdx / 3) * 3;
          const groupEmpty = [0, 1, 2].every((s) => !nextImgs[groupBase + s]);
          if (groupEmpty) {
            nextImgs.splice(groupBase, 3);
            nextChk.splice(groupBase, 3);
          } else break;
        } else break;
      }
    }

    const totalGroups = Math.ceil(nextImgs.length / 3);
    while (nextTypes.length < totalGroups) nextTypes.push("normal");
    setDraftImages(nextImgs);
    setDraftChecked(nextChk);
    setDraftTileTypes(nextTypes);
    setSec3Open(true);
  }, [allTiles, allCutTiles, tileChecked, draftImages, draftChecked, draftTileTypes]);

  const refineTypesQueue = useRef<("normal" | "gold")[]>([]);
  const startRefine = useCallback(async (sel: string[], types?: ("normal" | "gold")[]) => {
    if (types) refineTypesQueue.current = types;
    const ac = new AbortController();
    refineAbort.current = ac;
    setSec4Open(true);
    setRefineProcessing(true);
    setRefinePct(0);
    setRefineProgress(`提交 ${sel.length} 张图片…`);
    const total = sel.length;
    let succeeded = 0, failed = 0;
    const TASK_TIMEOUT = 40; // max polls per task (40 × 3s = 2min)
    try {
      const fd = new FormData();
      for (let k = 0; k < sel.length; k++) {
        if (ac.signal.aborted) throw new DOMException("已取消", "AbortError");
        const dataUrl = sel[k];
        let blob: Blob;
        if (dataUrl.startsWith("data:")) {
          const [header, b64] = dataUrl.split(",");
          const mime = header.match(/:(.*?);/)?.[1] || "image/png";
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) arr[j] = bin.charCodeAt(j);
          blob = new Blob([arr], { type: mime });
        } else {
          const resp = await fetch(dataUrl);
          blob = await resp.blob();
        }
        fd.append("images", blob, `draft-${k + 1}.png`);
      }
      setRefinePct(5);
      const res = await fetch(REFINE_API, { method: "POST", body: fd, signal: ac.signal });
      if (!res.ok) throw new Error(`服务端错误 (${res.status})`);
      const data = await res.json();
      if (!data.success) throw new Error(data.error || "提交失败");
      const tasks = data.tasks as { promptId?: string; error?: string }[];
      setRefinePct(10);
      setRefineProgress(`已提交，开始处理 0/${total}…`);

      for (let ti = 0; ti < tasks.length; ti++) {
        if (ac.signal.aborted) throw new DOMException("已取消", "AbortError");
        const t = tasks[ti];
        if (!t.promptId) { failed++; continue; }
        setRefineProgress(`处理中 ${ti + 1}/${total}…`);
        let item: RefineItem | null = null;
        for (let p = 0; p < TASK_TIMEOUT; p++) {
          if (ac.signal.aborted) throw new DOMException("已取消", "AbortError");
          await new Promise((r) => setTimeout(r, 3000));
          try {
            const r2 = await fetch(`${REFINE_API}?task=${t.promptId}`, { signal: ac.signal });
            const d2 = await r2.json();
            const taskBase = 10 + (ti / total) * 85;
            const taskSlice = 85 / total;
            const pollRatio = Math.min(p / TASK_TIMEOUT, 0.95);
            setRefinePct(Math.round(taskBase + taskSlice * pollRatio));
            if (d2.status === "done") {
              item = { original: d2.original || "", cutout: d2.cutout || "", origFile: d2.originalFilename, cutFile: d2.cutoutFilename };
              break;
            }
            if (d2.status === "error") break;
      } catch (e) {
            if (e instanceof DOMException && e.name === "AbortError") throw e;
          }
        }
        if (item) {
          succeeded++;
          setRefineItems((prev) => [...prev, item!]);
          setRefineChecked((prev) => [...prev, false]);
          const t = refineTypesQueue.current[ti] || "normal";
          setRefineItemTypes((prev) => [...prev, t]);
        } else {
          failed++;
        }
        setRefinePct(Math.round(10 + ((ti + 1) / total) * 85));
      }
      setRefinePct(100);
      setRefineRetryData(null);
      if (failed > 0 && succeeded > 0) setRefineProgress(`完成 ${succeeded} 张，${failed} 张超时或失败`);
      else if (succeeded > 0) setRefineProgress(`全部完成 ${succeeded} 张`);
      else setRefineProgress("全部处理失败或超时");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setRefineProgress("已取消");
      } else {
        setRefineProgress(err instanceof Error ? err.message : "处理失败");
      }
      } finally {
      refineAbort.current = null;
      setRefineProcessing(false);
    }
  }, [REFINE_API]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (draftResizing) {
        if (e.key === "Escape") { e.preventDefault(); setDraftResizing(false); popDraftUndo(); return; }
        if (e.key === "Enter") { e.preventDefault(); setDraftResizing(false); return; }
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      // 按住 Shift 时 e.key 会变大写, 必须 toLowerCase 才能正确触发 Ctrl+Shift+Z
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        if (draftUndoStack.current.length > 0) { e.preventDefault(); popDraftUndo(); }
      } else if ((key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey)) {
        if (draftRedoStack.current.length > 0) { e.preventDefault(); popDraftRedo(); }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [popDraftUndo, popDraftRedo, draftResizing]);

  // Auto-center draft fullscreen on open
  useEffect(() => {
    if (!draftFullscreen) return;
    requestAnimationFrame(() => {
      const container = draftContainerRef.current;
      const content = draftContentRef.current;
      if (!container || !content) return;
      const cr = container.getBoundingClientRect();
      const nr = content.getBoundingClientRect();
      const np = { x: (cr.width - nr.width) / 2, y: (cr.height - nr.height) / 2 };
      draftPanRef.current = np;
      setDraftPan(np);
    });
  }, [draftFullscreen]);

  // Auto-center history preview on open
  useEffect(() => {
    if (!histPreview) return;
    requestAnimationFrame(() => {
      const container = hpContainerRef.current;
      const content = hpContentRef.current;
      if (!container || !content) return;
      const cr = container.getBoundingClientRect();
      const nr = content.getBoundingClientRect();
      const np = { x: (cr.width - nr.width) / 2, y: (cr.height - nr.height) / 2 };
      hpPanRef.current = np;
      setHpPan(np);
    });
  }, [histPreview]);

  // Trim uploaded image to non-white/non-transparent content bounding box
  const trimToContent = useCallback(async (dataUrl: string): Promise<string> => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = dataUrl; });
      const w = img.naturalWidth, h = img.naturalHeight;
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      let top = h, left = w, bottom = 0, right = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const r = data[idx], g = data[idx + 1], b = data[idx + 2], a = data[idx + 3];
          const isContent = a > 20 && !(r > 240 && g > 240 && b > 240);
          if (isContent) {
            if (y < top) top = y;
            if (y > bottom) bottom = y;
            if (x < left) left = x;
            if (x > right) right = x;
          }
        }
      }
      if (bottom <= top || right <= left) return dataUrl;
      const pad = 4;
      const cx = Math.max(0, left - pad), cy = Math.max(0, top - pad);
      const cw = Math.min(w - cx, right - left + 1 + pad * 2);
      const ch = Math.min(h - cy, bottom - top + 1 + pad * 2);
      const out = document.createElement("canvas");
      out.width = cw; out.height = ch;
      out.getContext("2d")!.drawImage(cv, cx, cy, cw, ch, 0, 0, cw, ch);
      return out.toDataURL("image/png");
    } catch {
      return dataUrl;
    }
  }, []);

  const openLightbox = useCallback((idx: number) => {
    if (imgs.length > 0) setLightbox({ idx });
  }, [imgs]);

  const closeLightbox = useCallback(() => setLightbox(null), []);

  return (
    <div className="flex flex-col gap-6">
        {/* ── 1. 草图设计 ── */}
        <section data-skin="draft" className="rounded-[28px] border border-white/70 bg-white/80 shadow-[0_20px_60px_rgba(37,99,235,0.10)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-800/80">
          <div className="px-5 pt-5 lg:px-7 lg:pt-7">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setSec1Open((o) => !o)} className="flex items-center gap-2 text-lg font-semibold text-ink dark:text-slate-200">
                草图设计
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`text-slate-400 transition-transform ${sec1Open ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9" /></svg>
              </button>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50/60 px-3 py-1 text-xs font-medium text-blue-600 dark:border-slate-600 dark:bg-slate-700/60 dark:text-blue-300">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                节日主页生成器
              </div>
            </div>
          </div>
          {sec1Open && <div className="grid gap-6 p-5 lg:grid-cols-[400px_minmax(0,1fr)] lg:p-7">
            {/* Left - Controls */}
            <div className="space-y-5">
              <form onSubmit={handleRedrawSubmit} className="space-y-4">
                {/* Theme Input */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">主题名称</label>
                  <input
                    data-skin-zone="theme-input"
                    type="text"
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                    placeholder="例如：圣诞节、春节、海洋、咖啡店"
                    className="h-12 w-full rounded-xl border border-blue-100 bg-white px-4 text-sm text-slate-900 shadow-sm placeholder:text-slate-400"
                    autoComplete="off"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    data-form-type="other"
                  />
                </div>

                {/* Count Selector */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700">
                    生成张数
                  </label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {COUNT_OPTIONS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-skin-zone="count-button"
                        data-skin-active={count === n ? "" : undefined}
                        onClick={() => setCount(n)}
                        className={`rounded-xl border-2 px-3 py-3 text-center transition ${
                          count === n
                            ? "border-blue-500 bg-blue-50 shadow shadow-blue-100"
                            : "border-slate-200 bg-white hover:border-blue-200"
                        }`}
                      >
                        <p className={`text-lg font-bold ${count === n ? "text-blue-700" : "text-slate-800"}`}>{n}</p>
                        <p className="text-[11px] text-slate-500">张图</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  data-skin-btn="primary-hero"
                  data-skin-state={fhLoading ? "loading" : !davinciLoggedIn ? "disabled" : "default"}
                  disabled={fhLoading || !davinciLoggedIn}
                  className={`h-12 w-full rounded-xl text-sm font-semibold text-white shadow-lg transition hover:opacity-95 ${
                    fhLoading
                      ? "bg-gradient-to-r from-red-500 to-orange-500 shadow-red-500/20"
                      : !davinciLoggedIn
                        ? "cursor-not-allowed bg-slate-400 shadow-slate-300/30"
                        : "bg-gradient-to-r from-blue-600 to-sky-500 shadow-blue-500/20"
                  }`}
                >
                  {fhLoading ? "提交中…" : davinciLoggedIn ? "开始生成" : "请先登录"}
                </button>

                {fhError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {fhError}
                  </div>
                )}
              </form>

              {/* 节日主页·历史记录 (按 batch, 每条卡片是一次跑图的缩略图汇总) */}
              {fhBatches.length > 0 && (() => {
                const HP = 6; // 一页 6 条历史
                const hPages = Math.ceil(fhBatches.length / HP);
                const safeP = Math.min(fhHistPage, hPages - 1);
                const hSlice = fhBatches.slice(safeP * HP, safeP * HP + HP);
                return (
                  <details data-skin-zone="history" className="rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-600 dark:bg-slate-700/50" open>
                    <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <span>历史记录 ({fhBatches.length})</span>
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        {!fhConfirmClear ? (
                          <button type="button" onClick={(e) => { e.preventDefault(); setFhConfirmClear(true); }} className="rounded-md border border-[#b58a52] bg-white px-2.5 py-1 text-[12px] leading-none text-[#6b4a2b] hover:bg-[#f5e4c0] dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400">清空</button>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-red-500">确定清空 {fhBatches.length} 条？</span>
                            <button type="button" onClick={(e) => { e.preventDefault(); fhClearAll(); setFhConfirmClear(false); }}
                              className="rounded bg-red-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-600">确定</button>
                            <button type="button" onClick={(e) => { e.preventDefault(); setFhConfirmClear(false); }}
                              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700">取消</button>
                          </div>
                        )}
                      </div>
                    </summary>
                    <div className="px-3 pb-3">
                      <div className="grid grid-cols-2 gap-2">
                        {hSlice.map((b) => {
                          const allUrls = b.tasks.flatMap((t) => t.savedUrls ?? []);
                          const done = b.tasks.filter((t) => t.status === "completed").length;
                          const isActive = b.id === fhActiveId;
                          return (
                            <div
                              key={b.id}
                              onClick={() => fhSelectBatch(b.id)}
                              className={`group relative cursor-pointer rounded-lg border-2 bg-white p-1.5 transition ${
                                isActive
                                  ? "border-blue-500 shadow shadow-blue-100"
                                  : "border-slate-200 hover:border-blue-300"
                              }`}
                              title={b.theme}
                            >
                              <div className="grid grid-cols-3 gap-0.5 overflow-hidden rounded">
                                {Array.from({ length: 3 }).map((_, i) => {
                                  const u = allUrls[i];
                                  return (
                                    <div key={i} className="relative bg-slate-100" style={{ paddingBottom: "200%" }}>
                                      {u && (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img src={u} alt="" className="absolute inset-0 h-full w-full object-cover" />
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600">
                                <span className="truncate font-medium">{b.theme}</span>
                                <span className="shrink-0 text-slate-400">{done}/{b.count}</span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); fhRemoveBatch(b.id); }}
                                className="absolute right-1 top-1 hidden h-5 w-5 items-center justify-center rounded-full bg-white/90 text-red-500 shadow group-hover:flex hover:bg-red-50"
                                title="删除此条"
                              >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {hPages > 1 && (
                        <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-slate-500">
                          <button type="button" disabled={safeP === 0} onClick={() => setFhHistPage(Math.max(0, safeP - 1))}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 hover:bg-slate-50 disabled:opacity-30">‹</button>
                          <span>{safeP + 1} / {hPages}</span>
                          <button type="button" disabled={safeP >= hPages - 1} onClick={() => setFhHistPage(Math.min(hPages - 1, safeP + 1))}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 hover:bg-slate-50 disabled:opacity-30">›</button>
                        </div>
                      )}
                    </div>
                  </details>
                );
              })()}

              {/* Progress — hidden until generation starts */}
              {(loading || active) && (
              <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">进度</span>
                  <span className="font-semibold text-blue-700">{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {loading ? pLabel : "已完成"}
                </p>
              </div>
              )}

        {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

              {active?.warning && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                  {active.warning}
                </div>
              )}

              {/* 本次提示词 (collapsed by default) — 仅展示本次生成的元素标签,
                  隐藏后端拼装出的完整 prompt 文本 (避免占据大量纵向空间). */}
              {active && (
                <details className="rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-600 dark:bg-slate-700/50">
                  <summary className="cursor-pointer px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    本次提示词
                  </summary>
                  <div className="space-y-3 px-4 pb-4">
                    <div className="flex flex-wrap gap-1.5">
                      {active.elements.map((el) => (
                        <span key={el} className="rounded-md border border-blue-100 bg-white px-2 py-0.5 text-xs text-slate-700 dark:border-slate-500 dark:bg-slate-600 dark:text-slate-200">{el}</span>
                      ))}
                    </div>
                  </div>
                </details>
              )}

              {/* History inside draft design */}
              {history.length > 0 && (() => {
                const HP = 9; // 3 rows × 3 cols per page
                const hPages = Math.ceil(history.length / HP);
                const safeP = Math.min(histPage, hPages - 1);
                const hSlice = history.slice(safeP * HP, safeP * HP + HP);
                return (
                  <details data-skin-zone="history" className="rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-600 dark:bg-slate-700/50">
                    <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <span>历史记录 ({history.length})</span>
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {!confirmClearSketch ? (
                        <button type="button" onClick={(e) => { e.preventDefault(); setConfirmClearSketch(true); }} className="rounded-md border border-[#b58a52] bg-white px-2.5 py-1 text-[12px] leading-none text-[#6b4a2b] hover:bg-[#f5e4c0] dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400">清空</button>
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] text-red-500">确定清空{history.length}条？</span>
                          <button type="button" onClick={(e) => { e.preventDefault(); clearH(); setConfirmClearSketch(false); }}
                            className="rounded bg-red-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-600">确定</button>
                          <button type="button" onClick={(e) => { e.preventDefault(); setConfirmClearSketch(false); }}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700">取消</button>
                        </div>
                      )}
                      </div>
                    </summary>
                    <div className="px-3 pb-3">
                      <div className="grid grid-cols-3 gap-1.5">
                        {hSlice.map((item) => {
                          const isOn = selected?.id === item.id;
                          const thumb = item.imageUrls?.[0] || item.imageUrl;
                          const cnt = item.imageUrls?.length ?? 0;
                          return (
                            <button key={item.id} type="button" onClick={() => { setSelected(isOn ? null : item); if (!isOn) setResult(null); }}
                              className={`relative overflow-hidden rounded-lg border-2 transition ${isOn ? "border-blue-500" : "border-transparent hover:border-blue-200"}`}>
                              <div className="relative aspect-square bg-slate-100 dark:bg-slate-700">
                                <img src={thumb} alt={item.theme} className="h-full w-full object-cover" loading="lazy" />
                                {cnt > 1 && <span className="absolute left-0.5 top-0.5 rounded bg-black/60 px-1 py-px text-[9px] text-white">{cnt}张</span>}
                              </div>
                              <p className="truncate bg-white px-1 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{item.theme}</p>
                            </button>
                          );
                        })}
                      </div>
                      {hPages > 1 && (
                        <div className="mt-2 flex items-center justify-center gap-2">
                          <button type="button" disabled={safeP === 0} onClick={() => setHistPage((p) => Math.max(0, p - 1))}
                            className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-400 disabled:opacity-30 dark:border-slate-600">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                          </button>
                          <span className="text-[10px] text-slate-400">{safeP + 1}/{hPages}</span>
                          <button type="button" disabled={safeP >= hPages - 1} onClick={() => setHistPage((p) => Math.min(hPages - 1, p + 1))}
                            className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-400 disabled:opacity-30 dark:border-slate-600">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                          </button>
                        </div>
                      )}
                    </div>
                  </details>
                );
              })()}
            </div>

            {/* Right - Preview */}
            <div className="flex flex-col sticky top-6 self-start">
              <div data-skin-zone="preview-frame" className="flex flex-col rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-blue-50/40 p-4 shadow-inner shadow-blue-50">
                {fhActive ? (
                  /* 节日主页·跑图结果 (优先于旧的 active/绿色占位).
                     UI 风格仿节日麻将: 网格 + 勾选 + 全选 + 翻页 + 双击大图 + 右下角"草图调整"按钮.
                     比例适配: 1:2 竖向 (节日主页), 3 列网格, 每页 1 个 task (= 3 张子图). */
                  <FestivalHomeActiveView
                    active={fhActive}
                    taskPage={fhTaskPage}
                    onTaskPageChange={setFhTaskPage}
                    selected={fhSelected}
                    onToggleSelect={fhToggleSelect}
                    onToggleAll={fhToggleAll}
                    allUrls={fhAllUrls}
                    onDoubleClick={fhOpenLightbox}
                    onPlace={fhPlaceSelected}
                    onRetryTask={fhRetryTask}
                  />
                ) : active ? (
                  <div data-skin-zone="result-card" className="flex flex-col overflow-hidden rounded-xl border border-dashed border-blue-200 bg-white dark:border-slate-600 dark:bg-slate-800">
                    {/* Tab bar for multi-image: switch between images */}

                    {/* Tile grid — mahjong style */}
                    {visibleTiles.length > 0 ? (
                          <div className="overflow-y-auto rounded-lg p-2" style={{ backgroundColor: "#1b4840" }}>
                            <div className="grid grid-cols-3 gap-1">
                              {visibleTiles.map((tile, i) => {
                                const gi = checkedOffset + i;
                                const on = tileChecked[gi];
                                const displayTile = visibleCutTiles[i] || tile;
                                return (
                                  <div key={i} className="relative overflow-hidden rounded-lg transition cursor-pointer"
                                    onClick={() => toggleTile(i)}
                                    onDoubleClick={() => setLightbox({ idx: i })}
                                    onContextMenu={(e) => {
                                      if (!tileChecked.some(Boolean)) return;
                                      e.preventDefault();
                                      setTileCtxMenu({ x: e.clientX, y: e.clientY });
                                    }}>
                                    <img src="/mahjong/tile-normal.png" alt="" className="block w-full" draggable={false} />
                                    <div className="absolute left-[1%] right-[9%] top-[1%] bottom-[9%] flex items-center justify-center p-[6%]"><img src={displayTile} alt={`图标${i + 1}`} className="max-h-full max-w-full object-contain" draggable={false} /></div>
                                    {on && (
                                      <div className="pointer-events-none absolute inset-0 z-20 rounded-lg" style={{ border: "2px solid #7a9352" }} />
                                    )}
                                    <div className="absolute bottom-0 right-0 z-10 flex h-[40%] w-[40%] cursor-pointer items-end justify-end p-1" onClick={(e) => { e.stopPropagation(); toggleTile(i); }}>
                                      <span
                                        className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-medium shadow transition ${on ? "text-white" : "bg-black/30 text-white/80"}`}
                                        style={on ? { backgroundColor: "#7fae3f" } : undefined}
                                      >
                                        {on ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> : i + 1}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                    ) : (
                      <div className="flex aspect-[15/8] items-center justify-center rounded-lg p-6 text-xs text-white/50" style={{ backgroundColor: "#1b4840" }}>
                        切图中…
                      </div>
                    )}

                    {/* Bottom action bar */}
                    {visibleTiles.length > 0 && (
                      <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-3 py-2 dark:border-slate-700">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">已选 {selectedCount}</span>
                          <button type="button" onClick={() => {
                            const pageEnd = checkedOffset + visibleTiles.length;
                            const allPageSelected = visibleTiles.length > 0 && tileChecked.slice(checkedOffset, pageEnd).every(Boolean);
                            setTileChecked((prev) => prev.map((v, j) => j >= checkedOffset && j < pageEnd ? !allPageSelected : v));
                          }}
                            className="text-xs font-medium text-blue-500 hover:text-blue-400 dark:text-blue-400 dark:hover:text-blue-300">
                            {visibleTiles.length > 0 && tileChecked.slice(checkedOffset, checkedOffset + visibleTiles.length).every(Boolean) ? "取消全选" : "全选"}
                          </button>
                        </div>
                        {multi && (
                          <div className="flex items-center gap-2">
                            <button type="button" disabled={tileSource <= 0} onClick={() => setTileSource((s) => Math.max(0, s - 1))}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-30 dark:hover:bg-slate-700">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                            </button>
                            <span className="text-[11px] text-slate-400">{tileSource + 1}/{imgs.length}</span>
                            <button type="button" disabled={tileSource >= imgs.length - 1} onClick={() => setTileSource((s) => Math.min(imgs.length - 1, s + 1))}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-30 dark:hover:bg-slate-700">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                            </button>
                          </div>
                        )}
                        <div className="flex gap-1.5">
                          <button type="button" onClick={placeSelectedTiles} disabled={selectedCount === 0}
                            data-skin-btn="primary-medium"
                            data-skin-state={selectedCount === 0 ? "disabled" : "default"}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-40">
                            草图调整
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div data-skin-zone="preview-empty" className="flex aspect-[15/8] items-center justify-center rounded-lg overflow-hidden" style={{ backgroundColor: "#1b4840" }}>
                    {/* 占位的"+"图标 与 "输入主题开始生成预览" 文字已烤进 preview-greenbase.png 里，
                         所以这里不再渲染 HTML 占位元素，避免与资产内容重叠 */}
                  </div>
                )}
              </div>
            </div>
          </div>}
        </section>

        {/* P0: 后 3 个阶段（草图调整 / 细化 / 资源输出）暂时隐藏 (SHOW_ADVANCED_STAGES = false).
            等节日主页业务接入完成后改为 true 逐个开放. */}
        {SHOW_ADVANCED_STAGES && (<>

        {/* ── 3. 草图调整 ── */}
        <section data-skin="draft" className="rounded-[28px] border border-white/70 bg-white/80 shadow-[0_12px_40px_rgba(37,99,235,0.06)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-800/80">
          <div className="p-5 lg:p-7">
            <button type="button" onClick={() => setSec3Open((o) => !o)} className="flex items-center gap-2 text-lg font-semibold text-ink dark:text-slate-200">
              草图调整 {draftImages.filter(Boolean).length > 0 && <span className="text-sm font-normal text-slate-400">({draftImages.filter(Boolean).length})</span>}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`text-slate-400 transition-transform ${sec3Open ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9" /></svg>
            </button>

            {sec3Open && (
              <div className="mt-4 space-y-3">
                {/* Upload drop zone */}
                <label
                  data-skin-zone="upload"
                  className="flex min-h-[80px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 transition hover:border-blue-300 hover:bg-blue-50/30 dark:border-slate-600 dark:bg-slate-700/30 dark:hover:border-blue-500"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
                    files.forEach((f) => {
                      const reader = new FileReader();
                      reader.onload = () => {
                        trimToContent(reader.result as string).then((trimmed) => {
                          setDraftImages((p) => {
                            const n = [...p];
                            const goldGi = draftTileTypes.findIndex((t) => t === "gold");
                            const normalEnd = goldGi >= 0 ? goldGi * 3 : n.length;
                            const emptyIdx = n.findIndex((v, i) => i < normalEnd && !v);
                            if (emptyIdx >= 0) { n[emptyIdx] = trimmed; return n; }
                            const insertAt = goldGi >= 0 ? goldGi * 3 : n.length;
                            n.splice(insertAt, 0, trimmed);
                            return n;
                          });
                          setDraftChecked((p) => {
                            const n = [...p];
                            const goldGi = draftTileTypes.findIndex((t) => t === "gold");
                            const normalEnd = goldGi >= 0 ? goldGi * 3 : n.length;
                            const emptyIdx = draftImages.findIndex((v, i) => i < normalEnd && !v);
                            if (emptyIdx >= 0) { if (n.length <= emptyIdx) n.push(false); return n; }
                            const insertAt = goldGi >= 0 ? goldGi * 3 : n.length;
                            n.splice(insertAt, 0, false);
                            return n;
                          });
                        });
                      };
                      reader.readAsDataURL(f);
                    });
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                  <span className="text-xs text-slate-400">拖拽图片到此处，或点击上传</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    files.forEach((f) => {
                      const reader = new FileReader();
                      reader.onload = () => {
                        trimToContent(reader.result as string).then((trimmed) => {
                          setDraftImages((p) => {
                            const n = [...p];
                            const goldGi = draftTileTypes.findIndex((t) => t === "gold");
                            const normalEnd = goldGi >= 0 ? goldGi * 3 : n.length;
                            const emptyIdx = n.findIndex((v, i) => i < normalEnd && !v);
                            if (emptyIdx >= 0) { n[emptyIdx] = trimmed; return n; }
                            const insertAt = goldGi >= 0 ? goldGi * 3 : n.length;
                            n.splice(insertAt, 0, trimmed); return n;
                          });
                          setDraftChecked((p) => {
                            const n = [...p];
                            const goldGi = draftTileTypes.findIndex((t) => t === "gold");
                            const normalEnd = goldGi >= 0 ? goldGi * 3 : n.length;
                            const emptyIdx = draftImages.findIndex((v, i) => i < normalEnd && !v);
                            if (emptyIdx >= 0) { if (n.length <= emptyIdx) n.push(false); return n; }
                            const insertAt = goldGi >= 0 ? goldGi * 3 : n.length;
                            n.splice(insertAt, 0, false); return n;
                          });
                        });
                      };
                      reader.readAsDataURL(f);
                    });
                    e.target.value = "";
                  }} />
                </label>

                {/* Mahjong draft grid with drag & drop */}
                {draftImages.length > 0 && (() => {
                  // Find the last group that has at least one icon
                  let lastFilledGroup = -1;
                  for (let i = draftImages.length - 1; i >= 0; i--) {
                    if (draftImages[i]) { lastFilledGroup = Math.floor(i / 3); break; }
                  }
                  const showGroups = Math.max(lastFilledGroup + 1, draftTileTypes.length);

                  return (
                    <>
                      <div className="rounded-lg p-2" style={{ backgroundColor: "#1b4840" }}>
                        <div className="grid grid-cols-4 gap-x-2 gap-y-1.5">
                          {Array.from({ length: showGroups }, (_, gi) => {
                            const isGold = draftTileTypes[gi] === "gold";
                            const tileImg = isGold ? "/mahjong/tile-gold.png" : "/mahjong/tile-normal.png";
                            return (
                              <div key={gi} className="group/grp relative flex flex-col items-start">
                                <span className="text-[8px] leading-none text-white/40">{gi + 1}</span>
                                <button type="button" title="删除此组" onClick={(e) => {
                                  e.stopPropagation();
                                  pushDraftUndo();
                                  const base = gi * 3;
                                  setDraftImages((p) => { const n = [...p]; n.splice(base, 3); return n; });
                                  setDraftChecked((p) => { const n = [...p]; n.splice(base, 3); return n; });
                                  setDraftTileTypes((p) => { const n = [...p]; n.splice(gi, 1); return n; });
                                }}
                                  className="absolute -right-1 -top-1 z-10 hidden h-4 w-4 items-center justify-center rounded-full bg-red-500 text-white shadow group-hover/grp:flex">
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                </button>
                                <div className="flex gap-px">
                                  {[0, 1, 2].map((si) => {
                                    const slotIdx = gi * 3 + si;
                                    const hasIcon = slotIdx < draftImages.length && !!draftImages[slotIdx];
                                    const on = hasIcon && draftChecked[slotIdx];
                                    return (
                                      <div
                                        key={si}
                                        className={`relative overflow-hidden rounded transition ${on ? "ring-2 ring-blue-400" : ""}`}
                                        style={{ width: "clamp(48px, 10vw, 90px)" }}
                                        onDragOver={(e) => { e.preventDefault(); e.currentTarget.style.outline = "2px solid #60a5fa"; }}
                                        onDragLeave={(e) => { e.currentTarget.style.outline = ""; }}
                                        onDrop={(e) => {
                                          e.preventDefault();
                                          e.currentTarget.style.outline = "";
                                          const fromIdx = parseInt(e.dataTransfer.getData("text/plain"), 10);
                                          if (isNaN(fromIdx) || fromIdx === slotIdx) return;
                                          pushDraftUndo();
                                          setDraftImages((prev) => {
                                            const next = [...prev];
                                            while (next.length <= Math.max(fromIdx, slotIdx)) next.push("");
                                            const temp = next[fromIdx];
                                            next[fromIdx] = next[slotIdx] || "";
                                            next[slotIdx] = temp;
                                            return next;
                                          });
                                          setDraftChecked((prev) => {
                                            const next = [...prev];
                                            while (next.length <= Math.max(fromIdx, slotIdx)) next.push(false);
                                            const temp = next[fromIdx];
                                            next[fromIdx] = next[slotIdx] ?? false;
                                            next[slotIdx] = temp;
                                            return next;
                                          });
                                        }}
                                        onClick={() => { if (hasIcon) setDraftChecked((p) => p.map((v, j) => j === slotIdx ? !v : v)); }}
                                        onDoubleClick={(e) => { if (hasIcon) { e.preventDefault(); setDraftPreview(slotIdx); } }}
                                        onContextMenu={(e) => {
                                          if (!draftChecked.some((v, i) => v && draftImages[i])) return;
                                          e.preventDefault();
                                          setDraftCtxMenu({ x: e.clientX, y: e.clientY });
                                        }}
                                      >
                                        <img src={tileImg} alt="" className="block w-full" draggable={false} />
                                        {hasIcon && (() => {
                                          const sc = draftIconScales[slotIdx] || { sx: 1, sy: 1 };
                                          const off = draftIconOffsets[slotIdx] || { dx: 0, dy: 0 };
                                          const isResizeSel = draftResizing && on;
                                          return (
                                          <div
                                            className={`absolute left-[1%] right-[9%] top-[1%] bottom-[9%] flex items-center justify-center p-[6%] ${draftResizing ? (isResizeSel ? "cursor-move" : "") : "cursor-grab active:cursor-grabbing"}`}
                                            draggable={!draftResizing}
                                            onDragStart={(e) => {
                                              if (draftResizing) { e.preventDefault(); return; }
                                              e.dataTransfer.setData("text/plain", String(slotIdx));
                                              e.dataTransfer.effectAllowed = "move";
                                              const ghost = new Image();
                                              ghost.src = draftImages[slotIdx];
                                              ghost.style.cssText = "position:fixed;top:-9999px;max-width:64px;max-height:64px";
                                              document.body.appendChild(ghost);
                                              e.dataTransfer.setDragImage(ghost, 32, 32);
                                              requestAnimationFrame(() => ghost.remove());
                                            }}
                                            onMouseDown={(e) => {
                                              if (!isResizeSel) return;
                                              if ((e.target as HTMLElement).dataset.resizeHandle) return;
                                              e.stopPropagation(); e.preventDefault();
                                              const startX = e.clientX, startY = e.clientY;
                                              const container = e.currentTarget as HTMLElement;
                                              const cw = container.offsetWidth, ch = container.offsetHeight;
                                              const snapOff: Record<number, { dx: number; dy: number }> = {};
                                              draftChecked.forEach((c, idx) => {
                                                if (c && draftImages[idx]) snapOff[idx] = draftIconOffsets[idx] || { dx: 0, dy: 0 };
                                              });
                                              const clampOff = (v: number) => Math.max(-40, Math.min(40, v));
                                              const onMove = (ev: MouseEvent) => {
                                                const pxDx = ev.clientX - startX;
                                                const pxDy = ev.clientY - startY;
                                                const pctDx = cw > 0 ? (pxDx / cw) * 100 : 0;
                                                const pctDy = ch > 0 ? (pxDy / ch) * 100 : 0;
                                                setDraftIconOffsets((p) => {
                                                  const upd = { ...p };
                                                  for (const key of Object.keys(snapOff)) {
                                                    const idx = Number(key);
                                                    const base = snapOff[idx];
                                                    upd[idx] = { dx: clampOff(base.dx + pctDx), dy: clampOff(base.dy + pctDy) };
                                                  }
                                                  return upd;
                                                });
                                              };
                                              const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
                                              window.addEventListener("mousemove", onMove);
                                              window.addEventListener("mouseup", onUp);
                                            }}
                                          >
                                            <img src={draftImages[slotIdx]} alt="" className="max-h-full max-w-full object-contain pointer-events-none" draggable={false}
                                              style={{ transform: `translate(${off.dx}%, ${off.dy}%) scale(${sc.sx}, ${sc.sy})` }} />
                                            {isResizeSel && (
                                              <div className="absolute inset-0 border-2 border-blue-400 border-dashed rounded pointer-events-none" style={{ transform: `translate(${off.dx}%, ${off.dy}%) scale(${sc.sx}, ${sc.sy})` }} />
                                            )}
                                            {isResizeSel && (
                                              <div data-resize-handle="1" className="absolute bottom-0 right-0 z-20 h-3 w-3 translate-x-1/2 translate-y-1/2 cursor-nwse-resize rounded-full bg-blue-500 shadow ring-2 ring-white"
                                                onMouseDown={(e) => {
                                                  e.stopPropagation(); e.preventDefault();
                                                  const startX = e.clientX, startY = e.clientY;
                                                  const snap: Record<number, { sx: number; sy: number }> = {};
                                                  draftChecked.forEach((c, idx) => {
                                                    if (c && draftImages[idx]) snap[idx] = draftIconScales[idx] || { sx: 1, sy: 1 };
                                                  });
                                                  const clamp = (v: number) => Math.max(0.2, Math.min(2, v));
                                                  const onMove = (ev: MouseEvent) => {
                                                    const dx = (ev.clientX - startX) / 60;
                                                    const dy = (ev.clientY - startY) / 60;
                                                    setDraftIconScales((p) => {
                                                      const upd = { ...p };
                                                      for (const key of Object.keys(snap)) {
                                                        const idx = Number(key);
                                                        const base = snap[idx];
                                                        if (ev.shiftKey) {
                                                          const d = (dx + dy) / 2;
                                                          upd[idx] = { sx: clamp(base.sx + d), sy: clamp(base.sy + d) };
                                                        } else {
                                                          upd[idx] = { sx: clamp(base.sx + dx), sy: clamp(base.sy + dy) };
                                                        }
                                                      }
                                                      return upd;
                                                    });
                                                  };
                                                  const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
                                                  window.addEventListener("mousemove", onMove);
                                                  window.addEventListener("mouseup", onUp);
                                                }} />
                                            )}
                                          </div>
                                          );
                                        })()}
                                        {on && (
                                          <span className="absolute right-0.5 top-0.5 flex h-3 w-3 items-center justify-center rounded-sm bg-blue-500">
                                            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                          {/* Add group button */}
                          {!draftResizing && (
                          <div className="flex flex-col items-start">
                            <span className="text-[8px] leading-none text-transparent">+</span>
                            <div className="flex gap-px">
                              <button type="button" onClick={() => {
                                const insertAt = draftTileTypes.findIndex((t) => t === "gold");
                                const pos = insertAt < 0 ? draftTileTypes.length : insertAt;
                                setDraftTileTypes((p) => [...p.slice(0, pos), "normal", ...p.slice(pos)]);
                                setDraftImages((p) => { const n = [...p]; n.splice(pos * 3, 0, "", "", ""); return n; });
                                setDraftChecked((p) => { const n = [...p]; n.splice(pos * 3, 0, false, false, false); return n; });
                              }}
                                className="flex flex-col items-center justify-center rounded border border-dashed border-white/30 text-white/40 transition hover:border-white/60 hover:text-white/70"
                                style={{ width: "clamp(48px, 10vw, 90px)", aspectRatio: "0.82" }}
                                title="添加普通麻将组">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                                <span className="mt-1 text-[10px]">普通</span>
                              </button>
                              <button type="button" onClick={() => {
                                setDraftTileTypes((p) => [...p, "gold"]);
                                setDraftImages((p) => [...p, "", "", ""]);
                                setDraftChecked((p) => [...p, false, false, false]);
                              }}
                                className="flex flex-col items-center justify-center rounded border border-dashed border-yellow-500/40 text-yellow-500/50 transition hover:border-yellow-400/70 hover:text-yellow-400/80"
                                style={{ width: "clamp(48px, 10vw, 90px)", aspectRatio: "0.82" }}
                                title="添加金麻将组">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                                <span className="mt-1 text-[10px]">金牌</span>
                              </button>
                            </div>
                          </div>
                          )}
                        </div>
                        {/* Resize confirm/cancel — inline below the tile grid */}
                        {draftResizing && (
                          <div className="mt-1 flex items-center justify-end gap-2 px-1 pb-1">
                            <span className="mr-auto text-[10px] text-white/40">拖拽角点调整 · Shift 等比</span>
                            <button type="button" className="rounded-md bg-slate-500/60 px-3 py-1 text-[11px] font-medium text-white/80 transition hover:bg-slate-500/80"
                              onClick={() => { setDraftResizing(false); popDraftUndo(); }}>
                              取消
                            </button>
                            <button type="button" className="rounded-md bg-blue-500 px-3 py-1 text-[11px] font-medium text-white shadow transition hover:bg-blue-600"
                              onClick={() => setDraftResizing(false)}>
                              确认
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">已选 {draftChecked.filter((v, i) => v && draftImages[i]).length} / {draftImages.filter(Boolean).length}</span>
                          <button type="button" onClick={() => {
                            pushDraftUndo();
                            const keep = draftChecked.map((c) => !c);
                            const newImgs = draftImages.filter((_, i) => keep[i]);
                            const newChk = draftChecked.filter((_, i) => keep[i]);
                            while (newImgs.length % 3 !== 0) { newImgs.push(""); newChk.push(false); }
                            const newGroupCount = newImgs.length / 3;
                            const goldCount = draftTileTypes.filter((t) => t === "gold").length;
                            const normalCount = Math.max(0, newGroupCount - goldCount);
                            const newTypes: ("normal" | "gold")[] = [
                              ...new Array(normalCount).fill("normal" as const),
                              ...new Array(goldCount).fill("gold" as const),
                            ];
                            setDraftImages(newImgs);
                            setDraftChecked(newChk);
                            setDraftTileTypes(newTypes);
                          }} disabled={!draftChecked.some(Boolean)} className="text-xs text-red-400 hover:text-red-600 disabled:opacity-30">删除选中</button>
                          <button type="button" onClick={() => { const all = draftChecked.every(Boolean); setDraftChecked(draftChecked.map(() => !all)); }}
                            className="text-xs font-medium text-blue-500 hover:text-blue-400 dark:text-blue-400 dark:hover:text-blue-300">{draftChecked.every(Boolean) ? "取消全选" : "全选"}</button>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={draftSorting || draftImages.filter(Boolean).length < 2} onClick={async () => {
                            setDraftSorting(true);
                            try {
                              const firstGoldGi = draftTileTypes.findIndex((t) => t === "gold");
                              const normalEnd = firstGoldGi >= 0 ? firstGoldGi * 3 : draftImages.length;
                              const normalSlice = draftImages.slice(0, normalEnd);
                              const goldSlice = firstGoldGi >= 0 ? draftImages.slice(normalEnd) : [];
                              const goldChkSlice = firstGoldGi >= 0 ? draftChecked.slice(normalEnd) : [];

                              const items = normalSlice.map((img, i) => ({ img, idx: i })).filter((x) => !!x.img);
                              if (items.length < 2) { setDraftSorting(false); return; }
                              const apiKey = typeof window !== "undefined" ? localStorage.getItem(API_KEY_STORAGE) : null;

                              const TILE = 72, PAD = 4, COLS = Math.min(items.length, 9);
                              const ROWS = Math.ceil(items.length / COLS);
                              const cw = COLS * TILE + (COLS + 1) * PAD;
                              const ch = ROWS * TILE + (ROWS + 1) * PAD;
                              const canvas = document.createElement("canvas");
                              canvas.width = cw; canvas.height = ch;
                              const ctx = canvas.getContext("2d")!;
                              ctx.fillStyle = "#1b4840";
                              ctx.fillRect(0, 0, cw, ch);

                              const loadImg = (src: string) => new Promise<HTMLImageElement | null>((res) => {
                                const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
                              });
                              const loaded = await Promise.all(items.map((x) => loadImg(x.img)));
                              for (let i = 0; i < items.length; i++) {
                                const col = i % COLS, row = Math.floor(i / COLS);
                                const x = PAD + col * (TILE + PAD), y = PAD + row * (TILE + PAD);
                                ctx.fillStyle = "#f0ede6";
                                ctx.fillRect(x, y, TILE, TILE);
                                if (loaded[i]) {
                                  const im = loaded[i]!;
                                  const scale = Math.min((TILE - 8) / im.width, (TILE - 8) / im.height, 1);
                                  const dw = im.width * scale, dh = im.height * scale;
                                  ctx.drawImage(im, x + (TILE - dw) / 2, y + (TILE - dh) / 2, dw, dh);
                                }
                                ctx.fillStyle = "rgba(0,0,0,0.65)";
                                ctx.fillRect(x, y, 18, 16);
                                ctx.fillStyle = "#fff";
                                ctx.font = "bold 11px sans-serif";
                                ctx.fillText(String(i), x + 3, y + 12);
                              }
                              const screenshot = canvas.toDataURL("image/jpeg", 0.8);

                              const res = await fetch("/api/ai", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "classify",
                                  prompt: `图中${items.length}个图标（编号0-${items.length - 1}），按类型分组，每组最多3个。输出JSON：{"groups":[[0,1,2],[3,4],...]}`,
                                  images: [screenshot],
                                  ...(apiKey ? { apiKey } : {}),
                                }),
                              });
                              if (res.ok) {
                                const data = await res.json();
                                const raw = (data.text || "").replace(/^```json\s*|\s*```$/g, "").trim();
                                const m = raw.indexOf("{");
                                if (m >= 0) {
                                  const parsed = JSON.parse(raw.slice(m));
                                  if (parsed.groups) {
                                    pushDraftUndo();
                                    const sortedImgs: string[] = [];
                                    const sortedChk: boolean[] = [];
                                    const used = new Set<number>();
                                    for (const g of parsed.groups) {
                                      for (const gi of g) {
                                        if (typeof gi === "number" && gi >= 0 && gi < items.length && !used.has(gi)) {
                                          sortedImgs.push(items[gi].img);
                                          sortedChk.push(draftChecked[items[gi].idx] ?? false);
                                          used.add(gi);
                                        }
                                      }
                                      while (sortedImgs.length % 3 !== 0) { sortedImgs.push(""); sortedChk.push(false); }
                                    }
                                    items.forEach((x, i) => { if (!used.has(i)) { sortedImgs.push(x.img); sortedChk.push(draftChecked[x.idx] ?? false); } });
                                    while (sortedImgs.length % 3 !== 0) { sortedImgs.push(""); sortedChk.push(false); }
                                    const normalGroupCount = sortedImgs.length / 3;
                                    const newTypes: ("normal" | "gold")[] = [
                                      ...new Array(normalGroupCount).fill("normal" as const),
                                      ...draftTileTypes.filter((t) => t === "gold"),
                                    ];
                                    setDraftImages([...sortedImgs, ...goldSlice]);
                                    setDraftChecked([...sortedChk, ...goldChkSlice]);
                                    setDraftTileTypes(newTypes);
                                  }
                                }
                              } else {
                                const errData = await res.json().catch(() => ({}));
                                console.error("Auto-sort API error:", errData);
                              }
                            } catch (err) { console.error("Auto-sort failed:", err); }
                            setDraftSorting(false);
                          }}
                            className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20">
                            {draftSorting ? "排序中…" : "自动排序"}
                          </button>
                          <button type="button" onClick={() => {
                            const imgs = [...draftImages];
                            const filled = imgs.filter(Boolean);
                            if (filled.length === 0) return;
                            // Check if identical to the most recent saved snapshot
                            if (draftHistory.length > 0) {
                              const last = draftHistory[0].images;
                              if (last.length === imgs.length && last.every((v, i) => v === imgs[i])) return;
                            }
                            setDraftHistory((p) => [{ images: imgs, tileTypes: [...draftTileTypes], ts: Date.now(), label: `牌组 ${p.length + 1}` }, ...p].slice(0, 20));
                          }} disabled={draftImages.filter(Boolean).length === 0}
                            className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20">
                            记录排版
                          </button>
                          <button type="button" disabled={draftImages.filter(Boolean).length === 0} onClick={() => exportTilesetPng(draftImages, draftTileTypes, draftIconScales, draftIconOffsets)}
                            className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20">
                            导出牌组
                          </button>
                          {isCEP && (
                            <button type="button" onClick={() => sendToCEP("import-from-psd", null)}
                              className="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-medium text-teal-600 transition hover:bg-teal-50 dark:border-teal-500 dark:bg-slate-700 dark:text-teal-300">
                              从PSD导入
                            </button>
                          )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={!draftChecked.some(Boolean)} onClick={() => {
                            const existingUrls = new Set(refineItems.map((r) => r.original));
                            const newItems: RefineItem[] = [];
                            const newTypes: ("normal" | "gold")[] = [];
                            draftImages.forEach((img, i) => {
                              if (draftChecked[i] && img && !existingUrls.has(img)) {
                                newItems.push({ original: img, cutout: img });
                                newTypes.push(draftTileTypes[Math.floor(i / 3)] || "normal");
                              }
                            });
                            if (newItems.length === 0) return;
                            setRefineItems((prev) => [...prev, ...newItems]);
                            setRefineItemTypes((prev) => [...prev, ...newTypes]);
                            setRefineChecked((prev) => [...prev, ...newItems.map(() => false)]);
                          }}
                            className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20">
                            跳过细化
                          </button>
                          <button type="button" disabled={!draftChecked.some(Boolean) || refineProcessing} onClick={() => {
                            const sel: string[] = [];
                            const types: ("normal" | "gold")[] = [];
                            draftImages.forEach((img, i) => {
                              if (draftChecked[i] && img) {
                                sel.push(img);
                                types.push(draftTileTypes[Math.floor(i / 3)] || "normal");
                              }
                            });
                            if (sel.length === 0) return;
                            setRefineRetryData(sel);
                            startRefine(sel, types);
                          }}
                            data-skin-btn="primary-medium"
                            data-skin-state={(!draftChecked.some(Boolean) || refineProcessing) ? "disabled" : "default"}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-40">
                            开始细化
                          </button>
                          {isCEP && (
                            <button type="button" disabled={!draftChecked.some(Boolean)} onClick={() => {
                              const imgs = draftImages.filter((url, i) => draftChecked[i] && url);
                              sendImagesToCEP(imgs);
                            }}
                              className="rounded-lg border border-green-300 bg-white px-3 py-1.5 text-xs font-medium text-green-600 transition hover:bg-green-50 disabled:opacity-40 dark:border-green-500 dark:bg-slate-700 dark:text-green-300">
                              导出到PSD
                            </button>
                          )}
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}

                {/* Color variant progress */}
                {(colorVarProcessing || colorVarProgress) && (
                  <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-700/50">
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-orange-200/30">
                      <div className="h-full rounded-full bg-orange-500 transition-all" style={{ width: `${colorVarPct}%` }} />
                    </div>
                    <span className="shrink-0 text-[11px] text-orange-400">{colorVarProgress} {colorVarPct}%</span>
                    {colorVarProcessing && (
                      <button type="button" onClick={() => { colorVarAbort.current?.abort(); setColorVarProcessing(false); }}
                        className="shrink-0 text-[10px] text-red-400 hover:text-red-300">取消</button>
                    )}
                  </div>
                )}

                {/* Draft history — always visible module */}
                {(() => {
                  const DHP = 3;
                  const dhPages = Math.max(1, Math.ceil(draftHistory.length / DHP));
                  const dhSafe = Math.min(dhPage, dhPages - 1);
                  const dhSlice = draftHistory.slice(dhSafe * DHP, dhSafe * DHP + DHP);
                  return (
                    <div data-skin-zone="history" className="rounded-2xl border border-slate-200 bg-slate-50/80 dark:border-slate-600 dark:bg-slate-700/50">
                      <div className="flex items-center justify-between px-4 py-3">
                        <button type="button" onClick={() => setDhOpen((o) => !o)} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          历史记录 ({draftHistory.length})
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform ${dhOpen ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9"/></svg>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {showUndoClear && draftHistBackup && (
                            <button type="button" onClick={() => { setDraftHistory(draftHistBackup); setDraftHistBackup(null); setShowUndoClear(false); }}
                              className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-600 hover:bg-amber-100 dark:border-amber-500 dark:bg-amber-900/30 dark:text-amber-400">撤销清空</button>
                          )}
                          {draftHistory.length > 0 && !confirmClearDraft && (
                            <button type="button" onClick={() => setConfirmClearDraft(true)}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-400 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-400">清空</button>
                          )}
                          {confirmClearDraft && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-red-500">确定清空{draftHistory.length}条？</span>
                              <button type="button" onClick={() => {
                                setDraftHistBackup([...draftHistory]);
                                setShowUndoClear(true);
                                setDraftHistory([]); setDhPage(0);
                                setConfirmClearDraft(false);
                                setTimeout(() => setShowUndoClear(false), 60000);
                              }}
                                className="rounded bg-red-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-600">确定</button>
                              <button type="button" onClick={() => setConfirmClearDraft(false)}
                                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-700">取消</button>
                            </div>
                          )}
                        </div>
                      </div>
                      {dhOpen && (draftHistory.length === 0 ? (
                        <p className="px-4 pb-4 text-center text-[11px] text-slate-400">暂无历史记录</p>
                      ) : (
                        <div className="px-3 pb-3">
                          <div className="grid grid-cols-3 gap-2">
                            {dhSlice.map((snap) => {
                              const filled = snap.images.filter(Boolean);
                              const groups = Math.max(Math.ceil(filled.length / 3), (snap.tileTypes?.length ?? 0));
                              return (
                                <div key={snap.ts} className="group/hist relative flex aspect-square flex-col rounded-lg border border-slate-200 bg-white p-1.5 dark:border-slate-600 dark:bg-slate-700">
                                  {/* Delete button — top-right corner */}
                                  <button type="button" data-noclk onClick={(e) => {
                                    e.stopPropagation();
                                    if (!window.confirm(`确定删除"${snap.label}"？`)) return;
                                    setDraftHistory((p) => p.filter((s) => s.ts !== snap.ts));
                                  }}
                                    className="absolute right-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-black/40 text-[10px] text-white/80 opacity-0 transition group-hover/hist:opacity-100 hover:bg-red-500 hover:text-white">
                                    ×
                                  </button>
                                  {/* Mini mahjong preview — scrollable, with group numbers */}
                                  <div className="mb-1 flex-1 cursor-pointer overflow-y-auto overflow-x-hidden rounded p-1 transition hover:ring-2 hover:ring-blue-400" style={{ backgroundColor: "#1b4840" }}
                                    onClick={(e) => { if ((e.target as HTMLElement).closest("[data-noclk]")) return; hpZoomRef.current = 1; hpPanRef.current = { x: 0, y: 0 }; setHpZoom(1); setHpPan({ x: 0, y: 0 }); setHistPreview(snap); }}>
                                    <div className="grid grid-cols-4 gap-x-1 gap-y-0.5">
                                      {Array.from({ length: groups }, (_, gi) => {
                                        const tileImg = snap.tileTypes?.[gi] === "gold" ? "/mahjong/tile-gold.png" : "/mahjong/tile-normal.png";
                                        return (
                                          <div key={gi} className="flex flex-col">
                                            <span className="text-[6px] leading-none text-white/30">{gi + 1}</span>
                                            <div className="flex gap-px">
                                              {[0, 1, 2].map((si) => {
                                                const idx = gi * 3 + si;
                                                const icon = idx < filled.length ? filled[idx] : "";
                                                return (
                                                  <div key={si} className="relative flex-1">
                                                    <img src={tileImg} alt="" className="block w-full" draggable={false} />
                                                    {icon && (
                                                      <div className="absolute left-[1%] right-[9%] top-[1%] bottom-[9%] flex items-center justify-center p-[4%]">
                                                        <img src={icon} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
                                                      </div>
                                                    )}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                  {editingHistTs === snap.ts ? (
                                    <input type="text" autoFocus value={editingHistLabel}
                                      onChange={(e) => setEditingHistLabel(e.target.value)}
                                      onBlur={() => {
                                        const val = editingHistLabel.trim();
                                        if (val) setDraftHistory((p) => p.map((s) => s.ts === snap.ts ? { ...s, label: val } : s));
                                        setEditingHistTs(null);
                                      }}
                                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditingHistTs(null); }}
                                      className="w-full rounded border border-blue-300 px-1 py-0 text-[10px] font-medium text-slate-700 outline-none dark:border-blue-500 dark:bg-slate-600 dark:text-slate-200" />
                                  ) : (
                                    <p className="truncate text-[10px] font-medium text-slate-700 dark:text-slate-200 cursor-text"
                                      onDoubleClick={() => { setEditingHistTs(snap.ts); setEditingHistLabel(snap.label); }}>
                                      {snap.label}
                                    </p>
                                  )}
                                  <p className="text-[9px] text-slate-400">{filled.length}张 · {fmtTime(snap.ts)}</p>
                                  <div className="mt-auto flex gap-1 pt-1">
                                    <button type="button" onClick={() => restoreSnapshot(snap)}
                                      className="flex-1 rounded border border-blue-200 py-0.5 text-[9px] text-blue-500 hover:bg-blue-50 dark:border-blue-500 dark:text-blue-400">
                                      编辑
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          {dhPages > 1 && (
                            <div className="mt-2 flex items-center justify-center gap-2">
                              <button type="button" disabled={dhSafe === 0} onClick={() => setDhPage((p) => Math.max(0, p - 1))}
                                className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 text-slate-400 disabled:opacity-30 dark:border-slate-600">
                                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                              </button>
                              <span className="text-[10px] text-slate-400">{dhSafe + 1}/{dhPages}</span>
                              <button type="button" disabled={dhSafe >= dhPages - 1} onClick={() => setDhPage((p) => Math.min(dhPages - 1, p + 1))}
                                className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 text-slate-400 disabled:opacity-30 dark:border-slate-600">
                                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}

              </div>
            )}
          </div>
        </section>


        {/* ── 4. 细化输出 ── */}
        <section data-skin="draft" className="rounded-[28px] border border-white/70 bg-white/80 shadow-[0_12px_40px_rgba(37,99,235,0.06)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-800/80">
          <div className="p-5 lg:p-7">
            <button type="button" onClick={() => setSec4Open((o) => !o)} className="flex items-center gap-2 text-lg font-semibold text-ink dark:text-slate-200">
              细化 {refineItems.length > 0 && <span className="text-sm font-normal text-slate-400">({refineItems.length})</span>}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`text-slate-400 transition-transform ${sec4Open ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9" /></svg>
            </button>

            {sec4Open && (
              <div className="mt-4 space-y-3">
                {(refineProcessing || refineProgress) && (
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 dark:border-slate-600 dark:bg-slate-700/50">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-600 dark:text-slate-300">{refineProgress}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-blue-700 dark:text-blue-300">{refinePct}%</span>
                        {refineProcessing && (
                          <button type="button" onClick={() => refineAbort.current?.abort()}
                            className="rounded bg-red-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-600">取消</button>
                        )}
                        {!refineProcessing && refineRetryData && (
                          <button type="button" onClick={() => startRefine(refineRetryData)}
                            className="rounded bg-blue-500 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-blue-600">重试</button>
                        )}
                      </div>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-white dark:bg-slate-600">
                      <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-500" style={{ width: `${refinePct}%` }} />
                    </div>
                  </div>
                )}

                {refineItems.length > 0 && (
                  <>
                    {/* Collapsible header */}
                    <button type="button" onClick={() => setRefineItemsCollapsed((c) => !c)}
                      className="flex w-full items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                        className={`transition-transform ${refineItemsCollapsed ? "" : "rotate-180"}`}><polyline points="6 9 12 15 18 9" /></svg>
                      筛选区 ({refineItems.length})
                    </button>

                    {!refineItemsCollapsed && (
                      <div className="grid grid-cols-6 gap-2 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12">
                        {refineItems.map((item, i) => (
                          <button key={i} type="button"
                            onClick={() => setRefineChecked((p) => p.map((v, j) => j === i ? !v : v))}
                            onDoubleClick={(e) => { e.preventDefault(); setRefinePreview(i); }}
                            onContextMenu={(e) => { e.preventDefault(); setRefineCtxMenu({ x: e.clientX, y: e.clientY, idx: i }); }}
                            className={`relative flex items-center justify-center rounded-lg border aspect-square transition ${refineChecked[i] ? "border-blue-400 shadow-md" : "border-slate-200 dark:border-slate-600"}`}>
                            <span className="absolute inset-0 overflow-hidden rounded-lg flex items-center justify-center">
                              <img src={item.cutout} alt={`细化${i + 1}`} className="max-h-full max-w-full object-contain" />
                            </span>
                            {refineChecked[i] && (
                              <span className="absolute -right-1 -top-1 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-blue-500">
                                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-between px-4 pb-4">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-400">已选 {refineChecked.filter(Boolean).length}</span>
                        <button type="button" onClick={() => {
                          setRefineItems((p) => p.filter((_, i) => !refineChecked[i]));
                          setRefineChecked((p) => p.filter((_, i) => !refineChecked[i]));
                        }} disabled={!refineChecked.some(Boolean)} className="text-xs text-red-400 hover:text-red-600 disabled:opacity-30">删除选中</button>
                        <button type="button" onClick={() => { const all = refineChecked.every(Boolean); setRefineChecked(refineChecked.map(() => !all)); }}
                          className="text-xs font-medium text-blue-500 hover:text-blue-400 dark:text-blue-400 dark:hover:text-blue-300">{refineChecked.every(Boolean) ? "取消全选" : "全选"}</button>
                      </div>
                      <div className="flex gap-1.5">
                        <button type="button" disabled={!refineChecked.some(Boolean)} onClick={() => {
                          const indices = refineChecked.map((c, i) => c ? i : -1).filter((i) => i >= 0);
                          psdPreviewRef.current?.placeItems(indices);
                        }}
                          className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20">
                          载入预览
                        </button>
                        {isCEP && (
                          <button type="button" onClick={() => {
                            const imgs = refineItems.filter((_, i) => refineChecked[i]).map((item) => item.cutout).filter(Boolean);
                            sendImagesToCEP(imgs);
                          }} disabled={!refineChecked.some(Boolean)}
                            className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-green-700 disabled:opacity-40">
                            导出到PSD
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* PSD 预览 (inline) */}
            <FestivalHomePsdPreview
              ref={psdPreviewRef}
              refineItems={refineItems}
              refineItemTypes={refineItemTypes}
              onSlotAssignmentChange={(m) => { psdSlotAssignments.current = m; }}
              onSlotTransformsChange={(s, o) => { psdSlotScales.current = s; psdSlotOffsets.current = o; }}
              exportDisabled={refineItems.length === 0}
              onExportPsd={async () => {
                if (refineItems.length === 0) return;
                const slotMap = psdSlotAssignments.current;
                const scaleMap = psdSlotScales.current;
                const offsetMap = psdSlotOffsets.current;
                const buildTransform = (slotName: string) => {
                  const sc = scaleMap.get(slotName);
                  const off = offsetMap.get(slotName);
                  if (!sc && !off) return undefined;
                  const sx = sc?.sx ?? 1;
                  const sy = sc?.sy ?? 1;
                  const dx = off?.dx ?? 0;
                  const dy = off?.dy ?? 0;
                  if (sx === 1 && sy === 1 && dx === 0 && dy === 0) return undefined;
                  return { sx, sy, dx, dy };
                };
                let allIcons: { url: string; layerName: string; transform?: { sx: number; sy: number; dx: number; dy: number } }[];
                if (slotMap.size > 0) {
                  allIcons = [];
                  slotMap.forEach((refIdx, slotName) => {
                    if (refIdx < refineItems.length) {
                      allIcons.push({
                        url: refineItems[refIdx].cutout,
                        layerName: slotName,
                        transform: buildTransform(slotName),
                      });
                    }
                  });
                } else {
                  let normalSeq = 0;
                  let goldSeq = 0;
                  allIcons = refineItems.map((item, idx) => {
                    const isGold = refineItemTypes[idx] === "gold";
                    if (isGold) { goldSeq++; const layerName = `金麻将${String(goldSeq).padStart(2, "0")}`; return { url: item.cutout, layerName, transform: buildTransform(layerName) }; }
                    normalSeq++;
                    const layerName = String(normalSeq).padStart(2, "0");
                    return { url: item.cutout, layerName, transform: buildTransform(layerName) };
                  });
                }
                try {
                  const res = await fetch("/api/festival-home/export-psd", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ icons: allIcons }),
                  });
                  if (!res.ok) { const e = await res.json().catch(() => null); alert((e as { error?: string })?.error || "导出失败"); return; }
                  const blob = await res.blob();
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = "mahjong-icons.psd";
                  a.click();
                  URL.revokeObjectURL(a.href);
                } catch (err) { alert("导出PSD失败: " + (err instanceof Error ? err.message : err)); }
              }}
            />
          </div>
        </section>

        {/* ── 5. 资源输出 ── */}
        <section data-skin="draft" data-skin-compact="" className="rounded-[28px] border border-white/70 bg-white/80 shadow-[0_12px_40px_rgba(37,99,235,0.06)] backdrop-blur-xl dark:border-slate-700 dark:bg-slate-800/80">
          <div className="p-5 lg:p-7">
            <button type="button" onClick={() => setSec5Open((o) => !o)} className="flex items-center gap-2 text-lg font-semibold text-ink dark:text-slate-200">
              资源输出
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`text-slate-400 transition-transform ${sec5Open ? "rotate-180" : ""}`}><polyline points="6 9 12 15 18 9" /></svg>
            </button>

            {sec5Open && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center gap-2">
                  <label className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">文件夹名称</label>
                  <input
                    type="text"
                    data-skin-zone="theme-input"
                    value={resourceTheme}
                    onChange={(e) => setResourceTheme(e.target.value)}
                    placeholder="输入主题名"
                    className="w-40 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-ink outline-none transition focus:border-blue-400 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200"
                    autoComplete="off"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    data-form-type="other"
                  />
                  <span className="text-sm text-slate-400">麻将块</span>
                </div>
                <div
                  data-skin-zone="upload"
                  className={`flex min-h-[120px] flex-col items-center justify-center rounded-2xl border-2 border-dashed transition ${resourcePsd ? "border-green-400 bg-green-50/50 dark:border-green-500 dark:bg-green-900/20" : "border-slate-300 bg-slate-50/60 dark:border-slate-600 dark:bg-slate-700/30"}`}
                  onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add("border-blue-400", "bg-blue-50/50"); }}
                  onDragLeave={(e) => { e.currentTarget.classList.remove("border-blue-400", "bg-blue-50/50"); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.currentTarget.classList.remove("border-blue-400", "bg-blue-50/50");
                    const file = e.dataTransfer.files[0];
                    if (file && (file.name.endsWith(".psd") || file.name.endsWith(".psb"))) {
                      setResourcePsd(file);
                    } else {
                      alert("请拖入 PSD 文件");
                    }
                  }}
                >
                  {resourcePsd ? (
                    <div className="flex items-center gap-3 px-4">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-green-500">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                      </svg>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-700 dark:text-slate-200">{resourcePsd.name}</p>
                        <p className="text-[10px] text-slate-400">{(resourcePsd.size / 1024 / 1024).toFixed(1)} MB</p>
                      </div>
                      <button type="button" onClick={() => setResourcePsd(null)} className="text-xs text-red-400 hover:text-red-600">移除</button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 py-4">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-slate-300 dark:text-slate-500">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                      </svg>
                      <p className="text-xs text-slate-400 dark:text-slate-500">拖入调整后的 PSD 文件</p>
                    </div>
                  )}
                </div>

                <div className="flex justify-end pr-4">
                  <button type="button"
                    data-skin-btn="primary-medium"
                    data-skin-state={resourceExporting ? "loading" : (!resourcePsd || !resourceTheme.trim()) ? "disabled" : "default"}
                    disabled={!resourcePsd || resourceExporting || !resourceTheme.trim()}
                    onClick={async () => {
                      if (!resourcePsd || !resourceTheme.trim()) return;
                      setResourceExporting(true);
                      try {
                        const fd = new FormData();
                        fd.append("psd", resourcePsd);
                        fd.append("theme", resourceTheme.trim());
                        const res = await fetch("/api/festival-home/export-resources", { method: "POST", body: fd });
                        if (!res.ok) {
                          const e = await res.json().catch(() => null);
                          alert((e as { error?: string })?.error || "导出失败");
                          return;
                        }
                        const blob = await res.blob();
                        const a = document.createElement("a");
                        a.href = URL.createObjectURL(blob);
                        a.download = `${resourceTheme.trim()}麻将块.zip`;
                        a.click();
                        URL.revokeObjectURL(a.href);
                      } catch (err) {
                        alert("导出资源失败: " + (err instanceof Error ? err.message : err));
                      } finally {
                        setResourceExporting(false);
                      }
                    }}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-40">
                    {resourceExporting ? "导出中…" : "导出资源"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        </>)}
        {/* ↑ SHOW_ADVANCED_STAGES 开关结束: 草图调整 / 细化 / 资源输出 三段 */}

      {/* ── Draft Fullscreen Mahjong Preview ── */}
      {draftFullscreen && draftImages.length > 0 && (() => {
        const groupCount = Math.max(Math.ceil(draftImages.length / 3), draftTileTypes.length);
        return (
          <div className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-sm cursor-pointer" onClick={() => setDraftFullscreen(false)}>
            <div className="flex shrink-0 items-center justify-between px-4 py-3">
              <button type="button" onClick={(e) => { e.stopPropagation(); setDraftFullscreen(false); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
              <span className="text-xs text-white/50">{Math.round(draftZoom * 100)}% · 滚轮缩放 · 拖拽平移</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); exportTilesetPng(draftImages, draftTileTypes, draftIconScales, draftIconOffsets); }}
                className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">
                导出大图
              </button>
            </div>
            <div ref={draftContainerRef} className="relative min-h-0 flex-1 overflow-hidden"
              onWheel={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                // Mouse position in container space
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;
                // Read current values from refs (synchronous, no stale closures)
                const oldZoom = draftZoomRef.current;
                const oldPan = draftPanRef.current;
                const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
                const newZoom = Math.min(Math.max(oldZoom * factor, 0.3), 5);
                // Point on the content under the mouse: contentPt = (mouse - pan) / zoom
                // After zoom, we want the same content point under the mouse:
                // mouse = contentPt * newZoom + newPan  =>  newPan = mouse - contentPt * newZoom
                const contentX = (mx - oldPan.x) / oldZoom;
                const contentY = (my - oldPan.y) / oldZoom;
                const newPan = {
                  x: mx - contentX * newZoom,
                  y: my - contentY * newZoom,
                };
                draftZoomRef.current = newZoom;
                draftPanRef.current = newPan;
                setDraftZoom(newZoom);
                setDraftPan(newPan);
              }}
              onMouseDown={(e) => {
                if (e.button !== 1) return;
                e.preventDefault();
                e.stopPropagation();
                const startX = e.clientX, startY = e.clientY;
                const startPan = { ...draftPanRef.current };
                const onMove = (ev: MouseEvent) => {
                  ev.preventDefault();
                  const np = { x: startPan.x + ev.clientX - startX, y: startPan.y + ev.clientY - startY };
                  draftPanRef.current = np;
                  setDraftPan(np);
                };
                const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
                window.addEventListener("mousemove", onMove);
                window.addEventListener("mouseup", onUp);
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div ref={draftContentRef} className="absolute" style={{ transformOrigin: "0 0", transform: `translate(${draftPan.x}px, ${draftPan.y}px) scale(${draftZoom})` }}>
                <div className="inline-flex flex-wrap gap-x-6 gap-y-3 rounded-lg p-4" style={{ backgroundColor: "#1b4840", maxWidth: 1100 }}>
                    {Array.from({ length: groupCount }, (_, gi) => {
                      const tileImg = draftTileTypes[gi] === "gold" ? "/mahjong/tile-gold.png" : "/mahjong/tile-normal.png";
                      return (
                        <div key={gi} className="flex flex-col items-start">
                          <span className="text-[10px] leading-none text-white/40">{gi + 1}</span>
                          <div className="flex gap-px">
                            {[0, 1, 2].map((si) => {
                              const slotIdx = gi * 3 + si;
                              const hasIcon = slotIdx < draftImages.length && !!draftImages[slotIdx];
                              return (
                                <div key={si} className="relative" style={{ width: 80 }}>
                                  <img src={tileImg} alt="" className="block w-full" draggable={false} />
                                  {hasIcon && (
                                    <div className="absolute left-[1%] right-[9%] top-[1%] bottom-[9%] flex items-center justify-center p-[6%]">
                                      <img src={draftImages[slotIdx]} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── History Snapshot Preview ── */}
      {histPreview && (() => {
        const filled = histPreview.images.filter(Boolean);
        const hpTypes = histPreview.tileTypes ?? [];
        const groupCount = Math.max(Math.ceil(histPreview.images.length / 3), hpTypes.length);
        return (
          <div className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-sm cursor-pointer" onClick={() => setHistPreview(null)}>
            <div className="flex shrink-0 items-center justify-between px-4 py-3">
              <button type="button" onClick={(e) => { e.stopPropagation(); setHistPreview(null); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
              <span className="text-xs text-white/50">{histPreview.label} · {filled.length} 张 · {fmtTime(histPreview.ts)} · {Math.round(hpZoom * 100)}%</span>
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button type="button" onClick={() => exportTilesetPng(histPreview.images, histPreview.tileTypes ?? [])}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">
                  导出大图
                </button>
                <button type="button" onClick={() => { restoreSnapshot(histPreview); setHistPreview(null); }}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">
                  替换当前牌组
                </button>
              </div>
            </div>
            <div ref={hpContainerRef} className="relative min-h-0 flex-1 overflow-hidden"
              onWheel={(e) => {
                e.preventDefault(); e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = e.clientX - rect.left, my = e.clientY - rect.top;
                const oldZ = hpZoomRef.current, oldP = hpPanRef.current;
                const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
                const nz = Math.min(Math.max(oldZ * factor, 0.3), 5);
                const cx = (mx - oldP.x) / oldZ, cy = (my - oldP.y) / oldZ;
                const np = { x: mx - cx * nz, y: my - cy * nz };
                hpZoomRef.current = nz; hpPanRef.current = np;
                setHpZoom(nz); setHpPan(np);
              }}
              onMouseDown={(e) => {
                if (e.button !== 1) return;
                e.preventDefault(); e.stopPropagation();
                const sx = e.clientX, sy = e.clientY, sp = { ...hpPanRef.current };
                const onMove = (ev: MouseEvent) => { ev.preventDefault(); const np = { x: sp.x + ev.clientX - sx, y: sp.y + ev.clientY - sy }; hpPanRef.current = np; setHpPan(np); };
                const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
                window.addEventListener("mousemove", onMove); window.addEventListener("mouseup", onUp);
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div ref={hpContentRef} className="absolute" style={{ transformOrigin: "0 0", transform: `translate(${hpPan.x}px, ${hpPan.y}px) scale(${hpZoom})` }}>
                <div className="inline-flex flex-wrap gap-x-6 gap-y-3 rounded-lg p-4" style={{ backgroundColor: "#1b4840", maxWidth: 1100 }}>
                  {Array.from({ length: groupCount }, (_, gi) => {
                    const tileImg = hpTypes[gi] === "gold" ? "/mahjong/tile-gold.png" : "/mahjong/tile-normal.png";
                    return (
                      <div key={gi} className="flex flex-col items-start">
                        <span className="text-[10px] leading-none text-white/40">{gi + 1}</span>
                        <div className="flex gap-px">
                          {[0, 1, 2].map((si) => {
                            const slotIdx = gi * 3 + si;
                            const icon = slotIdx < histPreview.images.length ? histPreview.images[slotIdx] : "";
                            return (
                              <div key={si} className="relative" style={{ width: 80 }}>
                                <img src={tileImg} alt="" className="block w-full" draggable={false} />
                                {icon && (
                                  <div className="absolute left-[1%] right-[9%] top-[1%] bottom-[9%] flex items-center justify-center p-[6%]">
                                    <img src={icon} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Draft Context Menu (portal to body to escape transform containment) ── */}
      {draftCtxMenu && typeof document !== "undefined" && createPortal(
        <div ref={draftCtxRef} className="fixed z-[9999] min-w-[140px] overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-lg dark:border-slate-600 dark:bg-slate-800/95"
          style={{ left: draftCtxMenu.x, top: draftCtxMenu.y }}>
          {/* 1. 调整 */}
          <button type="button" className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            onClick={() => {
              setDraftCtxMenu(null);
              pushDraftUndo();
              setDraftResizing(true);
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
            调整
          </button>
          {/* 2. 生成变色 */}
          <button type="button" disabled={colorVarProcessing} className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-700"
            onClick={async () => {
              setDraftCtxMenu(null);
              const selIdx = draftImages.findIndex((url, i) => draftChecked[i] && url);
              if (selIdx < 0) return;
              const imgUrl = draftImages[selIdx];
              const davinciKey = localStorage.getItem(DAVINCI_API_KEY_STORAGE)?.trim();
              if (!davinciKey) { alert("请先登录 DaVinci API Key"); return; }
              setColorVarProcessing(true);
              setColorVarProgress("提交变色任务…");
              setColorVarPct(0);
              const ac = new AbortController();
              colorVarAbort.current = ac;
              const pendingTiles: string[] = [];
              try {
                let dataUrl = imgUrl;
                if (!imgUrl.startsWith("data:")) {
                  const r = await fetch(imgUrl);
                  const blob = await r.blob();
                  dataUrl = await new Promise<string>((res) => { const rd = new FileReader(); rd.onload = () => res(rd.result as string); rd.readAsDataURL(blob); });
                }
                const res = await fetch("/api/festival-home/color-variant", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ imageDataUrl: dataUrl, davinciApiKey: davinciKey }),
                  signal: ac.signal,
                });
                if (!res.ok) throw new Error("变色牌请求失败");
                const reader = res.body!.getReader();
                const dec = new TextDecoder();
                let buf = "";
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  buf += dec.decode(value, { stream: true });
                  const parts = buf.split("\n\n");
                  buf = parts.pop() || "";
                  for (const part of parts) {
                    const evMatch = part.match(/^event:\s*(.+)$/m);
                    const dataMatch = part.match(/^data:\s*(.+)$/m);
                    if (!evMatch || !dataMatch) continue;
                    const ev = evMatch[1], d = JSON.parse(dataMatch[1]);
                    if (ev === "progress") { setColorVarProgress(d.label || ""); setColorVarPct((prev) => Math.max(prev, d.percent || 0)); }
                    if (ev === "tile") { pendingTiles.push(d.cutout || d.original); }
                    if (ev === "done") {
                      setColorVarPct(100); setColorVarProgress("已完成");
                      if (pendingTiles.length > 0) {
                        pushDraftUndo();
                        const existing = new Set(draftImages.filter(Boolean));
                        const newUrls = pendingTiles.filter((u) => !existing.has(u));
                        if (newUrls.length > 0) {
                          setDraftImages((prev) => {
                            const next = [...prev];
                            const nextChk = [...draftChecked];
                            const nextTypes = [...draftTileTypes];
                            let qi = 0;
                            const firstGold = nextTypes.indexOf("gold");
                            const normalEnd = firstGold >= 0 ? firstGold * 3 : next.length;
                            for (let s = 0; s < normalEnd && qi < newUrls.length; s++) {
                              if (!next[s]) { next[s] = newUrls[qi]; nextChk[s] = false; qi++; }
                            }
                            if (qi < newUrls.length) {
                              const remaining = newUrls.slice(qi);
                              const extraGroups = Math.ceil(remaining.length / 3);
                              const insertAt = firstGold >= 0 ? firstGold : nextTypes.length;
                              for (let g = 0; g < extraGroups; g++) {
                                for (let s = 0; s < 3; s++) {
                                  const ri = g * 3 + s;
                                  next.splice(insertAt * 3 + g * 3 + s, 0, ri < remaining.length ? remaining[ri] : "");
                                  nextChk.splice(insertAt * 3 + g * 3 + s, 0, false);
                                }
                                nextTypes.splice(insertAt + g, 0, "normal");
                              }
                              setDraftTileTypes(nextTypes);
                            }
                            setDraftChecked(nextChk);
                            return next;
                          });
                        }
                      }
                    }
                    if (ev === "error") throw new Error(d.message);
                  }
                }
              } catch (err) {
                if ((err as Error).name !== "AbortError") {
                  console.error("变色牌失败:", err);
                  setColorVarProgress(`失败: ${(err as Error).message}`);
                }
              } finally {
                setColorVarProcessing(false);
                colorVarAbort.current = null;
                setTimeout(() => { setColorVarProgress(""); setColorVarPct(0); }, 3000);
              }
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>
            {colorVarProcessing ? "变色中…" : "生成变色"}
          </button>
          {/* 3. 下载选中 */}
          <button type="button" className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            onClick={async () => {
              setDraftCtxMenu(null);
              const sel = draftImages.map((url, i) => draftChecked[i] && url ? { url, idx: i } : null).filter(Boolean) as { url: string; idx: number }[];
              if (sel.length === 0) return;
              if (sel.length === 1) {
                const a = document.createElement("a"); a.href = sel[0].url; a.download = `draft-${sel[0].idx + 1}.png`; a.click();
                return;
              }
              const zip = new JSZip();
              for (const { url, idx } of sel) {
                const res = await fetch(url);
                const blob = await res.blob();
                zip.file(`draft-${idx + 1}.png`, blob);
              }
              const content = await zip.generateAsync({ type: "blob" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(content);
              a.download = `draft-icons-${sel.length}.zip`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            下载选中
          </button>
        </div>,
        document.body
      )}

      {/* ── Tile Preview Context Menu (portal to body) ── */}
      {tileCtxMenu && typeof document !== "undefined" && createPortal(
        <div ref={tileCtxRef} className="fixed z-[9999] min-w-[120px] overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-lg dark:border-slate-600 dark:bg-slate-800/95"
          style={{ left: tileCtxMenu.x, top: tileCtxMenu.y }}>
          <button type="button" className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            disabled={selectedCount === 0}
            onClick={() => { setTileCtxMenu(null); placeSelectedTiles(); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
            草图调整
          </button>
        </div>,
        document.body
      )}

      {/* Resize floating bar removed — buttons are now inline in the draft tile grid */}

      {/* ── Refine Context Menu ── */}
      {refineCtxMenu && typeof document !== "undefined" && createPortal(
        <div ref={refineCtxRef} className="fixed z-[9999] min-w-[120px] overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-lg dark:border-slate-600 dark:bg-slate-800/95"
          style={{ left: refineCtxMenu.x, top: refineCtxMenu.y }}>
          <button type="button" className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            onClick={() => { const it = refineItems[refineCtxMenu.idx]; if (it) { const a = document.createElement("a"); a.href = it.cutout; a.download = it.cutFile || `refined-cutout-${refineCtxMenu.idx + 1}.png`; a.click(); } setRefineCtxMenu(null); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            下载抠图
          </button>
          <button type="button" className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            onClick={() => { const it = refineItems[refineCtxMenu.idx]; if (it) { const a = document.createElement("a"); a.href = it.original; a.download = it.origFile || `refined-${refineCtxMenu.idx + 1}.png`; a.click(); } setRefineCtxMenu(null); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            下载原图
          </button>
        </div>,
        document.body
      )}

      {/* ── Refine Preview Lightbox (portal to body) ── */}
      {refinePreview !== null && refineItems[refinePreview] && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9998] flex flex-col bg-black/95 backdrop-blur-sm cursor-pointer" onClick={() => setRefinePreview(null)}>
          <div className="flex shrink-0 items-center justify-between px-4 py-3">
            <button type="button" onClick={(e) => { e.stopPropagation(); setRefinePreview(null); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
            <span className="text-xs text-white/50">{refinePreview + 1} / {refineItems.length}</span>
            <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
              <a href={refineItems[refinePreview].cutout} download={refineItems[refinePreview].cutFile || `refined-cutout-${refinePreview + 1}.png`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">下载抠图</a>
              <a href={refineItems[refinePreview].original} download={refineItems[refinePreview].origFile || `refined-${refinePreview + 1}.png`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">下载原图</a>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center px-4"
            onContextMenu={(e) => {
              e.preventDefault(); e.stopPropagation();
              setRefineCtxMenu({ x: e.clientX, y: e.clientY, idx: refinePreview });
            }}>
            <img src={refineItems[refinePreview].original} alt={`预览 ${refinePreview + 1}`} className="max-h-full max-w-full object-contain" />
          </div>
          {refineItems.length > 1 && (
            <div className="flex shrink-0 items-center justify-center gap-4 py-4">
              <button type="button" onClick={(e) => { e.stopPropagation(); setRefinePreview((refinePreview - 1 + refineItems.length) % refineItems.length); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <span className="min-w-[48px] text-center text-sm text-white/70">{refinePreview + 1} / {refineItems.length}</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); setRefinePreview((refinePreview + 1) % refineItems.length); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            </div>
          )}
        </div>,
        document.body
      )}

      {/* ── Draft Preview Lightbox (portal to body) ── */}
      {draftPreview !== null && draftImages[draftPreview] && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/95 backdrop-blur-sm cursor-pointer" onClick={() => setDraftPreview(null)}>
          <button type="button" onClick={(e) => { e.stopPropagation(); setDraftPreview(null); }} className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          <img src={draftImages[draftPreview]} alt={`草图 ${draftPreview + 1}`} className="max-h-[90vh] max-w-[90vw] object-contain" />
        </div>,
        document.body
      )}

      {/* ── Fullscreen Lightbox (portal to body) ── */}
      {lightbox && typeof document !== "undefined" && (() => {
        const ci = lightbox.idx;
        const tileList = visibleTiles.length > 0 ? visibleTiles : imgs;
        const cutTileList = visibleCutTiles.length > 0 ? visibleCutTiles : cuts;
        const showUrl = cutTileList[ci] || tileList[ci] || imgs[ci] || "";
        const origTileUrl = tileList[ci] || imgs[ci] || "";
        const total = tileList.length || imgs.length;
        if (!showUrl) return null;
        return createPortal(
          <div className="fixed inset-0 z-[9998] flex flex-col bg-black/95 backdrop-blur-sm cursor-pointer" onClick={closeLightbox}>
            <div className="flex shrink-0 items-center justify-between px-4 py-3">
              <button type="button" onClick={(e) => { e.stopPropagation(); closeLightbox(); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
              <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                <a href={origTileUrl} download={`icon-${ci + 1}.png`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">下载原图</a>
                {cutTileList[ci] && <a href={cutTileList[ci]} download={`icon-cutout-${ci + 1}.png`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">下载抠图</a>}
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center px-4">
              <img src={showUrl} alt={`预览 ${ci + 1}`} className="max-h-full max-w-full object-contain" />
            </div>
            {total > 1 && (
              <div className="flex shrink-0 items-center justify-center gap-4 py-4">
                <button type="button" onClick={(e) => { e.stopPropagation(); setLightbox({ idx: (ci - 1 + total) % total }); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                </button>
                <span className="min-w-[48px] text-center text-sm text-white/70">{ci + 1} / {total}</span>
                <button type="button" onClick={(e) => { e.stopPropagation(); setLightbox({ idx: (ci + 1) % total }); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                </button>
              </div>
            )}
          </div>,
          document.body
        );
      })()}

      {/* 节日主页·双击大图查看 (复用同一个 portal 渲染模式) */}
      {fhLightbox && typeof document !== "undefined" && (() => {
        const total = fhLightbox.urls.length;
        const ci = ((fhLightbox.idx % total) + total) % total;
        const url = fhLightbox.urls[ci];
        if (!url) return null;
        return createPortal(
          <div className="fixed inset-0 z-[9998] flex flex-col bg-black/95 backdrop-blur-sm cursor-pointer" onClick={fhCloseLightbox}>
            <div className="flex shrink-0 items-center justify-between px-4 py-3">
              <button type="button" onClick={(e) => { e.stopPropagation(); fhCloseLightbox(); }} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white" title="关闭">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <a href={url} download={`festival-home-${ci + 1}.png`} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/20 hover:text-white">下载</a>
                {total > 1 && (
                  <>
                    <button type="button" onClick={() => setFhLightbox({ urls: fhLightbox.urls, idx: (ci - 1 + total) % total })} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                    </button>
                    <span className="text-xs text-white/70">{ci + 1} / {total}</span>
                    <button type="button" onClick={() => setFhLightbox({ urls: fhLightbox.urls, idx: (ci + 1) % total })} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center px-4 pb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
            </div>
          </div>,
          document.body,
        );
      })()}
    </div>
  );
}

// ── 节日主页·当前 batch 展示 (右侧预览区) ──
//
// 跟节日麻将的 active 体系数据流分离, 但 UI 体验对齐:
//   - 网格 (3 列 × N 行, 每张 1:2 竖向)
//   - 单选 / 全选 (作用范围: 当前 batch 所有完成的子图)
//   - 翻页 (按 task 翻页, 一页 1 个 task = 3 张子图)
//   - 双击大图 (在 FestivalHomeLightbox 里渲染)
//   - 右下角"草图调整"按钮 (P0 阶段是占位, 接 fhPlaceSelected)
function FestivalHomeActiveView(props: {
  active: FHBatch;
  taskPage: number;
  onTaskPageChange: (p: number) => void;
  selected: Set<string>;
  onToggleSelect: (url: string) => void;
  onToggleAll: () => void;
  allUrls: string[];
  onDoubleClick: (url: string) => void;
  onPlace: () => void;
  onRetryTask: (batchId: string, taskId: string) => void;
}) {
  const { active, taskPage, onTaskPageChange, selected, onToggleSelect, onToggleAll, allUrls, onDoubleClick, onPlace, onRetryTask } = props;

  const totalTasks = active.tasks.length;
  const safeIdx = Math.min(Math.max(taskPage, 0), totalTasks - 1);
  const currentTask = active.tasks[safeIdx];

  const allDoneSelected = allUrls.length > 0 && allUrls.every((u) => selected.has(u));

  return (
    <div data-skin-zone="result-card" className="flex flex-col overflow-hidden rounded-xl border border-dashed border-blue-200 bg-white dark:border-slate-600 dark:bg-slate-800">
      {/* batch info bar */}
      <div className="flex items-center gap-3 border-b border-slate-100 px-3 py-2 text-xs">
        <div className="min-w-0 truncate font-medium text-slate-800">
          {active.theme}
          <span className="ml-1 font-normal text-slate-400">· 共 {active.count} 张</span>
        </div>
      </div>

      {/* 子图 grid - 一行 3 张 */}
      <div className="overflow-y-auto rounded-lg p-2">
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((slot) => {
            if (!currentTask) return null;
            if (currentTask.status === "failed" && slot === 0) {
              return (
                <div key={slot} className="col-span-3 rounded-md border border-red-300 bg-red-50 p-3 text-center text-xs text-red-600">
                  <div className="mb-1 font-semibold">✗ 该组生图失败</div>
                  <div className="mb-2 opacity-70">{currentTask.error || "未知错误"}</div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onRetryTask(active.id, currentTask.taskId); }}
                    className="rounded-md border border-red-400 bg-white px-3 py-1 text-xs font-medium text-red-700 transition hover:bg-red-100"
                  >
                    重试该组
                  </button>
                </div>
              );
            }
            if (currentTask.status === "failed") return null;
            const url = currentTask.savedUrls?.[slot];
            const isChecked = url ? selected.has(url) : false;
            return (
              <div
                key={slot}
                className={`relative cursor-pointer rounded-md overflow-hidden border-2 transition ${
                  isChecked ? "border-emerald-500 shadow shadow-emerald-200/50" : "border-slate-200 hover:border-blue-300"
                }`}
                onClick={() => url && onToggleSelect(url)}
                onDoubleClick={() => url && onDoubleClick(url)}
              >
                <div className="relative w-full bg-slate-100" style={{ paddingBottom: "200%" /* 1:2 竖向 */ }}>
                  {url ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={url} alt={`tile-${slot + 1}`} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[10px] text-slate-500">
                      <div className="h-5 w-5 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
                      <span>生图中…</span>
                    </div>
                  )}
                </div>
                {url && (
                  <div className="absolute bottom-1 right-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 shadow" onClick={(e) => { e.stopPropagation(); onToggleSelect(url); }}>
                    {isChecked ? (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                    ) : (
                      <div className="h-3 w-3 rounded-full border border-slate-300" />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 操作栏 */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAll}
            disabled={allUrls.length === 0}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 disabled:opacity-40"
          >
            {allDoneSelected ? "取消全选" : "全选"}
          </button>
          {totalTasks > 1 && (
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <button
                type="button"
                disabled={safeIdx === 0}
                onClick={() => onTaskPageChange(Math.max(0, safeIdx - 1))}
                className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <span>组 {safeIdx + 1} / {totalTasks}</span>
              <button
                type="button"
                disabled={safeIdx >= totalTasks - 1}
                onClick={() => onTaskPageChange(Math.min(totalTasks - 1, safeIdx + 1))}
                className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            </div>
          )}
          <span className="text-xs text-slate-400">已选 {selected.size}</span>
        </div>
        <button
          type="button"
          onClick={onPlace}
          disabled={selected.size === 0}
          data-skin-btn="primary-medium"
          data-skin-state={selected.size === 0 ? "disabled" : "default"}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-40"
        >
          草图调整
        </button>
      </div>
    </div>
  );
}
