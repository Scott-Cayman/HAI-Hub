import { preflightWorkflow } from "@agenthub/agent-os";
import { createRun, getLatestRunForProject, getWorkflow, listEmployees, publishWorkflow } from "@agenthub/db";
import { runtimeMode } from "@agenthub/shared";
import { isActiveRunStatus, projectEntryHref } from "@/lib/run-navigation";
import { routeError } from "@/lib/server";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { projectId?: string; workflowId?: string };
    if (!body.projectId || !body.workflowId) throw new Error("缺少 projectId 或 workflowId");

    const workflow = await getWorkflow(body.workflowId);
    if (!workflow || workflow.projectId !== body.projectId) throw new Error("项目工作流不存在");

    const latestRun = await getLatestRunForProject(body.projectId);
    if (latestRun && isActiveRunStatus(latestRun.status)) {
      return Response.json({
        error: "该项目已有正在执行或等待处理的运行，请返回执行现场继续操作",
        runId: latestRun.id,
        status: latestRun.status,
        workspaceUrl: projectEntryHref(body.projectId, latestRun.id)
      }, { status: 409 });
    }

    const employees = await listEmployees();
    const preflight = preflightWorkflow(workflow.definition, {
      employees: employees.map((employee) => ({
        id: employee.id,
        versionId: employee.version?.id,
        status: employee.status,
        capabilityKeys: employee.version?.capabilityKeys ?? []
      }))
    });
    if (!preflight.executable) return Response.json({ error: "工作流预检未通过，运行未创建", preflight }, { status: 422 });
    if (workflow.status === "draft") await publishWorkflow(workflow.versionId);

    const run = await createRun({ projectId: body.projectId, workflowVersionId: workflow.versionId, runtimeMode: runtimeMode() });
    return Response.json({ runId: run.id, preflight }, { status: 202 });
  } catch (error) {
    return routeError(error);
  }
}
