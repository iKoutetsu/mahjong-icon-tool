"use client";

// Next.js App Router 约定: global-error.tsx 兜住连 RootLayout 都崩了的情况.
// 它必须自己渲染 <html> 和 <body>, 因为 RootLayout 已经挂不上了.
// 这是最后一道防线; 如果连这都不工作, 才会出现"完全白屏"或服务端 500.

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#fef3c7",
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, 'Microsoft YaHei', sans-serif",
          padding: 24,
        }}
      >
        <div
          style={{
            maxWidth: 460,
            background: "#fff",
            borderRadius: 14,
            padding: "28px 24px",
            boxShadow: "0 10px 30px rgba(0,0,0,0.1)",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 42, marginBottom: 10 }}>⚠️</div>
          <h1 style={{ margin: "0 0 8px", fontSize: 20, color: "#7c2d12" }}>
            页面崩了, 但服务还在
          </h1>
          <p
            style={{
              margin: "0 0 18px",
              fontSize: 13,
              color: "#78716c",
              lineHeight: 1.55,
            }}
          >
            刷新就能继续用。如果还崩, 把这条编号告诉技术:
            <br />
            <code
              style={{
                display: "inline-block",
                marginTop: 6,
                padding: "2px 8px",
                background: "#f5f5f4",
                borderRadius: 4,
                fontSize: 11,
                color: "#44403c",
              }}
            >
              {error.digest || "no-digest"}
            </code>
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: "10px 18px",
                fontSize: 14,
                fontWeight: 600,
                border: "none",
                borderRadius: 8,
                background: "#2563eb",
                color: "#fff",
                cursor: "pointer",
              }}
            >
              重试
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "10px 18px",
                fontSize: 14,
                fontWeight: 600,
                border: "1px solid #d6d3d1",
                borderRadius: 8,
                background: "#fff",
                color: "#44403c",
                cursor: "pointer",
              }}
            >
              刷新整页
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
