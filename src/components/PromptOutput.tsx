"use client";

import { useState } from "react";

type Prompts = {
  text2img: string;
  img2img: string;
  video: string;
} | undefined;

interface PromptOutputProps {
  prompts: Prompts;
  loading: boolean;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="absolute top-2 right-2 px-2 py-1 rounded text-xs bg-ink/10 text-ink hover:bg-ink/15 transition"
    >
      {copied ? "已复制" : "复制"}
    </button>
  );
}

export function PromptOutput({ prompts, loading }: PromptOutputProps) {
  if (loading) {
    return (
      <div className="rounded-xl border border-ink/10 bg-white/60 p-8 text-center text-mute">
        正在生成文生图、图生图与视频提示词…
      </div>
    );
  }

  if (!prompts) {
    return (
      <div className="rounded-xl border border-ink/10 bg-white/60 p-8 text-center text-mute">
        填写需求与关键词后，点击「一键生成」获取提示词
      </div>
    );
  }

  const blocks = [
    { title: "文生图提示词", key: "text2img" as const, value: prompts.text2img },
    { title: "图生图提示词", key: "img2img" as const, value: prompts.img2img },
    { title: "视频生成提示词", key: "video" as const, value: prompts.video },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-1 lg:grid-cols-3">
      {blocks.map(({ title, value }) => (
        <div
          key={title}
          className="relative rounded-xl border border-ink/10 bg-white/60 p-4 shadow-sm"
        >
          <h3 className="font-medium text-ink mb-2 pr-16">{title}</h3>
          <pre className="whitespace-pre-wrap break-words text-sm text-ink/90 bg-paper/50 rounded-lg p-3 min-h-[120px]">
            {value || "—"}
          </pre>
          {value && <CopyButton text={value} />}
        </div>
      ))}
    </div>
  );
}
