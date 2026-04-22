"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const STORAGE_KEY = "design-ref-studio-davinci-apikey";
const KEY_DATE_STORAGE = "design-ref-studio-davinci-apikey-date";

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ApiKeySetting({ onStatusChange, inline }: { onStatusChange?: (hasKey: boolean) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [expired, setExpired] = useState(false);
  const hasStoredKey = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem(STORAGE_KEY);
    const savedDate = localStorage.getItem(KEY_DATE_STORAGE);
    const today = getTodayStr();

    if (saved?.trim() && savedDate !== today) {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(KEY_DATE_STORAGE);
      onStatusChange?.(false);
      hasStoredKey.current = false;
      setExpired(true);
      setOpen(true);
      document.documentElement.dataset.needLogin = "done";
      setTimeout(() => delete document.documentElement.dataset.needLogin, 200);
      return;
    }

    const hasKey = !!saved?.trim();
    hasStoredKey.current = hasKey;
    if (hasKey) {
      setValue(saved!);
      document.documentElement.dataset.needLogin = "done";
      setTimeout(() => delete document.documentElement.dataset.needLogin, 200);
    } else {
      setOpen(true);
      document.documentElement.dataset.needLogin = "done";
      setTimeout(() => delete document.documentElement.dataset.needLogin, 200);
    }
    onStatusChange?.(hasKey);
  }, [onStatusChange]);

  const save = () => {
    if (typeof window === "undefined") return;
    const trimmed = value.trim();
    if (trimmed && !/^[\x20-\x7e]+$/.test(trimmed)) {
      alert("API Key 格式不正确，请检查是否误输入了中文或特殊字符。");
      return;
    }
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
      localStorage.setItem(KEY_DATE_STORAGE, getTodayStr());
      onStatusChange?.(true);
      hasStoredKey.current = true;
      setExpired(false);
      delete document.documentElement.dataset.needLogin;
    } else {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(KEY_DATE_STORAGE);
      onStatusChange?.(false);
      hasStoredKey.current = false;
    }
    setOpen(false);
  };

  if (inline) {
    return (
      <div className="w-full">
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="输入 DaVinci API Key"
          className="mb-3 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm"
          onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        />
        <button
          type="button"
          onClick={save}
          disabled={!value.trim()}
          className="w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-40"
        >
          登录并开始使用
        </button>
      </div>
    );
  }

  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="rounded-full border border-blue-100 bg-white/80 px-3 py-1.5 text-sm text-slate-600 transition hover:border-blue-200 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-blue-300"
      >
        {value.trim() ? "已登录" : "登录"}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <>
          <div
            className="fixed inset-0 z-[9998]"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
            onClick={() => {
              if (hasStoredKey.current) setOpen(false);
            }}
            aria-hidden
          />
          <div
            className="fixed left-1/2 top-1/2 z-[9999] w-80 -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 shadow-2xl"
            style={{
              background: isDark ? "#1e293b" : "#ffffff",
              borderColor: isDark ? "rgba(51,65,85,0.7)" : "rgba(226,232,240,0.5)",
              borderWidth: 1,
              borderStyle: "solid",
            }}
          >
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("确定登出？登出后需要重新输入 API Key 才能使用。")) return;
                setValue("");
                if (typeof window !== "undefined") {
                  localStorage.removeItem(STORAGE_KEY);
                  localStorage.removeItem(KEY_DATE_STORAGE);
                }
                hasStoredKey.current = false;
                onStatusChange?.(false);
              }}
              className="absolute right-3 top-3 text-xs transition"
              style={{ color: isDark ? "#64748b" : "#94a3b8" }}
              onMouseEnter={(e) => { (e.target as HTMLElement).style.color = "#ef4444"; }}
              onMouseLeave={(e) => { (e.target as HTMLElement).style.color = isDark ? "#64748b" : "#94a3b8"; }}
            >
              登出
            </button>
            {/* Logo + Title */}
            <div className="mb-4 flex flex-col items-center gap-2">
              <img src="/logo.png" alt="Vita Mahjong" className="h-12 w-12 rounded-xl object-contain" />
              <span className="text-base font-semibold tracking-wide" style={{ color: isDark ? "#f1f5f9" : "#1e293b" }}>
                Vita Mahjong
              </span>
            </div>

            {expired && (
              <div
                className="mb-3 rounded-lg px-3 py-2 text-center text-xs"
                style={{
                  background: isDark ? "rgba(120,53,15,0.3)" : "#fffbeb",
                  border: `1px solid ${isDark ? "#92400e" : "#fde68a"}`,
                  color: isDark ? "#fcd34d" : "#b45309",
                }}
              >
                DaVinci API Key 已过期（每日刷新），
                <br />
                请重新输入今天的 Key。
              </div>
            )}
            <label
              className="mb-2 block text-center text-xs font-medium"
              style={{ color: isDark ? "#e2e8f0" : "#334155" }}
            >
              使用自己的 Davinci API Key 登录使用
            </label>
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="输入 Davinci API Key"
              className="mb-4 w-full rounded-lg px-3 py-2 text-sm outline-none"
              style={{
                background: isDark ? "#0f172a" : "#ffffff",
                color: isDark ? "#f1f5f9" : "#0f172a",
                border: `1px solid ${isDark ? "#475569" : "#cbd5e1"}`,
              }}
              onKeyDown={(e) => { if (e.key === "Enter" && value.trim()) save(); }}
              autoComplete="off"
              autoFocus
            />
            <button
              type="button"
              onClick={save}
              disabled={!value.trim()}
              className="w-full rounded-lg bg-blue-600 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-40"
            >
              登录
            </button>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
