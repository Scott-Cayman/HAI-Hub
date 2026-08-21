import { getLatestRunForProject, getProject, getWorkflowForProject, listCapabilities, listEmployees } from "@agenthub/db";
import { upgradeWorkflowToProjectManager } from "@agenthub/shared";
import { employeeCategory, isProjectManager } from "@/lib/employee-profile";
import { jsonNotFound, routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const [project, workflow, employees, capabilities, latestRun] = await Promise.all([getProject(id), getWorkflowForProject(id), listEmployees(), listCapabilities(), getLatestRunForProject(id)]);
    if (!project || !workflow) return jsonNotFound("项目工作流");
    const capByKey = new Map(capabilities.map((item) => [item.key, item]));
    const pmId = typeof workflow.definition.metadata?.projectManagerEmployeeId === "string" ? workflow.definition.metadata.projectManagerEmployeeId : undefined;
    const pm = employees.find((employee) => employee.id === pmId && employee.version) ?? employees.find((employee) => isProjectManager(employee) && employee.status === "active" && employee.version);
    const upgraded = upgradeWorkflowToProjectManager(workflow.definition, pm?.version ? { id: pm.id, versionId: pm.version.id, name: pm.name, role: pm.role } : undefined);
    return Response.json({
      project: { id: project.id, name: project.name, brief: project.brief, status: project.status },
      workflowId: workflow.workflowId,
      version: workflow.version,
      definition: upgraded.definition,
      latestRun: latestRun ? { id: latestRun.id, status: latestRun.status, currentNodeId: latestRun.currentNodeKey } : null,
      pmUpgradeRequired: upgraded.changed,
      employees: employees.map((item) => ({
        id: item.id,
        versionId: item.version?.id,
        name: item.name,
        role: item.role,
        description: item.bio,
        avatar: /^(https?:\/\/|\/api\/avatars\/)/.test(item.avatarSeed) ? item.avatarSeed : null,
        status: item.status,
        modelProvider: item.version?.modelProvider,
        modelId: item.version?.modelId,
        defaultTask: item.version?.defaultTask || item.role,
        outputRequirements: item.version?.outputRequirements,
        category: employeeCategory(item),
        isProjectManager: isProjectManager(item),
        capabilities: (item.version?.capabilityKeys ?? []).map((key) => ({ key, name: capByKey.get(key)?.name ?? key }))
      }))
    });
  } catch (error) {
    return routeError(error);
  }
}
