import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createArtifact, getDocumentParseJob, getProject, listArtifacts, updateDocumentParseJob } from "@agenthub/db";
import { IDS } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { documentMimeType } from "@/lib/document-formats";
import { toPublicArtifact } from "@/lib/public-artifact";
import { routeError } from "@/lib/server";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const runId = new URL(request.url).searchParams.get("runId") ?? undefined;
  return Response.json({ data: (await listArtifacts(id, runId)).map(toPublicArtifact) });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: projectId } = await context.params;
    if (!await getProject(projectId)) return Response.json({ error: "项目不存在" }, { status: 404 });
    const form = await request.formData();
    if (form.get("file") instanceof File) return Response.json({ error: "项目资料必须先通过统一文档解析服务处理" }, { status: 400 });
    const parseJobId = z.string().uuid().parse(form.get("parseJobId"));
    const parseJob = await getDocumentParseJob(parseJobId);
    if (!parseJob || parseJob.ownerId !== IDS.user) return Response.json({ error: "找不到这份文档的解析记录" }, { status: 404 });
    if (parseJob.status !== "completed" || !parseJob.parsedStorageKey) return Response.json({ error: parseJob.error || "文档尚未解析完成" }, { status: 409 });
    const runId = String(form.get("runId") ?? "").trim() || null;
    const title = String(form.get("title") ?? parseJob.sourceName).trim().slice(0, 160) || parseJob.sourceName;
    const extension = safeExtension(parseJob.sourceName);
    const storageKey = `${projectId}/${runId ?? "uploads"}/upload-${randomUUID()}${extension}`;
    const uploadStorage = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
    const [{ bytes }, { bytes: parsedBytes }] = await Promise.all([uploadStorage.get(parseJob.sourceStorageKey), uploadStorage.get(parseJob.parsedStorageKey)]);
    const parsedDocumentText = new TextDecoder().decode(parsedBytes).trim();
    const mimeType = documentMimeType(parseJob.sourceName, parseJob.sourceMimeType);
    await new LocalObjectStorageAdapter().put({ key: storageKey, bytes, contentType: mimeType });
    const artifact = await createArtifact({
      projectId,
      runId,
      nodeRunId: null,
      title,
      artifactType: artifactType(mimeType, parseJob.sourceName),
      content: {
        fileName: parseJob.sourceName,
        size: parseJob.sourceSize,
        uploadedBy: "human",
        summary: `已通过统一文档解析服务完成《${parseJob.sourceName}》的内容提取，可供项目 AI 使用。`,
        parsedDocumentText,
        documentParsing: { jobId: parseJob.id, status: "completed", modelVersion: parseJob.modelVersion },
        isMock: false
      },
      storageKey,
      mimeType,
      inputArtifactIds: []
    });
    await updateDocumentParseJob(parseJob.id, { projectId });
    return Response.json(toPublicArtifact(artifact), { status: 201 });
  } catch (error) { return routeError(error); }
}

function safeExtension(name: string) {
  const match = /\.[a-z0-9]{1,8}$/i.exec(name);
  return match ? match[0].toLowerCase() : "";
}

function artifactType(type: string, name: string) {
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (type.includes("spreadsheet") || /\.xlsx?$/i.test(name)) return "spreadsheet";
  if (type.includes("wordprocessing") || /\.docx?$/i.test(name)) return "document";
  if (type.includes("presentation") || /\.pptx?$/i.test(name)) return "presentation";
  if (type.startsWith("text/") || /\.(?:txt|md|csv|json|xml|ya?ml|html)$/i.test(name)) return "document";
  return "file";
}
