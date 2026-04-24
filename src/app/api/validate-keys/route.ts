import { NextRequest, NextResponse } from "next/server";
import { IMAGE_SERVICE } from "@/lib/davinci";

export const runtime = "nodejs";

// 向 Davinci 打一枪任务详情接口：
// - key 错 → 返回 401 Could not validate credentials
// - key 对 + task 不存在 → 返回 404（任何 2xx/3xx/404/422 都说明 key 通过鉴权）
async function checkDavinci(key: string): Promise<{ ok: boolean; error?: string }> {
  if (!key) return { ok: false, error: "未输入 Davinci API Key" };
  try {
    const res = await fetch(`${IMAGE_SERVICE}/api/tasks/_vm_probe_invalid_id_`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401 || res.status === 403) {
      const txt = await res.text().catch(() => "");
      return { ok: false, error: `Davinci 拒绝此 Key（${res.status}）${txt.includes("credentials") ? "：Key 无效或已过期" : ""}` };
    }
    // 其他任何状态（200/404/422/500 等）都说明 key 通过了鉴权层
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `无法连接 Davinci 服务：${msg}` };
  }
}

// 向 Learnings（OpenAI 兼容）打一枪 /models 接口
async function checkLearnings(key: string): Promise<{ ok: boolean; error?: string }> {
  if (!key) return { ok: false, error: "未输入 Learnings API Key" };
  const baseUrl = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: `Learnings 拒绝此 Key（${res.status}）：Key 无效或已过期` };
    }
    if (!res.ok) {
      return { ok: false, error: `Learnings 返回异常状态（${res.status}），请稍后重试` };
    }
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `无法连接 Learnings 服务：${msg}` };
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const davinciKey = typeof body?.davinciKey === "string" ? body.davinciKey.trim() : "";
    const openaiKey = typeof body?.openaiKey === "string" ? body.openaiKey.trim() : "";

    const [davinci, learnings] = await Promise.all([
      checkDavinci(davinciKey),
      checkLearnings(openaiKey),
    ]);

    return NextResponse.json({ davinci, learnings });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
