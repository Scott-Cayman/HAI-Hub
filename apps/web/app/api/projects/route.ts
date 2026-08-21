import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addManagerMessage, createProject, createWorkflow, getDocumentParseJob, getWorkflowForProject, listEmployees, listProjectsWithLatestRun, updateDocumentParseJob } from "@agenthub/db";
import { createRecommendedWorkflow, IDS, recommendedUnderstanding } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { routeError } from "@/lib/server";
import { isProjectManager } from "@/lib/employee-profile";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await listProjectsWithLatestRun();
    return Response.json(await Promise.all(rows.map(async ({ project, latestRun }) => {
      const workflow = await getWorkflowForProject(project.id);
      const total = workflow?.definition.nodes.filter((node) => node.enabled).length ?? 1;
      return { id: project.id, name: project.name, status: project.status, brief: project.brief, updatedAt: project.updatedAt, currentRunId: latestRun?.id ?? null, currentRunStatus: latestRun?.status ?? null, progress: latestRun ? Math.min(100, Math.round((latestRun.cursor / total) * 100)) : 8 };
    })));
  } catch (error) { return routeError(error); }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const name = z.string().trim().min(2).max(80).parse(form.get("name"));
    const pmEmployeeId = z.string().uuid().parse(form.get("pmEmployeeId"));
    let brief = z.string().trim().max(30_000).parse(form.get("brief") ?? "");
    const parseJobId = optionalUuid(form.get("parseJobId"));
    let briefStorageKey: string | undefined;
    let parseJob: Awaited<ReturnType<typeof getDocumentParseJob>> | undefined;
    if (form.get("file") instanceof File) throw new Error("补充资料必须先通过统一文档解析服务处理");
    if (parseJobId) {
      parseJob = await getDocumentParseJob(parseJobId);
      if (!parseJob || parseJob.ownerId !== IDS.user) throw new Error("找不到这份文档的解析记录");
      if (parseJob.status !== "completed" || !parseJob.parsedStorageKey) throw new Error(parseJob.error || "文档尚未解析完成");
      const uploads = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
      const parsed = new TextDecoder().decode((await uploads.get(parseJob.parsedStorageKey)).bytes).trim();
      if (parsed.length < 20) throw new Error("文档解析结果内容不足，请补充项目说明后重试");
      brief = brief ? `${brief}\n\n## 补充资料《${parseJob.sourceName}》\n\n${parsed}` : parsed;
      briefStorageKey = parseJob.sourceStorageKey;
    }
    if (brief.length < 20) throw new Error("请至少输入 20 个字的项目 Brief，或上传一份可解析的补充资料");
    const currentEmployees = await listEmployees();
    const selectedPm = currentEmployees.find((employee) => employee.id === pmEmployeeId && employee.status === "active" && employee.version && isProjectManager(employee));
    if (!selectedPm?.version) throw new Error("请选择一位当前在岗的 PM");
    const projectManager = { id: selectedPm.id, versionId: selectedPm.version.id, name: selectedPm.name, role: selectedPm.role };
    const understanding = recommendedUnderstanding(brief, selectedPm.name);
    const project = await createProject({ ownerId: IDS.user, name, brief, understanding, ...(briefStorageKey ? { briefStorageKey } : {}) });
    if (parseJob) await updateDocumentParseJob(parseJob.id, { projectId: project.id });
    const currentVersionByEmployee = new Map(currentEmployees.flatMap((item) => item.version ? [[item.id, item.version.id] as const] : []));
    const recommended = createRecommendedWorkflow(randomUUID(), projectManager);
    const workflow = await createWorkflow(project.id, { ...recommended, nodes: recommended.nodes.map((node) => node.assigneeEmployeeId ? { ...node, assigneeEmployeeVersionId: currentVersionByEmployee.get(node.assigneeEmployeeId) ?? node.assigneeEmployeeVersionId } : node) });
    await addManagerMessage({ projectId: project.id, role: "manager", messageType: "project_understanding", content: `我是本项目 PM「${selectedPm.name}」。我已理解“${name}”的目标，并组建了客户分析、项目分析、策略策划和视觉设计的基础项目组。请先在画布确认人员、汇报点和审稿会。`, metadata: { understanding, pmEmployeeId: selectedPm.id, pmEmployeeVersionId: selectedPm.version.id } });
    return Response.json({ id: project.id, workflowId: workflow.workflow.id }, { status: 201 });
  } catch (error) { return routeError(error); }
}

function optionalUuid(value: FormDataEntryValue | null) {
  const input = String(value ?? "").trim();
  return input ? z.string().uuid().parse(input) : undefined;
}
