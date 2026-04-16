import { NextRequest, NextResponse } from "next/server";

const REFINE_SERVICE = process.env.REFINE_SERVICE_URL || "http://192.168.10.83:3000";

// POST /api/refine  → proxy to refine service batch submit
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const res = await fetch(`${REFINE_SERVICE}/api/batch/submit`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "代理请求失败" },
      { status: 500 },
    );
  }
}

// GET /api/refine?task=xxx  → proxy to refine service task poll
export async function GET(req: NextRequest) {
  const taskId = req.nextUrl.searchParams.get("task");
  if (!taskId) {
    return NextResponse.json({ error: "缺少 task 参数" }, { status: 400 });
  }
  try {
    const res = await fetch(`${REFINE_SERVICE}/api/task/${taskId}`);
    const data = await res.json();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { status: "error", error: err instanceof Error ? err.message : "代理请求失败" },
      { status: 500 },
    );
  }
}
