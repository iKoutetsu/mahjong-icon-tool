import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type TaskResponse = {
  success?: boolean;
  task_id?: string;
  task_ids?: string[];
  batch_id?: string;
};

type PollImage = { image_url: string; image_role?: string };
type PollResult = { status?: string; error_message?: string; images?: PollImage[] };

export type ProgressCallback = (percent: number, label: string) => void;

export const IMAGE_SERVICE = process.env.LOCAL_IMAGE_BASE_URL || "http://davinci.lexinshengwen.com";
export const GENERATED_DIR = path.join(process.cwd(), "generated");

function getDavinciApiKey(apiKey?: string) {
  const key = apiKey?.trim() || process.env.DAVINCI_API_KEY?.trim();
  if (!key || key.includes("...")) return null;
  if (!/^[\x20-\x7e]+$/.test(key)) {
    throw new Error("API Key 格式不正确，请检查是否误输入了中文或特殊字符。");
  }
  return key;
}

function getDavinciCookieFallback() {
  return process.env.DAVINCI_COOKIE?.trim() || "";
}

export function getDavinciHeaders(davinciApiKey?: string) {
  const headers: Record<string, string> = {};
  const key = getDavinciApiKey(davinciApiKey);
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    return headers;
  }
  const cookie = getDavinciCookieFallback();
  if (cookie) headers.Cookie = cookie;
  return headers;
}

export function decodeDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const [, mime, base64] = match;
  const ext = mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return { buffer: Buffer.from(base64, "base64"), mime, filename: `reference.${ext}` };
}

export async function pollTask(
  taskId: string,
  davinciApiKey?: string,
  onProgress?: ProgressCallback,
  progressMin = 0,
  progressMax = 100,
  timeoutMs = 300000,
): Promise<string[]> {
  const headers = getDavinciHeaders(davinciApiKey);
  const start = Date.now();
  const interval = 3000;
  const maxPolls = Math.floor(timeoutMs / interval);
  let pollCount = 0;
  let consecutiveErrors = 0;

  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${IMAGE_SERVICE}/api/tasks/${taskId}`, { headers, cache: "no-store" });
    if (!res.ok) {
      consecutiveErrors++;
      if (consecutiveErrors > 10) throw new Error(`查询任务状态失败: ${res.status}`);
      await new Promise((r) => setTimeout(r, interval));
      continue;
    }
    consecutiveErrors = 0;
    const d = (await res.json()) as PollResult;
    pollCount++;
    if (onProgress) {
      const ratio = Math.min(pollCount / maxPolls, 0.95);
      const p = Math.round(progressMin + (progressMax - progressMin) * ratio);
      onProgress(p, "Nano-Pro 生图中…");
    }
    if (d.status === "completed") {
      return (d.images ?? []).filter((img) => img.image_role === "OUTPUT").map((img) => img.image_url);
    }
    if (d.status === "failed" || d.status === "error") {
      throw new Error(d.error_message || "生图失败");
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error("生图超时");
}

export async function downloadAndSave(url: string, prefix: string, davinciApiKey?: string) {
  const headers: Record<string, string> = {};
  if (url.includes(new URL(IMAGE_SERVICE).hostname)) {
    Object.assign(headers, getDavinciHeaders(davinciApiKey));
  }
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`下载图片失败: ${res.status}`);
  const ct = res.headers.get("content-type") || "image/png";
  const ext = ct.includes("jpeg") || ct.includes("jpg") ? ".jpg" : ct.includes("webp") ? ".webp" : ".png";
  const bytes = Buffer.from(await res.arrayBuffer());
  await mkdir(GENERATED_DIR, { recursive: true });
  const filename = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
  await writeFile(path.join(GENERATED_DIR, filename), bytes);
  return `/api/generated/${filename}`;
}

export async function removeBackground(localPath: string, davinciApiKey?: string): Promise<string | null> {
  try {
    const absPath = path.join(GENERATED_DIR, path.basename(localPath));
    const imgBuf = await readFile(absPath);
    const fd = new FormData();
    const ab = imgBuf.buffer.slice(imgBuf.byteOffset, imgBuf.byteOffset + imgBuf.byteLength) as ArrayBuffer;
    fd.set("images", new Blob([ab], { type: "image/png" }), "input.png");
    fd.set("metadata", JSON.stringify({ asset_id: "remove-bg", parameters: {} }));
    fd.set("is_batch", "false");
    const headers = getDavinciHeaders(davinciApiKey);
    const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, { method: "POST", body: fd, headers, cache: "no-store" });
    if (!res.ok) throw new Error(`抠图任务提交失败: ${res.status}`);
    const d = (await res.json()) as TaskResponse;
    const taskId = d.task_id || d.task_ids?.[0];
    if (!taskId) throw new Error("未获取到抠图任务 ID");
    const urls = await pollTask(taskId, davinciApiKey, undefined, 0, 100, 120000);
    if (!urls.length) throw new Error("抠图未返回图片");
    return await downloadAndSave(urls[0], `cutout-${taskId}`, davinciApiKey);
  } catch (err) {
    console.warn(`[removeBackground] 抠图失败: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

export async function createNanoProTaskWithRef(
  refBuffer: Buffer,
  refMime: string,
  refFilename: string,
  prompt: string,
  aspectRatio: "1:1" | "3:2" | "16:9",
  resolution: "1K" | "2K",
  davinciApiKey?: string,
) {
  const fd = new FormData();
  const ab = refBuffer.buffer.slice(refBuffer.byteOffset, refBuffer.byteOffset + refBuffer.byteLength) as ArrayBuffer;
  fd.set("images", new Blob([ab], { type: refMime }), refFilename);
  fd.set("metadata", JSON.stringify({ asset_id: "nano-pro", prompt, aspect_ratio: aspectRatio, resolution }));
  const headers = getDavinciHeaders(davinciApiKey);
  const res = await fetch(`${IMAGE_SERVICE}/api/create-task`, { method: "POST", body: fd, headers, cache: "no-store" });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`提交 Nano-Pro 任务失败 (${res.status}): ${txt.slice(0, 200)}`);
  }
  const d = (await res.json()) as TaskResponse;
  const taskId = d.task_id || d.task_ids?.[0];
  if (!taskId) throw new Error("未获取到 Nano-Pro 任务 ID");
  return taskId;
}
