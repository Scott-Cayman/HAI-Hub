import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function routeError(error: unknown) {
  if (error instanceof ZodError) return NextResponse.json({ error: "提交内容没有通过校验", issues: error.issues }, { status: 400 });
  const message = error instanceof Error ? error.message : "服务器暂时无法完成请求";
  if (message === "WORKFLOW_CONFLICT") return NextResponse.json({ error: "工作流已经被更新，请刷新后再试。" }, { status: 409 });
  if (message.includes("不存在")) return NextResponse.json({ error: message }, { status: 404 });
  console.error("[api]", error);
  return NextResponse.json({ error: message }, { status: 500 });
}

export function jsonNotFound(label = "资源") { return NextResponse.json({ error: `${label}不存在` }, { status: 404 }); }

