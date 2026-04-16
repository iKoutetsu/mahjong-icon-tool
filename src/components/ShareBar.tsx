"use client";

import { useState } from "react";

export function ShareBar() {
  const [copied, setCopied] = useState(false);

  const share = () => {
    const url =
      typeof window !== "undefined"
        ? window.location.origin + window.location.pathname
        : "";
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={share}
        className="text-sm px-3 py-1.5 rounded-md border border-ink/20 text-ink hover:bg-ink/5 transition"
      >
        {copied ? "链接已复制" : "复制分享链接"}
      </button>
      <span className="text-xs text-mute hidden sm:inline">
        将链接发给同事即可一起使用
      </span>
    </div>
  );
}
