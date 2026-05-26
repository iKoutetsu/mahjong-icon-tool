"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiKeySetting } from "@/components/ApiKeySetting";
import WorkflowPanel from "@/components/WorkflowPanel";
import FestivalHomePanel from "@/components/FestivalHomePanel";

const MODULES = [
  { id: "special", name: "节日主页" },
  { id: "festival", name: "节日麻将" },
  { id: "theme", name: "节日头像" },
] as const;

const DEFAULT_MODULE_IDX = MODULES.findIndex((m) => m.id === "festival");

export default function Home() {
  // Light mode is the only theme we ship; dark-mode toggle UI was removed.
  // Keep the state for legacy CSS variables (.dark in globals.css) but default to false
  // so first-time visitors (no localStorage) get light theme instead of dark.
  const [dark, setDark] = useState(false);
  const [davinciLoggedIn, setDavinciLoggedIn] = useState(false);
  const [activeIdx, setActiveIdx] = useState(DEFAULT_MODULE_IDX);
  const [hoveringActive, setHoveringActive] = useState(false);
  const [pulseGlow, setPulseGlow] = useState(false);

  const wheelLock = useRef(false);
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const dm = localStorage.getItem("dark-mode");
    if (dm === "true") setDark(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("dark-mode", String(dark));
  }, [dark]);

  const switchTo = useCallback((idx: number) => {
    setActiveIdx((prev) => {
      if (idx < 0 || idx >= MODULES.length || idx === prev) return prev;
      setPulseGlow(true);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = setTimeout(() => setPulseGlow(false), 380);
      return idx;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const el = tabsWrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (wheelLock.current) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 15) return;
      wheelLock.current = true;
      setActiveIdx((prev) => {
        const next = delta > 0 ? prev + 1 : prev - 1;
        if (next < 0 || next >= MODULES.length) return prev;
        return next;
      });
      setTimeout(() => { wheelLock.current = false; }, 500);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="flex h-screen flex-col bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.10),_transparent_32%),linear-gradient(180deg,_#f0f4f8_0%,_#e8edf4_100%)] dark:bg-[radial-gradient(circle_at_top,_rgba(30,58,138,0.3),_transparent_32%),linear-gradient(180deg,_#0f172a_0%,_#1e293b_100%)]">

      {/* ── Top Navigation Bar ── */}
      <header
        className="sticky top-0 z-50 h-[56px] bg-[length:calc(100%+10px)_100%] bg-center bg-no-repeat shadow-[0_2px_10px_rgba(42,19,8,0.24)]"
        style={{ backgroundImage: "url('/topbar-bg.png')" }}
      >
        <div className="mx-auto flex h-full max-w-[860px] items-center justify-between px-5">
          <div className="flex items-center gap-2.5">
            <div
              className="relative h-[46px] w-[46px] shrink-0 -translate-y-[1px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
              aria-label="Vita Mahjong"
            >
              <img
                src="/logo.png"
                alt="Vita Mahjong"
                className="absolute left-1/2 top-1/2 h-[88%] w-[88%] -translate-x-1/2 -translate-y-1/2 rounded-full object-cover"
              />
              <img
                src="/logo-frame.png"
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full"
              />
            </div>
            <span className="text-[14px] font-bold tracking-wide text-[#fff5da] drop-shadow-[0_1px_2px_rgba(44,19,6,0.95)]">Vita Mahjong</span>
          </div>

          <div
            ref={tabsWrapRef}
            className="relative h-[46px] w-[396px] bg-[length:100%_100%] bg-center bg-no-repeat"
            style={{ backgroundImage: "url('/topbar-tabs-frame.png')" }}
          >
            {/* inner 区域贴合木条主体（素材主体在原图 8/94 ~ 84/94，对应渲染高的 4..41） */}
            <div className="absolute left-[18px] right-[18px] top-[4px] h-[37px]">
              {/* 中段橙色光晕：椭圆 radial-gradient，水平比胶囊窄（不透出胶囊两端），垂直略大于胶囊（透出上下） */}
              <div
                className="pointer-events-none absolute -inset-y-[3px] transition-[transform,opacity] duration-300 ease-out"
                style={{
                  width: `calc(100% / ${MODULES.length})`,
                  transform: `translateX(${activeIdx * 100}%)`,
                  background:
                    "radial-gradient(ellipse 40% 100% at 50% 50%, rgba(255,138,40,0.85) 0%, rgba(255,138,40,0.55) 40%, rgba(255,138,40,0) 78%)",
                  filter: "blur(2px)",
                  opacity: hoveringActive || pulseGlow ? 1 : 0,
                }}
              />
              <div
                className="pointer-events-none absolute inset-y-0 bg-[length:100%_100%] bg-center bg-no-repeat transition-[transform,filter] duration-300 ease-out"
                style={{
                  width: `calc(100% / ${MODULES.length})`,
                  backgroundImage: "url('/topbar-tab-active.png')",
                  transform: `translateX(${activeIdx * 100}%)`,
                  filter: hoveringActive ? "brightness(1.08)" : undefined,
                }}
              />
              <div className="relative flex h-full">
                {MODULES.map((m, i) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => switchTo(i)}
                    onMouseEnter={() => { if (i === activeIdx) setHoveringActive(true); }}
                    onMouseLeave={() => { if (i === activeIdx) setHoveringActive(false); }}
                    className={`relative z-10 flex flex-1 items-center justify-center text-[13px] font-medium leading-none tracking-wide transition-colors duration-200 drop-shadow-[0_1px_1px_rgba(44,19,6,0.85)] ${
                      i === activeIdx
                        ? "text-[#fff2cb]"
                        : "text-[#f2d8a4]/85 hover:text-[#fff2cb]"
                    }`}
                  >
                    <span className="-translate-y-[1px]">{m.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center">
            <ApiKeySetting onStatusChange={setDavinciLoggedIn} />
          </div>
        </div>
      </header>

      {/* ── Main Content — horizontal slide carousel ──
          - 让 <main> 自身成为滚动容器: 横向 hidden 防止木轮播溢出, 纵向 auto 让内容超长时滚动
          - 整页 (html/body) 不再滚动, 因此木色滚动条只出现在 header 下方, 不再压到顶栏木块 */}
      <main
        className="relative z-0 flex-1 overflow-y-auto overflow-x-hidden bg-cover bg-center bg-no-repeat bg-fixed"
        style={{ backgroundImage: "url('/bg.jpg')" }}
      >
        <div
          className="flex will-change-transform"
          style={{
            width: `${MODULES.length * 100}%`,
            transform: `translateX(-${(activeIdx * 100) / MODULES.length}%)`,
            transition: "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {MODULES.map((m) => (
            <div key={m.id} style={{ flex: `0 0 ${100 / MODULES.length}%` }}>
              <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                {m.id === "festival" ? (
                  <WorkflowPanel moduleId={m.id} moduleName={m.name} davinciLoggedIn={davinciLoggedIn} />
                ) : m.id === "special" ? (
                  /* 节日主页 — 完整复刻节日麻将工作流, 命名空间已隔离 (storage / IDB / API 各自独立).
                     业务暂时保留麻将牌组逻辑, 后续按节日主页设计文档逐步替换为 6 区域装饰业务. */
                  <FestivalHomePanel moduleName={m.name} davinciLoggedIn={davinciLoggedIn} />
                ) : (
                  /* 节日头像 (theme) 是另一条独立链路, 暂未上线. */
                  <div className="flex min-h-[60vh] items-center justify-center">
                    <p className="text-lg font-semibold text-ink dark:text-slate-200">
                      正在施工中...
                    </p>
                  </div>
                )}
              </div>
            </div>
          ))}
                    </div>
      </main>
    </div>
  );
}
