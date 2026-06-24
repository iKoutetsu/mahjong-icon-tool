"use client";

// Next.js App Router 约定的 error boundary.
// 当任何子页 / 组件抛错时, Next 会自动渲染这个组件 (在 RootLayout 内),
// 而不是让整个页面变白屏 / 错位.
// 之前同事看到的 "页面崩烂" 现象就是因为没有这层兜底.
//
// ⚠ 注意: error.tsx 不能渲染 <html> / <body>, 它在 RootLayout 内部.
// 只有 global-error.tsx 可以渲染 <html>/<body> (兜住 RootLayout 自己崩的情况).

import { useEffect } from "react";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window !== "undefined") {
      console.error("[ErrorBoundary]", error);
    }
  }, [error]);

  const handleClearAndReload = () => {
    try {
      sessionStorage.clear();
      const lsKeys = Object.keys(localStorage);
      for (const k of lsKeys) {
        if (
          k.startsWith("design-ref-studio-fh-") ||
          k.startsWith("design-ref-studio-mahjong-") ||
          k.startsWith("design-ref-studio-avatar-")
        ) {
          localStorage.removeItem(k);
        }
      }
    } catch {}
    window.location.reload();
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)",
        padding: 24,
      }}
    >
      <div
        style={{
          maxWidth: 480,
          background: "#fff",
          borderRadius: 16,
          padding: "32px 28px",
          boxShadow: "0 10px 40px rgba(0,0,0,0.08)",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 48, marginBottom: 12 }}>😅</div>
        <h1
          style={{
            margin: "0 0 8px",
            fontSize: 22,
            fontWeight: 700,
            color: "#7c2d12",
          }}
        >
          页面出了点小意外
        </h1>
        <p
          style={{
            margin: "0 0 20px",
            fontSize: 14,
            color: "#78716c",
            lineHeight: 1.6,
          }}
        >
          后台服务还在跑，只是当前页面渲染出错了。
          <br />
          点下面按钮就能继续用，不会丢任何已生成的图。
        </p>
        {process.env.NODE_ENV !== "production" && (
          <details
            style={{
              textAlign: "left",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: 8,
              padding: "10px 12px",
              marginBottom: 16,
              fontSize: 12,
              color: "#7f1d1d",
            }}
          >
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>
              Dev 错误详情 {error.digest ? `(${error.digest})` : ""}
            </summary>
            <pre
              style={{
                margin: "8px 0 0",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontFamily:
                  "ui-monospace, 'Cascadia Mono', 'Source Code Pro', monospace",
              }}
            >
              {error.message}
              {error.stack
                ? `\n\n${error.stack.split("\n").slice(0, 8).join("\n")}`
                : ""}
            </pre>
          </details>
        )}
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: "10px 20px",
              fontSize: 14,
              fontWeight: 600,
              border: "none",
              borderRadius: 10,
              background: "#2563eb",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            重试当前页
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "10px 20px",
              fontSize: 14,
              fontWeight: 600,
              border: "1px solid #d6d3d1",
              borderRadius: 10,
              background: "#fff",
              color: "#44403c",
              cursor: "pointer",
            }}
          >
            刷新整页
          </button>
          <button
            type="button"
            onClick={handleClearAndReload}
            style={{
              padding: "10px 20px",
              fontSize: 14,
              fontWeight: 600,
              border: "1px solid #fecaca",
              borderRadius: 10,
              background: "#fff",
              color: "#b91c1c",
              cursor: "pointer",
            }}
            title="清掉本地缓存的批次/任务记录后刷新, 修复卡死在某个 pending 任务的情况"
          >
            清缓存重启
          </button>
        </div>
      </div>
    </div>
  );
}
