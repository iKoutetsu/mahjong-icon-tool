"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiKeySetting } from "@/components/ApiKeySetting";
import WorkflowPanel from "@/components/WorkflowPanel";

const MODULES = [
  { id: "festival", name: "节日麻将" },
  { id: "special", name: "特殊麻将" },
  { id: "theme", name: "主题麻将" },
] as const;

const DOT_GAP = 20;
const DOT_R = 6;

export default function Home() {
  const [dark, setDark] = useState(true);
  const [davinciLoggedIn, setDavinciLoggedIn] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const prevIdxRef = useRef(0);
  const [dotX, setDotX] = useState(0);
  const [dotW, setDotW] = useState(DOT_R);
  const [dotPhase, setDotPhase] = useState<"idle" | "stretch" | "settle">("idle");

  const wheelLock = useRef(false);
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const dm = localStorage.getItem("dark-mode");
    if (dm === "false") setDark(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("dark-mode", String(dark));
  }, [dark]);

  /* ── dot animation ── */
  useEffect(() => {
    const prev = prevIdxRef.current;
    const cur = activeIdx;
    prevIdxRef.current = cur;

    const from = prev * DOT_GAP;
    const to = cur * DOT_GAP;
    const dist = Math.abs(to - from);

    if (dist === 0) {
      setDotX(to);
      setDotW(DOT_R);
      setDotPhase("idle");
      return;
    }

    setDotPhase("stretch");
    setDotX(Math.min(from, to));
    setDotW(dist + DOT_R);

    const t1 = setTimeout(() => {
      setDotPhase("settle");
      setDotX(to);
      setDotW(DOT_R);
    }, 200);

    const t2 = setTimeout(() => setDotPhase("idle"), 500);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [activeIdx]);

  const switchTo = useCallback((idx: number) => {
    setActiveIdx((prev) => {
      if (idx < 0 || idx >= MODULES.length || idx === prev) return prev;
      return idx;
    });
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

  const dotTrans =
    dotPhase === "stretch"
      ? "left 0.2s cubic-bezier(0.4, 0, 0.2, 1), width 0.2s cubic-bezier(0.4, 0, 0.2, 1)"
      : dotPhase === "settle"
        ? "left 0.28s cubic-bezier(0.22, 1, 0.36, 1), width 0.28s cubic-bezier(0.22, 1, 0.36, 1)"
        : "none";

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(circle_at_top,_rgba(96,165,250,0.10),_transparent_32%),linear-gradient(180deg,_#f0f4f8_0%,_#e8edf4_100%)] dark:bg-[radial-gradient(circle_at_top,_rgba(30,58,138,0.3),_transparent_32%),linear-gradient(180deg,_#0f172a_0%,_#1e293b_100%)]">

      {/* ── Top Navigation Bar ── */}
      <header className="sticky top-0 z-50 border-b border-slate-200/40 bg-white/70 backdrop-blur-xl dark:border-slate-700/50 dark:bg-slate-900/70">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Vita Mahjong" className="h-8 w-8 rounded-xl object-cover" />
            <span className="text-sm font-bold tracking-wide text-slate-700 dark:text-slate-200">Vita Mahjong</span>
                </div>

          <div ref={tabsWrapRef} className="flex flex-col items-center gap-2">
            <div className="relative flex items-center rounded-full border border-slate-200/50 bg-slate-500/5 p-[3px] dark:border-slate-700/50 dark:bg-slate-800/40">
              <div
                className="absolute rounded-full border border-blue-100 bg-blue-50/60 shadow-sm dark:border-slate-600 dark:bg-slate-700/60"
                style={{
                  top: 3, bottom: 3,
                  width: `calc(${100 / MODULES.length}% - 6px)`,
                  left: `calc(${(activeIdx * 100) / MODULES.length}% + 3px)`,
                  transition: "left 0.35s cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              />
              {MODULES.map((m, i) => (
                      <button
                  key={m.id}
                        type="button"
                  onClick={() => switchTo(i)}
                  className={`relative z-10 rounded-full px-5 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
                    i === activeIdx
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                  }`}
                >
                  {m.name}
                      </button>
                    ))}
                </div>

            <div className="relative flex h-[6px] items-center" style={{ width: (MODULES.length - 1) * DOT_GAP + DOT_R }}>
              {MODULES.map((m, i) => (
                <div
                  key={m.id}
                  className="absolute top-0 h-[6px] w-[6px] rounded-full bg-slate-300/50 dark:bg-slate-600/50"
                  style={{ left: i * DOT_GAP, opacity: i === activeIdx ? 0 : 1, transition: "opacity 0.25s" }}
                />
              ))}
              <div
                className="absolute top-0 h-[6px] rounded-full bg-blue-500 dark:bg-blue-400"
                style={{ left: dotX, width: dotW, transition: dotTrans }}
              />
                    </div>
                    </div>

          <div className="flex items-center gap-3">
            <ApiKeySetting onStatusChange={setDavinciLoggedIn} />
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="relative h-7 w-12 rounded-full bg-slate-200 transition dark:bg-slate-600"
              title={dark ? "切换到白天模式" : "切换到夜间模式"}
            >
              <span className={`absolute top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow transition-all dark:bg-slate-800 ${dark ? "left-[22px]" : "left-0.5"}`}>
                {dark ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-yellow-400"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-500"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>
                )}
                                      </span>
                          </button>
                        </div>
                        </div>
      </header>

      {/* ── Main Content — horizontal slide carousel ── */}
      <main className="relative z-0 flex-1 overflow-hidden">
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
                <WorkflowPanel moduleId={m.id} moduleName={m.name} davinciLoggedIn={davinciLoggedIn} />
                                          </div>
                        </div>
                      ))}
                    </div>
      </main>
    </div>
  );
}
