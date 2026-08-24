import { randomUUID } from "node:crypto";
import { z } from "zod";
import { preflightWorkflow } from "@agenthub/agent-os";
import {
  addManagerMessage,
  createProject,
  createRun,
  createWorkflow,
  getDocumentParseJob,
  getEmployee,
  listCapabilities,
  publishWorkflow,
  updateDocumentParseJob
} from "@agenthub/db";
import { createEmployeeSoloWorkflow, IDS, runtimeMode } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { routeError } from "@/lib/server";

const inputSchema = z.object({
  instruction: z.string().trim().min(4).max(8_000),
  capabilityKeys: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).max(12).default([]),
  parseJobId: z.string().uuid().optional()
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const input = inputSchema.parse(await request.json());
    const [employee, capabilities] = await Promise.all([getEmployee(id), listCapabilities()]);
    if (!employee?.version) throw new Error("员工不存在或尚未发布可执行版本");
    if (employee.status !== "active") throw new Error("只有在岗员工可以单独执行任务");

    const equipped = new Set(employee.version.capabilityKeys);
    const enabled = new Set(capabilities.filter((item) => item.enabled).map((item) => item.key));
    const selectedCapabilities = [...new Set(input.capabilityKeys)];
    const unavailable = selectedCapabilities.filter((key) => !equipped.has(key) || !enabled.has(key));
    if (unavailable.length) throw new Error(`员工未装备或系统未启用以下能力：${unavailable.join("、")}`);

    let brief = input.instruction;
    let briefStorageKey: string | undefined;
    let parseJob: Awaited<ReturnType<typeof getDocumentParseJob>> | undefined;
    if (input.parseJobId) {
      parseJob = await getDocumentParseJob(input.parseJobId);
      if (!parseJob || parseJob.ownerId !== IDS.user) throw new Error("找不到这份文档的解析记录");
      if (parseJob.status !== "completed" || !parseJob.parsedStorageKey) throw new Error(parseJob.error || "文档尚未解析完成");
      const uploads = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
      const parsed = new TextDecoder().decode((await uploads.get(parseJob.parsedStorageKey)).bytes).trim();
      if (parsed) brief = `${brief}\n\n## 用户附件《${parseJob.sourceName}》\n\n${parsed}`.slice(0, 30_000);
      briefStorageKey = parseJob.sourceStorageKey;
    }

    const taskName = employee.version.defaultTask || employee.role;
    const understanding = {
      projectType: "AI 员工单独任务",
      background: brief.slice(0, 600),
      objectives: [input.instruction],
      targetAudience: ["任务发起人"],
      deliverables: [employee.version.outputRequirements || `${taskName}真实成果`],
      constraints: ["仅由指定员工执行", "必须使用真实模型与已装备能力", "产出物需要可预览并可追溯"],
      recommendedEmployees: [employee.name],
      recommendedWorkflow: [taskName, "交付结果"]
    };
    const project = await createProject({
      ownerId: IDS.user,
      name: `单独任务 · ${employee.name} · ${new Date().toLocaleDateString("zh-CN")}`.slice(0, 80),
      brief,
      understanding,
      ...(briefStorageKey ? { briefStorageKey } : {})
    });
    if (parseJob) await updateDocumentParseJob(parseJob.id, { projectId: project.id });

    const definition = createEmployeeSoloWorkflow(randomUUID(), {
      id: employee.id,
      versionId: employee.version.id,
      name: employee.name,
      role: employee.role,
      defaultTask: taskName,
      outputRequirements: employee.version.outputRequirements,
      capabilityKeys: employee.version.capabilityKeys
    }, input.instruction, selectedCapabilities);
    const workflow = await createWorkflow(project.id, definition);
    const preflight = preflightWorkflow(definition, {
      employees: [{ id: employee.id, versionId: employee.version.id, status: employee.status, capabilityKeys: employee.version.capabilityKeys }]
    });
    if (!preflight.executable) throw new Error(`单员工任务预检未通过：${preflight.issues.filter((item) => item.severity === "error").map((item) => item.message).join("；")}`);
    await publishWorkflow(workflow.version.id);
    const run = await createRun({ projectId: project.id, workflowVersionId: workflow.version.id, runtimeMode: runtimeMode() });
    await addManagerMessage({ projectId: project.id, runId: run.id, role: "human", messageType: "solo_task", content: input.instruction, metadata: { solo: true, employeeId: employee.id, capabilityKeys: selectedCapabilities } });
    await addManagerMessage({ projectId: project.id, runId: run.id, role: "manager", messageType: "solo_task_acknowledged", content: `我是${employee.name}。任务和${selectedCapabilities.length ? ` ${selectedCapabilities.length} 项指定能力` : "当前模型配置"}已收到，现在开始执行；成果完成后会直接进入交付结果。`, metadata: { solo: true, employeeId: employee.id } });
    return Response.json({
      projectId: project.id,
      workflowId: workflow.workflow.id,
      runId: run.id,
      workspaceUrl: `/projects/${project.id}/workspace?run=${run.id}`,
      preflight
    }, { status: 201 });
  } catch (error) {
    return routeError(error);
  }
}
