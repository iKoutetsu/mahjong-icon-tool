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
