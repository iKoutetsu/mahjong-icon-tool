// ⚠ 节日主页专属 — 从对应位置的节日麻将 API 完整复制而来.
//
// 这个文件跟节日麻将的同名 API 完全隔离:
//   - 路径不同 (/api/festival-home/* vs /api/*)
//   - 改本文件不影响节日麻将 API, 反之亦然
//   - 通用 bug 修复需要两边各改一遍, 不要假设它们自动同步
//
// 共享依赖 (@/lib/*, @/app/merge-studio/*) 保持引用同一份, 这是有意的设计
// (lib 层稳定, 业务面板各自演化).
//
// 复制时间: 2026-05-19, 来源见 git log.
import { NextRequest } from "next/server";

const IMAGE_SERVICE_BASE_URL =
  process.env.LOCAL_IMAGE_BASE_URL || "http://davinci.lexinshengwen.com";

export async function GET(req: NextRequest) {
  const taskId = req.nextUrl.searchParams.get("taskId")?.trim();
  const file = req.nextUrl.searchParams.get("file")?.trim();
  const shouldDownload = req.nextUrl.searchParams.get("download") === "1";

  if (!taskId || !file) {
    return new Response("缺少图片参数", { status: 400 });
  }

  const upstreamUrl = `${IMAGE_SERVICE_BASE_URL}/result-image/${encodeURIComponent(
    taskId,
  )}/${encodeURIComponent(file)}`;

  const response = await fetch(upstreamUrl, { cache: "no-store" });
  if (!response.ok) {
    return new Response("图片读取失败", { status: response.status });
  }

  const contentType = response.headers.get("content-type") || "image/png";
  const headers = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });

  if (shouldDownload) {
    headers.set("Content-Disposition", `attachment; filename="${file}"`);
  }

  return new Response(response.body, {
    status: 200,
    headers,
  });
}
