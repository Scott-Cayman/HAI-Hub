import { createRun, getWorkflow, publishWorkflow } from "@agenthub/db";
import { runtimeMode } from "@agenthub/shared";
import { routeError } from "@/lib/server";
export async function POST(request: Request) { try { const body = await request.json() as { projectId?: string; workflowId?: string }; if (!body.projectId || !body.workflowId) throw new Error("缺少 projectId 或 workflowId"); const workflow = await getWorkflow(body.workflowId); if (!workflow || workflow.projectId !== body.projectId) throw new Error("项目工作流不存在"); if (workflow.status === "draft") await publishWorkflow(workflow.versionId); const run = await createRun({ projectId: body.projectId, workflowVersionId: workflow.versionId, runtimeMode: runtimeMode() }); return Response.json({ runId: run.id }, { status: 202 }); } catch (error) { return routeError(error); } }

