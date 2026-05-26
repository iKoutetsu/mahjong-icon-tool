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
import { NextRequest, NextResponse } from "next/server";

const REFINE_SERVICE = process.env.REFINE_SERVICE_URL || "http://localhost:3001";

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
