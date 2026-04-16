"use client";

interface RequirementFormProps {
  requirement: string;
  keywords: string;
  colorTone: string;
  enhancedRequirement?: string;
  optimizedQuery?: string;
  onRequirementChange: (v: string) => void;
  onKeywordsChange: (v: string) => void;
  onColorToneChange: (v: string) => void;
  onEnhancedChange: (v: string) => void;
  onOptimizedChange: (v: string) => void;
  onComplete: () => void;
  onOptimize: () => void;
  loadingComplete: boolean;
  loadingOptimize: boolean;
}

export function RequirementForm({
  requirement,
  keywords,
  colorTone,
  enhancedRequirement,
  optimizedQuery,
  onRequirementChange,
  onKeywordsChange,
  onColorToneChange,
  onEnhancedChange,
  onOptimizedChange,
  onComplete,
  onOptimize,
  loadingComplete,
  loadingOptimize,
}: RequirementFormProps) {
  return (
    <div className="space-y-6 rounded-xl border border-ink/10 bg-white/60 p-6 shadow-sm">
      <div>
        <label className="block text-sm font-medium text-ink mb-1">
          需求描述
        </label>
        <textarea
          value={requirement}
          onChange={(e) => onRequirementChange(e.target.value)}
          placeholder="例如：赛博朋克风格的角色立绘，机械义肢与霓虹光效，近未来都市背景"
          className="w-full min-h-[100px] px-3 py-2 rounded-lg border border-ink/20 bg-paper/50 text-ink placeholder:text-mute resize-y"
          rows={3}
        />
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={onComplete}
            disabled={loadingComplete}
            className="text-sm px-3 py-1.5 rounded-md bg-ink/5 text-ink hover:bg-ink/10 disabled:opacity-50 transition"
          >
            {loadingComplete ? "AI 完善中…" : "AI 完善需求"}
          </button>
        </div>
        {enhancedRequirement != null && enhancedRequirement !== "" && (
          <div className="mt-3">
            <label className="block text-sm font-medium text-mute mb-1">
              完善后的需求
            </label>
            <textarea
              value={enhancedRequirement}
              onChange={(e) => onEnhancedChange(e.target.value)}
              className="w-full min-h-[80px] px-3 py-2 rounded-lg border border-ink/15 bg-amber-50/50 text-ink resize-y"
              rows={2}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-ink mb-1">
            关键词（逗号或空格分隔）
          </label>
          <input
            type="text"
            value={keywords}
            onChange={(e) => onKeywordsChange(e.target.value)}
            placeholder="cyberpunk, 机械, 霓虹, 都市"
            className="w-full px-3 py-2 rounded-lg border border-ink/20 bg-paper/50 text-ink placeholder:text-mute"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-ink mb-1">
            颜色 / 色调
          </label>
          <input
            type="text"
            value={colorTone}
            onChange={(e) => onColorToneChange(e.target.value)}
            placeholder="冷色调、霓虹粉蓝、高对比"
            className="w-full px-3 py-2 rounded-lg border border-ink/20 bg-paper/50 text-ink placeholder:text-mute"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2 mb-2">
          <label className="block text-sm font-medium text-ink">
            查询优化（基于需求与关键词）
          </label>
          <button
            type="button"
            onClick={onOptimize}
            disabled={loadingOptimize}
            className="text-sm px-3 py-1 rounded-md bg-ink/5 text-ink hover:bg-ink/10 disabled:opacity-50 transition"
          >
            {loadingOptimize ? "优化中…" : "优化查询"}
          </button>
        </div>
        {optimizedQuery != null && optimizedQuery !== "" && (
          <textarea
            value={optimizedQuery}
            onChange={(e) => onOptimizedChange(e.target.value)}
            placeholder="优化后的搜索/描述语句"
            className="w-full min-h-[60px] px-3 py-2 rounded-lg border border-ink/15 bg-sky-50/50 text-ink resize-y"
            rows={2}
          />
        )}
      </div>
    </div>
  );
}
