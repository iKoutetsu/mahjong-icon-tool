"use client";

// ⚠ 节日主页专属 — 从 src/components/PsdPreview.tsx 完整复制而来.
//
// 这是节日主页 (festival-home) 的独立 PsdPreview, 跟节日麻将的 PsdPreview 完全隔离:
//   - 组件名 / 类型名都带 FestivalHome 前缀
//   - API 路径走 /api/festival-home/template-layout (后端独立一份)
//
// 维护准则:
//   1. 修改本文件不会影响节日麻将的 PsdPreview, 反之亦然
//   2. 如果通用 bug 要修, 两个文件都得改 — 不要假设它们会自动同步
//   3. 复制时间: 2026-05-19, 来源 commit 见 git log
//
// 复刻动机见 AGENTS.md / 节日主页设计文档 (docs/festival-home-design-doc.png)

import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

interface SlotInfo {
  name: string;
  type: "normal" | "gold";
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TileInfo {
  name: string;
  type: "normal" | "gold";
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectSlotInfo {
  slotName: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectGoldFrameInfo {
  slotName: string;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EffectGroupLayer {
  groupName: string;
  staticUrl: string;
  slots: EffectSlotInfo[];
  goldFrames: EffectGoldFrameInfo[];
}

interface LayoutData {
  mahjongBoard: {
    width: number;
    height: number;
    slots: SlotInfo[];
    tiles: TileInfo[];
  };
  effectBoard: {
    width: number;
    height: number;
    bgUrl: string;
    layers: EffectGroupLayer[];
  } | null;
  images: {
    mahjongBg: string;
  };
}

interface RefineItem {
  original: string;
  cutout: string;
  origFile?: string;
  cutFile?: string;
}

export interface FestivalHomePsdPreviewHandle {
  placeItems: (indices: number[]) => void;
}

interface FestivalHomePsdPreviewProps {
  refineItems: RefineItem[];
  refineItemTypes: ("normal" | "gold")[];
  onSlotAssignmentChange?: (assignments: Map<string, number>) => void;
  onSlotTransformsChange?: (
    scales: Map<string, { sx: number; sy: number }>,
    offsets: Map<string, { dx: number; dy: number }>,
  ) => void;
  onExportPsd?: () => void;
  exportDisabled?: boolean;
}

type HistoryEntry = {
  assignments: Map<string, number>;
  scales: Map<string, { sx: number; sy: number }>;
  offsets: Map<string, { dx: number; dy: number }>;
};

const FestivalHomePsdPreview = forwardRef<FestivalHomePsdPreviewHandle, FestivalHomePsdPreviewProps>(
  (
    {
      refineItems,
      refineItemTypes,
      onSlotAssignmentChange,
      onSlotTransformsChange,
      onExportPsd,
      exportDisabled,
    },
    ref,
  ) => {
    const [layout, setLayout] = useState<LayoutData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [slotAssignments, setSlotAssignments] = useState<Map<string, number>>(
      new Map(),
    );

    /* ── Selection ── */
    const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());

    /* ── Undo / Redo ── */
    const historyRef = useRef<HistoryEntry[]>([
      { assignments: new Map(), scales: new Map(), offsets: new Map() },
    ]);
    const historyIdxRef = useRef(0);

    const cloneEntry = (e: HistoryEntry): HistoryEntry => ({
      assignments: new Map(e.assignments),
      scales: new Map(e.scales),
      offsets: new Map(e.offsets),
    });

    const applyEntry = useCallback(
      (e: HistoryEntry) => {
        const cloned = cloneEntry(e);
        setSlotAssignments(cloned.assignments);
        setSlotScales(cloned.scales);
        setSlotOffsets(cloned.offsets);
        onSlotAssignmentChange?.(cloned.assignments);
      },
      [onSlotAssignmentChange],
    );

    const pushHistory = useCallback(
      (entry: HistoryEntry) => {
        const trimmed = historyRef.current.slice(0, historyIdxRef.current + 1);
        trimmed.push(cloneEntry(entry));
        historyRef.current = trimmed;
        historyIdxRef.current = trimmed.length - 1;
        applyEntry(entry);
      },
      [applyEntry],
    );

    const undo = useCallback(() => {
      if (historyIdxRef.current <= 0) return;
      historyIdxRef.current -= 1;
      applyEntry(historyRef.current[historyIdxRef.current]);
    }, [applyEntry]);

    const redo = useCallback(() => {
      if (historyIdxRef.current >= historyRef.current.length - 1) return;
      historyIdxRef.current += 1;
      applyEntry(historyRef.current[historyIdxRef.current]);
    }, [applyEntry]);

    /* ── Keyboard shortcuts ──
     * 注意: 按住 Shift 时 e.key 会变大写 ("Z"), 所以要用 toLowerCase 兜底,
     * 否则 Ctrl/Cmd + Shift + Z 永远命中不到 redo. */
    useEffect(() => {
      const handler = (e: KeyboardEvent) => {
        const mod = e.ctrlKey || e.metaKey;
        if (!mod) return;
        const key = e.key.toLowerCase();
        if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (key === "y" && !e.shiftKey) {
          e.preventDefault();
          redo();
        }
      };
      window.addEventListener("keydown", handler);
      return () => window.removeEventListener("keydown", handler);
    }, [undo, redo]);

    /* ── Scale + translate offset per slot (与草图调整一致) ── */
    const [slotScales, setSlotScales] = useState<Map<string, { sx: number; sy: number }>>(
      new Map(),
    );
    const [slotOffsets, setSlotOffsets] = useState<Map<string, { dx: number; dy: number }>>(
      new Map(),
    );

    /* 把 transform 持续通过 callback 透出给父组件, 用于 PSD 导出兜住 transform */
    useEffect(() => {
      onSlotTransformsChange?.(slotScales, slotOffsets);
    }, [slotScales, slotOffsets, onSlotTransformsChange]);
    const [resizingSlots, setResizingSlots] = useState<Set<string>>(new Set());
    const resizeStartRef = useRef<{
      startX: number;
      startY: number;
      snapScales: Map<string, { sx: number; sy: number }>;
    } | null>(null);

    /* ── Context menu ── */
    const [ctxMenu, setCtxMenu] = useState<{
      x: number;
      y: number;
      slotName: string;
    } | null>(null);
    const ctxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (!ctxMenu) return;
      const onClick = (e: MouseEvent) => {
        if (ctxRef.current && !ctxRef.current.contains(e.target as Node))
          setCtxMenu(null);
      };
      const onScroll = () => setCtxMenu(null);
      document.addEventListener("mousedown", onClick);
      window.addEventListener("scroll", onScroll, true);
      return () => {
        document.removeEventListener("mousedown", onClick);
        window.removeEventListener("scroll", onScroll, true);
      };
    }, [ctxMenu]);

    /* ── Full-size preview ── */
    const [previewSlot, setPreviewSlot] = useState<string | null>(null);

    const containerRef = useRef<HTMLDivElement>(null);
    const [containerWidth, setContainerWidth] = useState(0);

    /* ── Drag ── */
    const dragSrcSlot = useRef<string | null>(null);
    const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);

    /* ── Fetch layout ── */
    useEffect(() => {
      fetch("/api/festival-home/template-layout")
        .then((r) => {
          if (!r.ok) throw new Error("Failed to load layout");
          return r.json();
        })
        .then((data: LayoutData) => setLayout(data))
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
      if (!containerRef.current) return;
      const ro = new ResizeObserver(([entry]) => {
        setContainerWidth(entry.contentRect.width);
      });
      ro.observe(containerRef.current);
      return () => ro.disconnect();
    }, [layout]);

    /* ── Auto-assign on initial load ── */
    /* No auto-assign: items are placed only via explicit "放置" button */

    /* ── Place items (imperative) ── */
    useImperativeHandle(
      ref,
      () => ({
        placeItems: (indices: number[]) => {
          if (!layout) return;
          const newMap = new Map(slotAssignments);
          const assignedIndices = new Set(newMap.values());

          const emptyNormal = layout.mahjongBoard.slots
            .filter((s) => s.type === "normal" && !newMap.has(s.name))
            .map((s) => s.name);
          const emptyGold = layout.mahjongBoard.slots
            .filter((s) => s.type === "gold" && !newMap.has(s.name))
            .map((s) => s.name);

          let nIdx = 0;
          let gIdx = 0;
          for (const idx of indices) {
            if (assignedIndices.has(idx)) continue;
            const isGold = refineItemTypes[idx] === "gold";
            if (isGold && gIdx < emptyGold.length) {
              newMap.set(emptyGold[gIdx++], idx);
            } else if (!isGold && nIdx < emptyNormal.length) {
              newMap.set(emptyNormal[nIdx++], idx);
            }
          }
          pushHistory({ assignments: newMap, scales: slotScales, offsets: slotOffsets });
        },
      }),
      [layout, slotAssignments, slotScales, slotOffsets, refineItemTypes, pushHistory],
    );

    /* ── Drag handlers ── */
    const handleDragStart = useCallback(
      (slotName: string) => {
        if (!slotAssignments.has(slotName)) return;
        dragSrcSlot.current = slotName;
      },
      [slotAssignments],
    );

    const handleDragOver = useCallback(
      (e: React.DragEvent, slotName: string) => {
        e.preventDefault();
        setDragOverSlot(slotName);
      },
      [],
    );

    const handleDragLeave = useCallback(() => {
      setDragOverSlot(null);
    }, []);

    const handleDrop = useCallback(
      (targetSlot: string) => {
        setDragOverSlot(null);
        const srcSlot = dragSrcSlot.current;
        dragSrcSlot.current = null;
        if (!srcSlot || srcSlot === targetSlot) return;

        const next = new Map(slotAssignments);
        const srcIdx = slotAssignments.get(srcSlot);
        const tgtIdx = slotAssignments.get(targetSlot);
        if (srcIdx !== undefined && tgtIdx !== undefined) {
          next.set(srcSlot, tgtIdx);
          next.set(targetSlot, srcIdx);
        } else if (srcIdx !== undefined) {
          next.delete(srcSlot);
          next.set(targetSlot, srcIdx);
        }

        // scales / offsets 是按 slot name 存的, 但用户感知它们应该"跟着图标走"
        // 拖到空槽 → 把 src 的 transform 搬过去, src 清空
        // 互换两槽 → 同步交换 transform
        const swapInMap = <V,>(m: Map<string, V>): Map<string, V> => {
          const out = new Map(m);
          const a = m.get(srcSlot);
          const b = m.get(targetSlot);
          if (srcIdx !== undefined && tgtIdx !== undefined) {
            if (a !== undefined) out.set(targetSlot, a); else out.delete(targetSlot);
            if (b !== undefined) out.set(srcSlot, b); else out.delete(srcSlot);
          } else if (srcIdx !== undefined) {
            if (a !== undefined) out.set(targetSlot, a); else out.delete(targetSlot);
            out.delete(srcSlot);
          }
          return out;
        };
        const nextScales = swapInMap(slotScales);
        const nextOffsets = swapInMap(slotOffsets);

        pushHistory({ assignments: next, scales: nextScales, offsets: nextOffsets });
      },
      [slotAssignments, slotScales, slotOffsets, pushHistory],
    );

    /* ── Slot click handlers ── */
    const lastClickTime = useRef<Map<string, number>>(new Map());

    const handleSlotClick = useCallback(
      (slotName: string) => {
        if (resizingSlots.size > 0) return;
        const now = Date.now();
        const last = lastClickTime.current.get(slotName) || 0;
        lastClickTime.current.set(slotName, now);

        if (now - last < 350) {
          // double click → preview
          const idx = slotAssignments.get(slotName);
          if (idx !== undefined && idx < refineItems.length) {
            setPreviewSlot(slotName);
          }
          return;
        }

        // single click → toggle selection
        setSelectedSlots((prev) => {
          const next = new Set(prev);
          if (next.has(slotName)) next.delete(slotName);
          else next.add(slotName);
          return next;
        });
      },
      [slotAssignments, refineItems, resizingSlots],
    );

    const handleSlotContextMenu = useCallback(
      (e: React.MouseEvent, slotName: string) => {
        e.preventDefault();
        const idx = slotAssignments.get(slotName);
        if (idx === undefined) return;
        setCtxMenu({ x: e.clientX, y: e.clientY, slotName });
      },
      [slotAssignments],
    );

    /* ── Delete selected slots ── */
    const deleteSelected = useCallback(() => {
      if (selectedSlots.size === 0) return;
      const next = new Map(slotAssignments);
      const nextScales = new Map(slotScales);
      const nextOffsets = new Map(slotOffsets);
      selectedSlots.forEach((s) => {
        next.delete(s);
        nextScales.delete(s);
        nextOffsets.delete(s);
      });
      setSelectedSlots(new Set());
      pushHistory({ assignments: next, scales: nextScales, offsets: nextOffsets });
    }, [selectedSlots, slotAssignments, slotScales, slotOffsets, pushHistory]);

    /* ── Resize handlers (Shift = proportional, free otherwise) ── */
    const preResizeScalesRef = useRef<Map<string, { sx: number; sy: number }>>(new Map());
    const preResizeOffsetsRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());

    const handleResizeMouseDown = useCallback(
      (e: React.MouseEvent, slotName: string) => {
        if (resizingSlots.size === 0) return;
        e.stopPropagation();
        e.preventDefault();
        const snapScales = new Map<string, { sx: number; sy: number }>();
        resizingSlots.forEach((s) => {
          snapScales.set(s, slotScales.get(s) ?? { sx: 1, sy: 1 });
        });
        resizeStartRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          snapScales,
        };

        const clamp = (v: number) => Math.max(0.2, Math.min(2.5, v));
        const onMove = (me: MouseEvent) => {
          const snap = resizeStartRef.current;
          if (!snap) return;
          const dx = (me.clientX - snap.startX) / 60;
          const dy = (me.clientY - snap.startY) / 60;
          setSlotScales((prev) => {
            const next = new Map(prev);
            snap.snapScales.forEach((base, s) => {
              if (me.shiftKey) {
                const d = (dx + dy) / 2;
                next.set(s, { sx: clamp(base.sx + d), sy: clamp(base.sy + d) });
              } else {
                next.set(s, { sx: clamp(base.sx + dx), sy: clamp(base.sy + dy) });
              }
            });
            return next;
          });
        };
        const onUp = () => {
          resizeStartRef.current = null;
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      },
      [resizingSlots, slotScales],
    );

    const confirmResize = useCallback(() => {
      // 只在 transform 真的变了的时候压历史栈, 避免空确认产生无意义记录
      let changed = false;
      preResizeScalesRef.current.forEach((origSc, s) => {
        const cur = slotScales.get(s) ?? { sx: 1, sy: 1 };
        if (cur.sx !== origSc.sx || cur.sy !== origSc.sy) changed = true;
      });
      if (!changed) {
        preResizeOffsetsRef.current.forEach((origOff, s) => {
          const cur = slotOffsets.get(s) ?? { dx: 0, dy: 0 };
          if (cur.dx !== origOff.dx || cur.dy !== origOff.dy) changed = true;
        });
      }
      if (changed) {
        pushHistory({
          assignments: slotAssignments,
          scales: slotScales,
          offsets: slotOffsets,
        });
      }
      preResizeScalesRef.current = new Map();
      preResizeOffsetsRef.current = new Map();
      setResizingSlots(new Set());
    }, [slotAssignments, slotScales, slotOffsets, pushHistory]);

    const cancelResize = useCallback(() => {
      // 先把 snapshot 抓到本地变量, 再清空 ref. 否则 setState 更新器是惰性执行,
      // 等它跑的时候 ref 已经被下面那行清空, forEach 遍历空 Map → 啥都没还原.
      const scaleSnap = preResizeScalesRef.current;
      const offsetSnap = preResizeOffsetsRef.current;
      preResizeScalesRef.current = new Map();
      preResizeOffsetsRef.current = new Map();
      setSlotScales((prev) => {
        const next = new Map(prev);
        scaleSnap.forEach((origSc, s) => {
          if (origSc.sx === 1 && origSc.sy === 1) next.delete(s);
          else next.set(s, origSc);
        });
        return next;
      });
      setSlotOffsets((prev) => {
        const next = new Map(prev);
        offsetSnap.forEach((origOff, s) => {
          if (origOff.dx === 0 && origOff.dy === 0) next.delete(s);
          else next.set(s, origOff);
        });
        return next;
      });
      setResizingSlots(new Set());
    }, []);

    useEffect(() => {
      if (resizingSlots.size === 0) return;
      const handler = (e: KeyboardEvent) => {
        if (e.key === "Enter") {
          e.preventDefault();
          confirmResize();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          cancelResize();
        }
      };
      window.addEventListener("keydown", handler);
      return () => window.removeEventListener("keydown", handler);
    }, [resizingSlots, confirmResize, cancelResize]);

    const getIconForSlot = useCallback(
      (slotName: string): string | null => {
        const idx = slotAssignments.get(slotName);
        if (idx === undefined || idx >= refineItems.length) return null;
        return refineItems[idx].cutout;
      },
      [slotAssignments, refineItems],
    );

    const [exportingPng, setExportingPng] = useState(false);

    /**
     * 在 canvas 上模拟 CSS 渲染:
     *   <img class="absolute inset-0 h-full w-full object-contain"
     *        style="transform: translate(dx%, dy%) scale(sx, sy)">
     * 1. object-contain: icon 按宽高比 fit 到 slot 矩形
     * 2. transform: translate 用 icon 自身宽高的百分比, scale 默认中心原点
     * 3. clip = true 时, 在 slot 矩形外的部分被裁掉 (相当于 overflow:hidden)
     */
    const drawIconWithTransform = (
      ctx: CanvasRenderingContext2D,
      icon: HTMLImageElement,
      x: number,
      y: number,
      w: number,
      h: number,
      sc: { sx: number; sy: number },
      off: { dx: number; dy: number },
      clip: boolean,
    ) => {
      const iw = icon.naturalWidth || w;
      const ih = icon.naturalHeight || h;
      const slotRatio = w / h;
      const iconRatio = iw / ih;
      let fitW: number, fitH: number;
      if (iconRatio > slotRatio) {
        fitW = w;
        fitH = w / iconRatio;
      } else {
        fitH = h;
        fitW = h * iconRatio;
      }
      ctx.save();
      if (clip) {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
      }
      const cx = x + w / 2 + (off.dx / 100) * fitW;
      const cy = y + h / 2 + (off.dy / 100) * fitH;
      ctx.translate(cx, cy);
      ctx.scale(sc.sx, sc.sy);
      ctx.drawImage(icon, -fitW / 2, -fitH / 2, fitW, fitH);
      ctx.restore();
    };

    const handleExportPng = useCallback(async () => {
      if (!layout || exportingPng) return;
      setExportingPng(true);
      try {
        const { mahjongBoard, effectBoard } = layout;
        const gap = 40;
        const totalW =
          (effectBoard ? effectBoard.width + gap : 0) + mahjongBoard.width;
        const totalH = Math.max(
          mahjongBoard.height,
          effectBoard ? effectBoard.height : 0,
        );

        const canvas = document.createElement("canvas");
        canvas.width = totalW;
        canvas.height = totalH;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#1a4e3d";
        ctx.fillRect(0, 0, totalW, totalH);

        const loadImg = (src: string): Promise<HTMLImageElement> =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          });

        let mbOffsetX = 0;

        if (effectBoard) {
          if (effectBoard.bgUrl) {
            try {
              const bg = await loadImg(effectBoard.bgUrl);
              ctx.drawImage(bg, 0, 0, effectBoard.width, effectBoard.height);
            } catch { /* skip */ }
          }
          for (const layer of effectBoard.layers) {
            if (layer.staticUrl) {
              try {
                const sImg = await loadImg(layer.staticUrl);
                ctx.drawImage(sImg, 0, 0, effectBoard.width, effectBoard.height);
              } catch { /* skip */ }
            }
            if (layer.goldFrames) {
              for (const gf of layer.goldFrames) {
                try {
                  const fImg = await loadImg(gf.url);
                  ctx.drawImage(fImg, gf.x, gf.y, gf.w, gf.h);
                } catch { /* skip */ }
              }
            }
            for (const es of layer.slots) {
              const iconUrl = getIconForSlot(es.slotName);
              if (!iconUrl) continue;
              const sc = slotScales.get(es.slotName) ?? { sx: 1, sy: 1 };
              const off = slotOffsets.get(es.slotName) ?? { dx: 0, dy: 0 };
              try {
                const icon = await loadImg(iconUrl);
                drawIconWithTransform(ctx, icon, es.x, es.y, es.w, es.h, sc, off, true);
              } catch { /* skip */ }
            }
          }
          mbOffsetX = effectBoard.width + gap;
        }

        try {
          const mbBg = await loadImg(layout.images.mahjongBg);
          ctx.drawImage(mbBg, mbOffsetX, 0, mahjongBoard.width, mahjongBoard.height);
        } catch { /* skip */ }

        for (const slot of mahjongBoard.slots) {
          const assignedIdx = slotAssignments.get(slot.name);
          if (assignedIdx === undefined || assignedIdx >= refineItems.length) continue;
          const sc = slotScales.get(slot.name) ?? { sx: 1, sy: 1 };
          const off = slotOffsets.get(slot.name) ?? { dx: 0, dy: 0 };
          try {
            const icon = await loadImg(refineItems[assignedIdx].cutout);
            drawIconWithTransform(ctx, icon, mbOffsetX + slot.x, slot.y, slot.w, slot.h, sc, off, true);
          } catch { /* skip */ }
        }

        canvas.toBlob((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "PSD预览.png";
          a.click();
          URL.revokeObjectURL(url);
        }, "image/png");
      } finally {
        setExportingPng(false);
      }
    }, [layout, exportingPng, slotAssignments, slotScales, slotOffsets, refineItems, getIconForSlot]);

    if (loading) {
      return (
        <div className="text-sm text-slate-400">加载PSD模板布局...</div>
      );
    }

    if (error || !layout) {
      return (
        <div className="text-sm text-red-400">
          布局加载失败: {error || "未知错误"}
        </div>
      );
    }

    const { mahjongBoard, effectBoard } = layout;

    const gapPx = 16;
    const padPx = 32;
    const availableWidth = containerWidth - padPx - (effectBoard ? gapPx : 0);
    const totalNativeWidth =
      mahjongBoard.width + (effectBoard ? effectBoard.width : 0);
    const scale =
      availableWidth > 0 ? availableWidth / totalNativeWidth : 0.3;

    const mbDisplayW = Math.round(mahjongBoard.width * scale);
    const mbDisplayH = Math.round(mahjongBoard.height * scale);
    const ebDisplayW = effectBoard
      ? Math.round(effectBoard.width * scale)
      : 0;
    const ebDisplayH = effectBoard
      ? Math.round(effectBoard.height * scale)
      : 0;

    const selectedCount = Array.from(selectedSlots).filter((s) =>
      slotAssignments.has(s),
    ).length;

    const previewIdx =
      previewSlot !== null ? slotAssignments.get(previewSlot) : undefined;
    const previewItem =
      previewIdx !== undefined && previewIdx < refineItems.length
        ? refineItems[previewIdx]
        : null;

    return (
      <div ref={containerRef} className="w-full">
        {containerWidth > 0 && (
          <div data-skin-zone="psd-frame" className="overflow-hidden rounded-[20px] bg-slate-100 p-4 dark:bg-slate-700/50">
            <div className="flex items-center justify-center gap-4">
              {/* 效果图 artboard (z-layered) */}
              {effectBoard && (
                <div
                  className="relative flex-shrink-0 overflow-hidden rounded-lg"
                  style={{
                    width: ebDisplayW,
                    height: ebDisplayH,
                    ...(effectBoard.bgUrl
                      ? {
                          backgroundImage: `url(${effectBoard.bgUrl})`,
                          backgroundSize: "100% 100%",
                        }
                      : { backgroundColor: "#1a4e3d" }),
                  }}
                >
                  {effectBoard.layers.map((layer, layerIdx) => (
                    <Fragment key={layer.groupName}>
                      {layer.staticUrl && (
                        <img
                          src={layer.staticUrl}
                          className="pointer-events-none absolute inset-0 h-full w-full"
                          style={{ zIndex: layerIdx * 3 + 1 }}
                          alt=""
                          draggable={false}
                        />
                      )}
                      {layer.goldFrames?.map((gf, i) => (
                        <img
                          key={`gf-${gf.slotName}-${i}`}
                          src={gf.url}
                          alt=""
                          className="pointer-events-none absolute"
                          draggable={false}
                          style={{
                            zIndex: layerIdx * 3 + 2,
                            left: gf.x * scale,
                            top: gf.y * scale,
                            width: gf.w * scale,
                            height: gf.h * scale,
                          }}
                        />
                      ))}
                      {layer.slots.map((es, i) => {
                        const iconUrl = getIconForSlot(es.slotName);
                        if (!iconUrl) return null;
                        const sc = slotScales.get(es.slotName) ?? { sx: 1, sy: 1 };
                        const off = slotOffsets.get(es.slotName) ?? { dx: 0, dy: 0 };
                        return (
                          <div
                            key={`${es.slotName}-${i}`}
                            className="pointer-events-none absolute overflow-hidden"
                            style={{
                              zIndex: layerIdx * 3 + 3,
                              left: es.x * scale,
                              top: es.y * scale,
                              width: es.w * scale,
                              height: es.h * scale,
                            }}
                          >
                            <img
                              src={iconUrl}
                              alt={es.slotName}
                              className="absolute inset-0 h-full w-full object-contain"
                              draggable={false}
                              style={{ transform: `translate(${off.dx}%, ${off.dy}%) scale(${sc.sx}, ${sc.sy})` }}
                            />
                          </div>
                        );
                      })}
                    </Fragment>
                  ))}
                </div>
              )}

              {/* 麻将块 artboard (interactive) */}
              <div
                className="relative flex-shrink-0 overflow-hidden rounded-lg"
                style={{
                  width: mbDisplayW,
                  height: mbDisplayH,
                  backgroundImage: `url(${layout.images.mahjongBg})`,
                  backgroundSize: "100% 100%",
                }}
              >
                {mahjongBoard.slots.map((slot) => {
                  const assignedIdx = slotAssignments.get(slot.name);
                  const hasIcon =
                    assignedIdx !== undefined &&
                    assignedIdx < refineItems.length;
                  const isDragTarget = dragOverSlot === slot.name;
                  const isSelected = selectedSlots.has(slot.name);
                  const isResizing = resizingSlots.has(slot.name);
                  const sc = slotScales.get(slot.name) ?? { sx: 1, sy: 1 };
                  const off = slotOffsets.get(slot.name) ?? { dx: 0, dy: 0 };
                  const iconTransform = `translate(${off.dx}%, ${off.dy}%) scale(${sc.sx}, ${sc.sy})`;

                  return (
                    <div
                      key={slot.name}
                      className={`absolute rounded-md transition-all ${hasIcon ? "cursor-pointer hover:brightness-110" : ""} ${
                        isDragTarget
                          ? "ring-1 ring-blue-400 ring-offset-1"
                          : ""
                      } ${isSelected && hasIcon && !isResizing ? "border border-blue-400" : ""} ${isResizing && hasIcon ? "cursor-move" : ""}`}
                      style={{
                        left: slot.x * scale,
                        top: slot.y * scale,
                        width: slot.w * scale,
                        height: slot.h * scale,
                      }}
                      draggable={hasIcon && resizingSlots.size === 0}
                      onClick={() => handleSlotClick(slot.name)}
                      onContextMenu={(e) =>
                        handleSlotContextMenu(e, slot.name)
                      }
                      onDragStart={() => handleDragStart(slot.name)}
                      onDragOver={(e) => handleDragOver(e, slot.name)}
                      onDragLeave={handleDragLeave}
                      onDrop={() => handleDrop(slot.name)}
                      onMouseDown={(e) => {
                        if (!isResizing || !hasIcon) return;
                        if ((e.target as HTMLElement).dataset.resizeHandle) return;
                        e.stopPropagation();
                        e.preventDefault();
                        const startX = e.clientX, startY = e.clientY;
                        const cw = (e.currentTarget as HTMLElement).offsetWidth;
                        const ch = (e.currentTarget as HTMLElement).offsetHeight;
                        const snapOff = new Map<string, { dx: number; dy: number }>();
                        resizingSlots.forEach((s) => {
                          snapOff.set(s, slotOffsets.get(s) ?? { dx: 0, dy: 0 });
                        });
                        const clampOff = (v: number) => Math.max(-40, Math.min(40, v));
                        const onMove = (ev: MouseEvent) => {
                          const pxDx = ev.clientX - startX;
                          const pxDy = ev.clientY - startY;
                          const pctDx = cw > 0 ? (pxDx / cw) * 100 : 0;
                          const pctDy = ch > 0 ? (pxDy / ch) * 100 : 0;
                          setSlotOffsets((p) => {
                            const next = new Map(p);
                            snapOff.forEach((base, s) => {
                              next.set(s, { dx: clampOff(base.dx + pctDx), dy: clampOff(base.dy + pctDy) });
                            });
                            return next;
                          });
                        };
                        const onUp = () => {
                          window.removeEventListener("mousemove", onMove);
                          window.removeEventListener("mouseup", onUp);
                        };
                        window.addEventListener("mousemove", onMove);
                        window.addEventListener("mouseup", onUp);
                      }}
                      title={slot.name}
                    >
                      {/* icon clip layer: 只裁图标本体, 不影响虚线/圆点/勾对勾.
                          外层 100% 保留 overflow-hidden 用于裁切 transform 推出 slot 的部分.
                          内层 inset 6% 直接对应"草图调整"里 p-[6%] 的对称留白 —— 那边外面还套了
                          一层不对称 inset (1/1/9/9) 用于在"含阴影的麻将块图"上找白区, 而这里 PSD
                          slot 几何就已经是白色区域本身, 所以只需要复用对称留白这一步.
                          视觉效果: icon 占白色麻将块约 88%×88%, 与草图调整对齐. */}
                      {hasIcon && (
                        <div className="absolute inset-0 overflow-hidden rounded-md">
                          <div className="absolute inset-[6%]">
                            <img
                              src={refineItems[assignedIdx].cutout}
                              alt={slot.name}
                              className="h-full w-full object-contain pointer-events-none"
                              draggable={false}
                              style={{ transform: iconTransform }}
                            />
                          </div>
                        </div>
                      )}
                      {isResizing && hasIcon && (
                        <>
                          <div
                            className="absolute inset-0 z-20 rounded border-2 border-dashed border-blue-400 pointer-events-none"
                            style={{ transform: iconTransform }}
                          />
                          <div
                            data-resize-handle="1"
                            className="absolute bottom-0 right-0 z-30 h-3 w-3 translate-x-1/2 translate-y-1/2 cursor-nwse-resize rounded-full bg-blue-500 shadow ring-2 ring-white"
                            onMouseDown={(e) => handleResizeMouseDown(e, slot.name)}
                          />
                          <div className="absolute -top-5 left-0 z-30 rounded bg-black/70 px-1.5 py-0.5 text-[9px] text-white">
                            {Math.round(sc.sx * 100)}%{sc.sx !== sc.sy ? ` × ${Math.round(sc.sy * 100)}%` : ""}
                          </div>
                        </>
                      )}
                      {isSelected && hasIcon && (
                        <span className="absolute right-0.5 top-0.5 z-30 flex h-3 w-3 items-center justify-center rounded-sm bg-blue-500">
                          <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Resize toolbar */}
            {resizingSlots.size > 0 && (
              <div className="mt-2 flex items-center justify-end gap-2 px-1">
                <span className="mr-auto text-[10px] text-slate-400">拖动图标平移 · 拖拽角点缩放 · Shift 等比</span>
                <button type="button" className="rounded-md bg-slate-400/60 px-3 py-1 text-[11px] font-medium text-white/80 transition hover:bg-slate-400/80"
                  onClick={cancelResize}>
                  取消
                </button>
                <button type="button" className="rounded-md bg-blue-500 px-3 py-1 text-[11px] font-medium text-white shadow transition hover:bg-blue-600"
                  onClick={confirmResize}>
                  确认
                </button>
              </div>
            )}

            {/* Bottom bar */}
            <div className="mt-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">
                  已选 {selectedCount}
                </span>
                <button
                  type="button"
                  onClick={deleteSelected}
                  disabled={selectedCount === 0}
                  className="text-xs text-red-400 hover:text-red-600 disabled:opacity-30"
                >
                  删除选中
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const allSlots = mahjongBoard.slots
                      .filter((s) => slotAssignments.has(s.name))
                      .map((s) => s.name);
                    const allSelected = allSlots.every((s) =>
                      selectedSlots.has(s),
                    );
                    setSelectedSlots(
                      allSelected ? new Set() : new Set(allSlots),
                    );
                  }}
                  className="text-xs font-medium text-blue-500 hover:text-blue-400 dark:text-blue-400 dark:hover:text-blue-300"
                >
                  {selectedCount > 0 &&
                  selectedCount ===
                    Array.from(slotAssignments.keys()).length
                    ? "取消全选"
                    : "全选"}
                </button>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleExportPng}
                  disabled={exportingPng}
                  className="rounded-lg border border-blue-400 bg-transparent px-3 py-1.5 text-xs font-medium text-blue-500 transition hover:bg-blue-50 disabled:opacity-40 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-900/20"
                >
                  {exportingPng ? "导出中..." : "导出PNG"}
                </button>
                {onExportPsd && (
                  <button
                    type="button"
                    data-skin-btn="primary-medium"
                    data-skin-state={exportDisabled ? "disabled" : "default"}
                    onClick={onExportPsd}
                    disabled={exportDisabled}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-blue-700 disabled:opacity-40"
                  >
                    导出为PSD
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Context menu */}
        {ctxMenu &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              ref={ctxRef}
              className="fixed z-[9999] min-w-[140px] overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 py-1.5 shadow-xl backdrop-blur-lg dark:border-slate-600 dark:bg-slate-800/95"
              style={{ left: ctxMenu.x, top: ctxMenu.y }}
            >
              <button
                type="button"
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                onClick={() => {
                  const targets = new Set<string>();
                  const snapBefore = new Map<string, { sx: number; sy: number }>();
                  const snapOffBefore = new Map<string, { dx: number; dy: number }>();
                  if (selectedSlots.has(ctxMenu.slotName) && selectedSlots.size > 0) {
                    selectedSlots.forEach((s) => {
                      if (slotAssignments.has(s)) {
                        targets.add(s);
                        snapBefore.set(s, slotScales.get(s) ?? { sx: 1, sy: 1 });
                        snapOffBefore.set(s, slotOffsets.get(s) ?? { dx: 0, dy: 0 });
                      }
                    });
                  } else {
                    targets.add(ctxMenu.slotName);
                    snapBefore.set(ctxMenu.slotName, slotScales.get(ctxMenu.slotName) ?? { sx: 1, sy: 1 });
                    snapOffBefore.set(ctxMenu.slotName, slotOffsets.get(ctxMenu.slotName) ?? { dx: 0, dy: 0 });
                    setSelectedSlots(new Set([ctxMenu.slotName]));
                  }
                  preResizeScalesRef.current = snapBefore;
                  preResizeOffsetsRef.current = snapOffBefore;
                  setResizingSlots(targets);
                  setCtxMenu(null);
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
                调整
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                onClick={() => {
                  const idx = slotAssignments.get(ctxMenu.slotName);
                  if (idx !== undefined && idx < refineItems.length) {
                    const a = document.createElement("a");
                    a.href = refineItems[idx].cutout;
                    a.download =
                      refineItems[idx].cutFile ||
                      `cutout-${ctxMenu.slotName}.png`;
                    a.click();
                  }
                  setCtxMenu(null);
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                下载抠图
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs text-red-500 transition hover:bg-slate-100 dark:text-red-400 dark:hover:bg-slate-700"
                onClick={() => {
                  const next = new Map(slotAssignments);
                  const nextScales = new Map(slotScales);
                  const nextOffsets = new Map(slotOffsets);
                  next.delete(ctxMenu.slotName);
                  nextScales.delete(ctxMenu.slotName);
                  nextOffsets.delete(ctxMenu.slotName);
                  pushHistory({ assignments: next, scales: nextScales, offsets: nextOffsets });
                  setCtxMenu(null);
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                </svg>
                删除
              </button>
            </div>,
            document.body,
          )}

        {/* Full-size preview */}
        {previewSlot !== null &&
          previewItem &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80"
              onClick={() => setPreviewSlot(null)}
            >
              <button
                type="button"
                onClick={() => setPreviewSlot(null)}
                className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20"
              >
                ✕
              </button>
              <img
                src={previewItem.original}
                alt="预览"
                className="max-h-[90vh] max-w-[90vw] object-contain"
              />
            </div>,
            document.body,
          )}
      </div>
    );
  },
);

FestivalHomePsdPreview.displayName = "FestivalHomePsdPreview";
export default FestivalHomePsdPreview;
