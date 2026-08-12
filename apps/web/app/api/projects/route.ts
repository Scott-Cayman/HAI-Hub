import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addManagerMessage, createProject, createWorkflow, getWorkflowForProject, listEmployees, listProjectsWithLatestRun } from "@agenthub/db";
import { createRecommendedWorkflow, IDS, recommendedUnderstanding } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { extractText, getDocumentProxy } from "unpdf";
import { routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await listProjectsWithLatestRun();
    return Response.json(await Promise.all(rows.map(async ({ project, latestRun }) => {
      const workflow = await getWorkflowForProject(project.id);
      const total = workflow?.definition.nodes.filter((node) => node.enabled).length ?? 1;
      return { id: project.id, name: project.name, status: project.status, brief: project.brief, updatedAt: project.updatedAt, currentRunStatus: latestRun?.status ?? null, progress: latestRun ? Math.min(100, Math.round((latestRun.cursor / total) * 100)) : 8 };
    })));
  } catch (error) { return routeError(error); }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const name = z.string().trim().min(2).max(80).parse(form.get("name"));
    let brief = z.string().trim().max(30_000).parse(form.get("brief") ?? "");
    const file = form.get("file");
    let briefStorageKey: string | undefined;
    if (file instanceof File && file.size > 0) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) throw new Error("第一版仅支持 PDF 附件");
      if (file.size > 10 * 1024 * 1024) throw new Error("PDF 不能超过 10MB");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const uploads = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
      briefStorageKey = `${randomUUID()}/${file.name.replace(/[^\p{L}\p{N}._-]/gu, "-")}`;
      await uploads.put({ key: briefStorageKey, bytes, contentType: "application/pdf" });
      try {
        const pdf = await getDocumentProxy(bytes);
        if (pdf.numPages > 80) throw new Error("PDF 页数不能超过 80 页");
        const extracted = await extractText(pdf, { mergePages: true });
        const pdfText = extracted.text.replace(/\s+/g, " ").trim().slice(0, 24_000);
        if (pdfText.length >= 20) brief = brief ? `${brief}\n\n附件《${file.name}》摘录：\n${pdfText}` : pdfText;
      } catch (error) {
        if (error instanceof Error && error.message.includes("80 页")) throw error;
        if (brief.length < 20) throw new Error("无法从这份 PDF 提取文字，请补充一段项目说明后重试");
      }
    }
    if (brief.length < 20) throw new Error("请至少输入 20 个字的项目 Brief，或上传一份 PDF");
    const understanding = recommendedUnderstanding(brief);
    const project = await createProject({ ownerId: IDS.user, name, brief, understanding, ...(briefStorageKey ? { briefStorageKey } : {}) });
    const currentEmployees = await listEmployees();
    const currentVersionByEmployee = new Map(currentEmployees.flatMap((item) => item.version ? [[item.id, item.version.id] as const] : []));
    const recommended = createRecommendedWorkflow(randomUUID());
    const workflow = await createWorkflow(project.id, { ...recommended, nodes: recommended.nodes.map((node) => node.assigneeEmployeeId ? { ...node, assigneeEmployeeVersionId: currentVersionByEmployee.get(node.assigneeEmployeeId) ?? node.assigneeEmployeeVersionId } : node) });
    await addManagerMessage({ projectId: project.id, role: "manager", messageType: "project_understanding", content: `我已理解“${name}”的目标，并推荐了 Manager、策划师 A、设计师 A 组成的项目团队。请先在画布确认每个环节。`, metadata: { understanding } });
    return Response.json({ id: project.id, workflowId: workflow.workflow.id }, { status: 201 });
  } catch (error) { return routeError(error); }
}
