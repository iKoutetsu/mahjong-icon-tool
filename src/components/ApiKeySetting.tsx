"use client";

import { useState, useEffect } from "react";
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

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem(STORAGE_KEY);
    const savedDate = localStorage.getItem(KEY_DATE_STORAGE);
    const today = getTodayStr();

    if (saved?.trim() && savedDate !== today) {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(KEY_DATE_STORAGE);
      onStatusChange?.(false);
      setExpired(true);
      setOpen(true);
      return;
    }

    const hasKey = !!saved?.trim();
    if (hasKey) setValue(saved!);
    onStatusChange?.(hasKey);
  }, [onStatusChange]);

  const save = () => {
    if (typeof window === "undefined") return;
    const trimmed = value.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
      localStorage.setItem(KEY_DATE_STORAGE, getTodayStr());
      onStatusChange?.(true);
      setExpired(false);
    } else {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(KEY_DATE_STORAGE);
      onStatusChange?.(false);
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
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div className="fixed left-1/2 top-1/2 z-[9999] w-80 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-800">
            {expired && (
              <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-600 dark:bg-amber-900/30 dark:text-amber-300">
                DaVinci API Key 已过期（每日刷新），请重新输入今天的 Key。
              </div>
            )}
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200">
              使用自己的 Davinci API Key
            </label>
            <input
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="输入 Davinci API Key"
              className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            />
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              需要先登录 Davinci API Key 才能成功生图；填写后仅保存在当前浏览器，用于生图与抠图请求。
            </p>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm("确定登出？登出后需要重新输入 API Key 才能使用。")) return;
                  setValue("");
                  if (typeof window !== "undefined") {
                    localStorage.removeItem(STORAGE_KEY);
                    localStorage.removeItem(KEY_DATE_STORAGE);
                  }
                  onStatusChange?.(false);
                  setOpen(false);
                }}
                className="text-sm text-red-500 transition hover:text-red-600"
              >
                登出
              </button>
              <button
                type="button"
                onClick={save}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white transition hover:bg-blue-700"
              >
                保存
              </button>
            </div>
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
