"use client";

import { useState, useEffect } from "react";

const STORAGE_KEY = "design-ref-studio-davinci-apikey";

export function ApiKeySetting({ onStatusChange, inline }: { onStatusChange?: (hasKey: boolean) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem(STORAGE_KEY);
    const hasKey = !!saved?.trim();
    if (hasKey) setValue(saved!);
    onStatusChange?.(hasKey);
  }, [onStatusChange]);

  const save = () => {
    if (typeof window === "undefined") return;
    const trimmed = value.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
      onStatusChange?.(true);
    } else {
      localStorage.removeItem(STORAGE_KEY);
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
      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div className="fixed bottom-16 left-4 z-50 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-800">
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
                  if (typeof window !== "undefined") localStorage.removeItem(STORAGE_KEY);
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
        </>
      )}
    </div>
  );
}
