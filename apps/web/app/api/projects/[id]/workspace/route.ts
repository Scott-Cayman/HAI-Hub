import { getLatestRunForProject, getProject, getWorkflowForProject, listCapabilities, listEmployees, listManagerMessages } from "@agenthub/db";
import { isEmployeeSoloWorkflow, upgradeWorkflowToProjectManager } from "@agenthub/shared";
import { employeeCategory, isProjectManager } from "@/lib/employee-profile";
import { jsonNotFound, routeError } from "@/lib/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const requestedRunId = new URL(request.url).searchParams.get("runId");
    const [project, workflow, employees, capabilities, latestRun, allManagerMessages] = await Promise.all([getProject(id), getWorkflowForProject(id), listEmployees(), listCapabilities(), getLatestRunForProject(id), listManagerMessages(id)]);
    if (!project || !workflow) return jsonNotFound("项目空间");
    const capByKey = new Map(capabilities.map((item) => [item.key, item.name]));
    const pmId = typeof workflow.definition.metadata?.projectManagerEmployeeId === "string" ? workflow.definition.metadata.projectManagerEmployeeId : undefined;
    const pm = employees.find((employee) => employee.id === pmId && employee.version) ?? employees.find((employee) => isProjectManager(employee) && employee.status === "active" && employee.version);
    const definition = isEmployeeSoloWorkflow(workflow.definition)
      ? workflow.definition
      : upgradeWorkflowToProjectManager(workflow.definition, pm?.version ? { id: pm.id, versionId: pm.version.id, name: pm.name, role: pm.role } : undefined).definition;
    return Response.json({
      project: { id: project.id, name: project.name, brief: project.brief, status: project.status },
      workflowId: workflow.workflowId,
      version: workflow.version,
      definition,
      latestRunId: latestRun?.id ?? null,
      employees: employees.map((item) => ({
        id: item.id,
        versionId: item.version?.id,
        name: item.name,
        role: item.role,
        avatar: /^(https?:\/\/|\/api\/avatars\/)/.test(item.avatarSeed) ? item.avatarSeed : null,
        status: item.status,
        modelProvider: item.version?.modelProvider,
        modelId: item.version?.modelId,
        defaultTask: item.version?.defaultTask || item.role,
        outputRequirements: item.version?.outputRequirements,
        category: employeeCategory(item),
        isProjectManager: isProjectManager(item),
        capabilities: (item.version?.capabilityKeys ?? []).map((key) => ({ key, name: capByKey.get(key) ?? key }))
      })),
      managerMessages: allManagerMessages.filter((item) => requestedRunId ? item.runId === requestedRunId || item.runId === null : item.runId === latestRun?.id || item.runId === null).map((item) => ({ id: item.id, role: item.role, content: item.content, messageType: item.messageType, createdAt: item.createdAt }))
    });
  } catch (error) {
    return routeError(error);
  }
}
