import { NextResponse } from "next/server";
import type { NextRequest, NextFetchEvent } from "next/server";

// 访客记录: 每次"页面访问"非阻塞上报给本机监控台 (看门狗 :3030)。
// - 只记录真正的页面打开 (document 请求), 不记录静态资源 / xhr / api。
// - fire-and-forget: 用 event.waitUntil 在后台发, 不给页面加载增加任何等待。
// - 监控台 /api/visit 只接受本机来源, 所以这条上报永远来自本服务器自身 (127.0.0.1)。
// - 任何异常都吞掉, 绝不影响页面正常打开。

const WATCHDOG_VISIT_URL = "http://127.0.0.1:3030/api/visit";

export function middleware(request: NextRequest, event: NextFetchEvent) {
  try {
    const dest = request.headers.get("sec-fetch-dest");
    const accept = request.headers.get("accept") || "";
    const isDocument =
      request.method === "GET" &&
      (dest === "document" || (!dest && accept.includes("text/html")));

    if (isDocument) {
      const xff = request.headers.get("x-forwarded-for") || "";
      const ip =
        xff.split(",")[0].trim() ||
        request.headers.get("x-real-ip") ||
        (request as unknown as { ip?: string }).ip ||
        "unknown";

      const payload = JSON.stringify({
        ip,
        path: request.nextUrl.pathname,
        ua: request.headers.get("user-agent") || "",
        ref: request.headers.get("referer") || "",
      });

      event.waitUntil(
        fetch(WATCHDOG_VISIT_URL, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: payload,
        }).catch(() => {}),
      );
    }
  } catch {
    // 记录失败绝不影响页面
  }
  return NextResponse.next();
}

export const config = {
  // 排除静态资源 / 图片 / favicon / api, 只对页面路由生效
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
