"use client";

import { useCallback, useRef } from "react";

interface ReferenceUploadProps {
  images: string[];
  onChange: (urls: string[]) => void;
}

export function ReferenceUpload({ images, onChange }: ReferenceUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files?.length) return;
      const newUrls: string[] = [];
      const rest = Array.from(files).slice(0, 10 - images.length);
      rest.forEach((file) => {
        if (!file.type.startsWith("image/")) return;
        const url = URL.createObjectURL(file);
        newUrls.push(url);
      });
      onChange([...images, ...newUrls].slice(0, 10));
      e.target.value = "";
    },
    [images, onChange]
  );

  const remove = useCallback(
    (index: number) => {
      const url = images[index];
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      onChange(images.filter((_, i) => i !== index));
    },
    [images, onChange]
  );

  return (
    <div className="rounded-xl border border-ink/10 bg-white/60 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <label className="text-sm font-medium text-ink">参考图</label>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleFile}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={images.length >= 10}
          className="text-sm px-3 py-1.5 rounded-md bg-ink/10 text-ink hover:bg-ink/15 disabled:opacity-50 transition"
        >
          上传图片（最多 10 张）
        </button>
      </div>
      <div className="flex flex-wrap gap-3">
        {images.map((url, i) => (
          <div
            key={i}
            className="relative w-24 h-24 rounded-lg overflow-hidden border border-ink/15 bg-ink/5 group"
          >
            <img
              src={url}
              alt={`参考 ${i + 1}`}
              className="w-full h-full object-cover"
            />
            <button
              type="button"
              onClick={() => remove(i)}
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-500/90 text-white text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
              aria-label="删除"
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-mute">
        上传的参考图会用于图生图与视频提示词生成时的风格参考（当前仅上传至本地，不发送到服务器）
      </p>
    </div>
  );
}
