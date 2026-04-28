"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const DAVINCI_KEY = "design-ref-studio-davinci-apikey";
const DAVINCI_DATE = "design-ref-studio-davinci-apikey-date";
const OPENAI_KEY = "design-ref-studio-apikey";
const OPENAI_EXPIRY = "design-ref-studio-apikey-expiry";
const REMEMBER_KEY = "design-ref-studio-remember-longterm";

const LONG_TERM_DAYS = 30;

function EyeIcon({ off, color }: { off: boolean; color: string }) {
  if (off) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a19.86 19.86 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a19.78 19.78 0 0 1-3.22 4.31" />
        <path d="M1 1l22 22" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getFutureDateStr(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function loadDavinciKey(): { value: string; expired: boolean } {
  if (typeof window === "undefined") return { value: "", expired: false };
  const saved = localStorage.getItem(DAVINCI_KEY)?.trim() || "";
  const savedDate = localStorage.getItem(DAVINCI_DATE);
  if (saved && savedDate !== getTodayStr()) {
    localStorage.removeItem(DAVINCI_KEY);
    localStorage.removeItem(DAVINCI_DATE);
    return { value: "", expired: true };
  }
  return { value: saved, expired: false };
}

function loadOpenaiKey(): { value: string; expired: boolean } {
  if (typeof window === "undefined") return { value: "", expired: false };
  const saved = localStorage.getItem(OPENAI_KEY)?.trim() || "";
  const expiry = localStorage.getItem(OPENAI_EXPIRY);
  if (saved && (!expiry || getTodayStr() > expiry)) {
    localStorage.removeItem(OPENAI_KEY);
    localStorage.removeItem(OPENAI_EXPIRY);
    return { value: "", expired: true };
  }
  return { value: saved, expired: false };
}

export function ApiKeySetting({ onStatusChange, inline }: { onStatusChange?: (hasKey: boolean) => void; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [davinciValue, setDavinciValue] = useState("");
  const [openaiValue, setOpenaiValue] = useState("");
  const [rememberLongTerm, setRememberLongTerm] = useState(true);
  const [expired, setExpired] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  // 只在点击登录后才填入错误；用户再次修改输入时会清掉
  const [davinciError, setDavinciError] = useState<string | null>(null);
  const [openaiError, setOpenaiError] = useState<string | null>(null);
  const [showDavinci, setShowDavinci] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [btnHover, setBtnHover] = useState(false);
  const hasStoredKey = useRef(false);
  // 是否已经持久化了 Learnings Key（勾"记住 30 天"且仍在有效期内）。
  // 为 true 时登出会保留 Learnings, 重新登录的表单也只展示 Davinci 那一项。
  const [learningsSaved, setLearningsSaved] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const d = loadDavinciKey();
    const o = loadOpenaiKey();
    const rememberPref = localStorage.getItem(REMEMBER_KEY);
    if (rememberPref === "0") setRememberLongTerm(false);

    const bothPresent = !!d.value && !!o.value;
    hasStoredKey.current = bothPresent;
    setLearningsSaved(!!o.value);

    if (d.expired || o.expired) {
      setExpired(true);
      setOpen(true);
    } else if (!bothPresent) {
      setOpen(true);
    }

    document.documentElement.dataset.needLogin = "done";
    setTimeout(() => delete document.documentElement.dataset.needLogin, 200);
    onStatusChange?.(bothPresent);
  }, [onStatusChange]);

  // 弹窗打开时锁定页面滚动，关闭时恢复
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const isAscii = (s: string) => /^[\x20-\x7e]+$/.test(s);

  // 结构校验：返回 null 表示 ok，字符串表示错误原因
  const validateDavinci = (v: string): string | null => {
    const s = v.trim();
    if (!s) return null;
    if (!isAscii(s)) return "含中文或特殊字符，请检查是否误粘贴";
    if (!s.toLowerCase().startsWith("davinci_")) return "格式异常，Davinci Key 通常以 davinci_ 开头";
    if (s.length < 16) return "长度过短，可能未粘贴完整";
    return null;
  };

  const validateLearnings = (v: string): string | null => {
    const s = v.trim();
    if (!s) return null;
    if (!isAscii(s)) return "含中文或特殊字符，请检查是否误粘贴";
    if (!s.toLowerCase().startsWith("sk-")) return "格式异常，Learnings Key 通常以 sk- 开头";
    if (s.length < 16) return "长度过短，可能未粘贴完整";
    return null;
  };

  const save = async () => {
    if (typeof window === "undefined") return;
    if (verifying) return;
    const dv = davinciValue.trim();
    // Learnings 若已记住, 用户可以不再填; 直接从 localStorage 拉取做校验
    let ov = openaiValue.trim();
    if (!ov && learningsSaved) {
      ov = (localStorage.getItem(OPENAI_KEY)?.trim() || "");
    }

    if (!dv || !ov) {
      alert(learningsSaved
        ? "请填写 Davinci API Key。"
        : "请同时填写 Davinci 和 Learnings 两个 API Key。");
      return;
    }

    // 第一层：结构校验，错误写入 state 并保留用户输入
    const dErr = validateDavinci(dv);
    // Learnings 若来自 localStorage (用户没改), 不必再做格式校验, 因为之前登录通过过
    const oErr = openaiValue.trim() ? validateLearnings(ov) : null;
    setDavinciError(dErr);
    setOpenaiError(oErr);
    if (dErr || oErr) return;

    // 第二层：调用后端向两个服务真实鉴权一次，确认 key 有效才放行
    setVerifying(true);
    try {
      const res = await fetch("/api/validate-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ davinciKey: dv, openaiKey: ov }),
      });
      const data: {
        davinci?: { ok: boolean; error?: string };
        learnings?: { ok: boolean; error?: string };
        error?: string;
      } = await res.json().catch(() => ({}));

      if (!res.ok) {
        alert(`校验服务异常，请稍后重试：${data?.error || res.statusText}`);
        return;
      }

      const davinciServerErr = data.davinci?.ok ? null : (data.davinci?.error || "Davinci Key 校验失败");
      const learningsServerErr = data.learnings?.ok ? null : (data.learnings?.error || "Learnings Key 校验失败");

      if (davinciServerErr || learningsServerErr) {
        setDavinciError(davinciServerErr);
        setOpenaiError(learningsServerErr);
        return;
      }
    } catch (e) {
      alert(`无法联系校验服务：${e instanceof Error ? e.message : e}`);
      return;
    } finally {
      setVerifying(false);
    }

    // 两个 key 都通过了真实鉴权才落盘
    const today = getTodayStr();
    localStorage.setItem(DAVINCI_KEY, dv);
    localStorage.setItem(DAVINCI_DATE, today);

    localStorage.setItem(OPENAI_KEY, ov);
    const expiry = rememberLongTerm ? getFutureDateStr(LONG_TERM_DAYS) : today;
    localStorage.setItem(OPENAI_EXPIRY, expiry);
    localStorage.setItem(REMEMBER_KEY, rememberLongTerm ? "1" : "0");

    hasStoredKey.current = true;
    setExpired(false);
    delete document.documentElement.dataset.needLogin;
    onStatusChange?.(true);
    setOpen(false);
  };

  const logout = () => {
    // 文案与行为按"是否记住 Learnings 30 天"区分:
    //   - 勾选了记住: 仅清 Davinci, Learnings 在 30 天内仍可复用
    //   - 未勾选记住: 两个 key 都清掉, 与原行为一致
    const keepLearnings = rememberLongTerm;
    const msg = keepLearnings
      ? "确定登出？登出后需要重新输入 Davinci API Key（Learnings Key 已记住，30 天内无需再填）。"
      : "确定登出？登出后需要重新输入两个 API Key 才能使用。";
    if (!window.confirm(msg)) return;

    setDavinciValue("");
    setDavinciError(null);
    localStorage.removeItem(DAVINCI_KEY);
    localStorage.removeItem(DAVINCI_DATE);

    if (keepLearnings) {
      // 重新校验 Learnings 是否仍在有效期; 过期则同步清除
      const reloaded = loadOpenaiKey();
      setLearningsSaved(!!reloaded.value);
    } else {
      setOpenaiValue("");
      setOpenaiError(null);
      localStorage.removeItem(OPENAI_KEY);
      localStorage.removeItem(OPENAI_EXPIRY);
      setLearningsSaved(false);
    }

    hasStoredKey.current = false;
    onStatusChange?.(false);
    // 登出后保留弹窗打开状态，此时分支会自动切回登录表单，等用户重新输入
  };

  const NO_AUTOFILL_PROPS = {
    autoComplete: "new-password" as const,
    spellCheck: false as const,
    "data-1p-ignore": "true",
    "data-lpignore": "true",
    "data-form-type": "other",
  };

  if (inline) {
    return (
      <div className="w-full space-y-3">
        <div>
          <div className="relative">
            <input
              type={showDavinci ? "text" : "password"}
              name="vm-davinci-key"
              value={davinciValue}
              onChange={(e) => { setDavinciValue(e.target.value); if (davinciError) setDavinciError(null); }}
              placeholder="输入 Davinci API Key"
              className="w-full rounded-xl px-4 py-3 pr-11 text-sm"
              style={{ border: `1px solid ${davinciError ? "#ef4444" : "#e2e8f0"}` }}
              onKeyDown={(e) => { if (e.key === "Enter") save(); }}
              {...NO_AUTOFILL_PROPS}
              {...(davinciError ? { "data-error": "1" } : {})}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowDavinci((v) => !v)}
              aria-label={showDavinci ? "隐藏 Key" : "显示 Key"}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded hover:bg-slate-500/10"
            >
              <EyeIcon off={!showDavinci} color="#64748b" />
            </button>
          </div>
          {davinciError && <div className="mt-1 text-[11px]" style={{ color: "#ef4444" }}>{davinciError}</div>}
        </div>
        <div>
          <div className="relative">
            <input
              type={showOpenai ? "text" : "password"}
              name="vm-learnings-key"
              value={openaiValue}
              onChange={(e) => { setOpenaiValue(e.target.value); if (openaiError) setOpenaiError(null); }}
              placeholder="输入 Learnings API Key"
              className="w-full rounded-xl px-4 py-3 pr-11 text-sm"
              style={{ border: `1px solid ${openaiError ? "#ef4444" : "#e2e8f0"}` }}
              onKeyDown={(e) => { if (e.key === "Enter") save(); }}
              {...NO_AUTOFILL_PROPS}
              {...(openaiError ? { "data-error": "1" } : {})}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowOpenai((v) => !v)}
              aria-label={showOpenai ? "隐藏 Key" : "显示 Key"}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded hover:bg-slate-500/10"
            >
              <EyeIcon off={!showOpenai} color="#64748b" />
            </button>
          </div>
          {openaiError && <div className="mt-1 text-[11px]" style={{ color: "#ef4444" }}>{openaiError}</div>}
        </div>
        <button
          type="button"
          data-skin-btn="primary-hero"
          data-skin-state={verifying ? "loading" : (!davinciValue.trim() || !openaiValue.trim()) ? "disabled" : "default"}
          onClick={save}
          disabled={!davinciValue.trim() || !openaiValue.trim() || verifying}
          className="w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-40"
        >
          {verifying ? "校验中…" : "登录并开始使用"}
        </button>
      </div>
    );
  }

  // 是否可以提交: Davinci 必填; Learnings 已被记住时不需要再填, 没记住才需要填
  const bothFilled = davinciValue.trim().length > 0 && (learningsSaved || openaiValue.trim().length > 0);

  return (
    <div className="relative">
      {/* 中段橙色光晕：椭圆 radial-gradient，水平窄、垂直略大于按钮，从按钮上下边缘溢出 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[52px] transition-opacity duration-300 ease-out"
        style={{
          background:
            "radial-gradient(ellipse 38% 100% at 50% 50%, rgba(255,138,40,0.85) 0%, rgba(255,138,40,0.5) 40%, rgba(255,138,40,0) 78%)",
          filter: "blur(2px)",
          opacity: btnHover ? 1 : 0,
        }}
      />
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setBtnHover(true)}
        onMouseLeave={() => setBtnHover(false)}
        className="relative h-[46px] w-[62px] translate-y-[3px] bg-[length:100%_100%] bg-center bg-no-repeat transition-[filter] duration-300 ease-out"
        style={{
          backgroundImage: "url('/topbar-login.png')",
          filter: btnHover ? "brightness(1.08)" : undefined,
        }}
        title={hasStoredKey.current ? "已登录 · 点击管理" : "登录"}
        aria-label={hasStoredKey.current ? "已登录" : "登录"}
      />

      {open && typeof document !== "undefined" && createPortal(
        <>
          <div
            className="fixed inset-0 z-[9998]"
            style={{ background: "rgba(0,0,0,0.85)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)" }}
            onClick={() => {
              if (hasStoredKey.current) setOpen(false);
            }}
            aria-hidden
          />
          {/* 登录弹窗恢复为最初的独立卡片结构:
              fixed 居中 / w-[22rem] / rounded-2xl / p-5 / shadow-2xl。
              不再使用 data-skin="draft"，避免主模块木框、伪元素、position、padding 规则误伤。
              只把 paper-base + paper-texture 作为卡片背景自适应铺满，外轮廓仍保持原始登录框圆角。 */}
          <div
            className="fixed left-1/2 top-1/2 z-[9999] w-[22rem] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl p-5 shadow-2xl"
            style={{
              background:
                "radial-gradient(circle at 14% 96%, rgba(240, 224, 194, 0.34) 0%, rgba(240, 224, 194, 0.18) 20%, rgba(240, 224, 194, 0) 46%), " +
                "radial-gradient(circle at 86% 96%, rgba(240, 224, 194, 0.34) 0%, rgba(240, 224, 194, 0.18) 20%, rgba(240, 224, 194, 0) 46%), " +
                "linear-gradient(to bottom, #f0e0c2 0%, #fcf4e6 100%)",
              border: "1px solid rgba(196, 168, 128, 0.55)",
            }}
          >
              <div className="mb-4 flex flex-col items-center gap-2">
                <img src="/logo.png" alt="Vita Mahjong" className="h-12 w-12 rounded-xl object-contain" />
                <span className="text-base font-semibold tracking-wide" style={{ color: "#4a2f15" }}>
                  Vita Mahjong
                </span>
              </div>

              {hasStoredKey.current && !expired ? (
                <div className="flex flex-col items-center gap-3 pt-1 pb-2">
                  {/* 把绿点 absolute 摆在"已登录"文字左侧, 让文字本身保持 horizontal-center,
                      与下方"登出"/"关闭"按钮的文字垂直对齐. */}
                  <div className="relative inline-flex items-center justify-center text-xs" style={{ color: "#5a3a1c" }}>
                    <span
                      className="absolute inline-block h-1.5 w-1.5 rounded-full"
                      style={{ background: "#5a8c2a", left: "-12px", top: "50%", transform: "translateY(-50%)" }}
                    />
                    已登录
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    className="mt-1 w-full rounded-lg py-2 text-sm font-medium transition"
                    style={{
                      background: "rgba(255, 255, 255, 0.52)",
                      color: "#45641f",
                      border: "1px solid #45641f",
                    }}
                  >
                    登出
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="text-xs transition"
                    style={{ color: "#8a6a3f" }}
                  >
                    关闭
                  </button>
                </div>
              ) : (
              <>

              {expired && (
                <div
                  className="mb-3 rounded-lg px-3 py-2 text-center text-xs"
                  style={{
                    background: "#f7e8c8",
                    border: "1px solid #cdb78c",
                    color: "#7a4a18",
                  }}
                >
                  API Key 已过期，请重新输入今天的 Key。
                </div>
              )}

              {/* 用一个永远隐藏的 dummy 字段骗浏览器把自动填充填到这里，而不是真实字段 */}
              <input type="password" name="fake-decoy" tabIndex={-1} aria-hidden="true" autoComplete="off" style={{ display: "none" }} />

              <label className="mb-1.5 block text-xs font-medium" style={{ color: "#334155" }}>
                Davinci API Key <span style={{ color: "#8a6a3f", fontWeight: 400 }}>（每日刷新）</span>
              </label>
              <div className="relative">
                <input
                  type={showDavinci ? "text" : "password"}
                  name="vm-davinci-key"
                  value={davinciValue}
                  onChange={(e) => { setDavinciValue(e.target.value); if (davinciError) setDavinciError(null); }}
                  placeholder="输入 Davinci API Key"
                  className="w-full rounded-lg px-3 py-2 pr-9 text-sm outline-none"
                  style={{
                    background: "rgba(255, 255, 255, 0.58)",
                    color: "#0f172a",
                    border: `1px solid ${davinciError ? "#ef4444" : "rgba(203, 213, 225, 0.9)"}`,
                  }}
                  autoFocus
                  {...NO_AUTOFILL_PROPS}
                  {...(davinciError ? { "data-error": "1" } : {})}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowDavinci((v) => !v)}
                  aria-label={showDavinci ? "隐藏 Key" : "显示 Key"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded hover:bg-slate-500/10"
                >
                  <EyeIcon off={!showDavinci} color="#64748b" />
                </button>
              </div>
              {davinciError && (
                <div className="mt-1 text-[11px]" style={{ color: "#dc2626" }}>{davinciError}</div>
              )}

              {/* Learnings Key 已经被记住时不再展示输入框, 只显示一行简单提示;
                  用户想换 Key 可点"清除并重新输入"按钮把 storage 清掉, 让输入框重新出现. */}
              {learningsSaved ? (
                <div className="mt-3 flex items-center justify-between rounded-lg px-3 py-2 text-[11px]"
                  style={{
                    background: "rgba(255, 255, 255, 0.45)",
                    border: "1px solid rgba(203, 213, 225, 0.7)",
                    color: "#5a3a1c",
                  }}>
                  <span>
                    Learnings API Key 已记住，<b>30 天</b>内无需再填
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem(OPENAI_KEY);
                      localStorage.removeItem(OPENAI_EXPIRY);
                      setOpenaiValue("");
                      setOpenaiError(null);
                      setLearningsSaved(false);
                    }}
                    className="text-[11px] font-medium transition"
                    style={{ color: "#45641f", textDecoration: "underline" }}
                  >
                    重新输入
                  </button>
                </div>
              ) : (
                <>
                  <label className="mb-1.5 mt-3 block text-xs font-medium" style={{ color: "#334155" }}>
                    Learnings API Key
                  </label>
                  <div className="relative">
                    <input
                      type={showOpenai ? "text" : "password"}
                      name="vm-learnings-key"
                      value={openaiValue}
                      onChange={(e) => { setOpenaiValue(e.target.value); if (openaiError) setOpenaiError(null); }}
                      placeholder="输入 Learnings API Key"
                      className="w-full rounded-lg px-3 py-2 pr-9 text-sm outline-none"
                      style={{
                        background: "rgba(255, 255, 255, 0.58)",
                        color: "#0f172a",
                        border: `1px solid ${openaiError ? "#ef4444" : "rgba(203, 213, 225, 0.9)"}`,
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter" && bothFilled) save(); }}
                      {...NO_AUTOFILL_PROPS}
                      {...(openaiError ? { "data-error": "1" } : {})}
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOpenai((v) => !v)}
                      aria-label={showOpenai ? "隐藏 Key" : "显示 Key"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded hover:bg-slate-500/10"
                    >
                      <EyeIcon off={!showOpenai} color="#64748b" />
                    </button>
                  </div>
                  {openaiError && (
                    <div className="mt-1 text-[11px]" style={{ color: "#dc2626" }}>{openaiError}</div>
                  )}
                </>
              )}
              <div className="mb-3" />

              {/* 记住 30 天选项 + 信息气泡 */}
              <div className="mb-4 flex items-center gap-2 text-xs" style={{ color: "#475569" }}>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberLongTerm}
                    onChange={(e) => setRememberLongTerm(e.target.checked)}
                    className="h-3.5 w-3.5 cursor-pointer"
                    style={{ accentColor: "#2563eb" }}
                  />
                  <span>
                    记住 Learnings Key <b>30 天</b>
                  </span>
                </label>

                <div
                  className="relative"
                  onMouseEnter={() => setTipOpen(true)}
                  onMouseLeave={() => setTipOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => setTipOpen((v) => !v)}
                    aria-label="使用说明"
                    className="flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold leading-none transition"
                    style={{
                      background: "rgba(226, 232, 240, 0.85)",
                      color: "#64748b",
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.background = "rgba(203, 213, 225, 0.95)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.background = "rgba(226, 232, 240, 0.85)";
                    }}
                  >
                    !
                  </button>
                  {tipOpen && (
                    <div
                      role="tooltip"
                      className="absolute right-0 top-6 z-10 w-60 rounded-lg px-3 py-2 text-[11px] leading-relaxed shadow-lg"
                      style={{
                        background: "rgba(255, 255, 255, 0.94)",
                        color: "#475569",
                        border: "1px solid rgba(226, 232, 240, 0.9)",
                      }}
                    >
                      两个 Key 仅保存在你本地浏览器，不会上传或提交到任何仓库。Davinci Key 每天自动刷新；Learnings Key 勾选记住则 30 天有效，不勾选则仅当天有效。
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={save}
                disabled={!bothFilled || verifying}
                className="w-full rounded-lg py-2 text-sm font-medium transition disabled:opacity-40"
                style={{
                  background: bothFilled ? "rgba(255, 255, 255, 0.52)" : "rgba(148, 163, 184, 0.24)",
                  color: bothFilled ? "#45641f" : "rgba(69, 100, 31, 0.55)",
                  border: bothFilled ? "1px solid #45641f" : "1px solid rgba(69, 100, 31, 0.35)",
                }}
              >
                {verifying ? "校验中…" : "登录"}
              </button>
              </>
              )}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
