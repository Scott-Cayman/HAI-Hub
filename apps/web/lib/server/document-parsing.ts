import { randomUUID } from "node:crypto";
import JSZip from "jszip";
import { createDocumentParseJob, getDocumentParseJob, updateDocumentParseJob } from "@agenthub/db";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { DOCUMENT_MAX_BYTES, documentExtension, documentMimeType, documentParsingMode, isImageDocument } from "@/lib/document-formats";

const terminalStates = new Set(["completed", "failed"]);
const storage = () => new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);

export async function submitDocumentForParsing(file: File, ownerId: string) {
  const mode = documentParsingMode(file.name);
  if (mode === "unsupported") throw new Error("不支持此文件格式；请上传 PDF、Word、PPT、Excel、常见图片、HTML、TXT、Markdown、CSV、JSON、XML 或 YAML");
  if (file.size <= 0) throw new Error("文件内容为空");
  if (file.size > DOCUMENT_MAX_BYTES) throw new Error("单个文件不能超过 200MB");
  const id = randomUUID();
  const sourceName = safeFileName(file.name);
  const sourceMimeType = documentMimeType(sourceName, file.type);
  const sourceStorageKey = `document-parsing/${id}/source-${sourceName}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  await storage().put({ key: sourceStorageKey, bytes, contentType: sourceMimeType });
  let job = await createDocumentParseJob({
    id,
    ownerId,
    sourceName,
    sourceMimeType,
    sourceSize: file.size,
    sourceStorageKey,
    provider: mode === "local_text" ? "internal" : "mineru",
    providerDataId: id,
    modelVersion: mode === "local_text" ? "utf-8" : modelVersion(sourceName),
    status: "uploaded",
    progress: { stage: "文件已安全保存" }
  });
  try {
    if (mode === "local_text") {
      const markdown = new TextDecoder("utf-8").decode(bytes).replaceAll("\u0000", "").trim();
      if (!markdown) throw new Error("文件没有可读取的文本内容");
      const parsedStorageKey = `document-parsing/${id}/parsed.md`;
      await storage().put({ key: parsedStorageKey, bytes: new TextEncoder().encode(markdown), contentType: "text/markdown; charset=utf-8" });
      return updateDocumentParseJob(id, { status: "completed", parsedStorageKey, progress: { stage: "解析完成", characters: markdown.length } });
    }
    const token = process.env.MINERU_API_TOKEN?.trim();
    if (!token) throw new Error("MinerU 精确解析服务尚未配置");
    const response = await fetch(`${apiBase()}/file-urls/batch`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        files: [{ name: sourceName, data_id: id, is_ocr: isImageDocument(sourceName) || /\.pdf$/i.test(sourceName) }],
        model_version: modelVersion(sourceName),
        enable_formula: true,
        enable_table: true,
        language: process.env.MINERU_LANGUAGE?.trim() || "ch"
      }),
      signal: AbortSignal.timeout(30_000)
    });
    const payload = await mineruJson(response, "创建解析任务失败");
    const batchId = stringAt(payload, "data", "batch_id");
    const uploadUrl = arrayAt(payload, "data", "file_urls")[0];
    if (!batchId || typeof uploadUrl !== "string") throw new Error("MinerU 未返回有效的上传地址");
    const upload = await fetch(uploadUrl, { method: "PUT", body: Buffer.from(bytes), signal: AbortSignal.timeout(180_000) });
    if (!upload.ok) throw new Error(`向 MinerU 上传文件失败（HTTP ${upload.status}）`);
    job = await updateDocumentParseJob(id, { providerTaskId: batchId, status: "submitted", progress: { stage: "已提交精确解析，等待排队" } });
    return job;
  } catch (error) {
    const message = error instanceof Error ? error.message : "文档解析提交失败";
    await updateDocumentParseJob(id, { status: "failed", error: message, progress: { stage: "解析失败" } });
    throw error;
  }
}

export async function refreshDocumentParseJob(id: string, ownerId: string) {
  const current = await getDocumentParseJob(id);
  if (!current || current.ownerId !== ownerId) return null;
  if (terminalStates.has(current.status) || current.provider !== "mineru") return current;
  if (!current.providerTaskId) return updateDocumentParseJob(id, { status: "failed", error: "解析任务缺少 MinerU 批次编号" });
  const token = process.env.MINERU_API_TOKEN?.trim();
  if (!token) return updateDocumentParseJob(id, { status: "failed", error: "MinerU 精确解析服务尚未配置" });
  try {
    const response = await fetch(`${apiBase()}/extract-results/batch/${encodeURIComponent(current.providerTaskId)}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(30_000)
    });
    const payload = await mineruJson(response, "查询解析进度失败");
    const results = arrayAt(payload, "data", "extract_result");
    const result = results.find((item) => record(item).data_id === current.providerDataId) ?? results[0];
    if (!result) return updateDocumentParseJob(id, { status: "pending", progress: { stage: "等待 MinerU 接收文件" } });
    const item = record(result);
    const state = String(item.state ?? "pending");
    const extracted = record(item.extract_progress);
    if (state === "failed") return updateDocumentParseJob(id, { status: "failed", error: String(item.err_msg ?? "MinerU 解析失败"), progress: { stage: "解析失败" } });
    if (state !== "done") return updateDocumentParseJob(id, {
      status: normalizeState(state),
      progress: { stage: stateLabel(state), extractedPages: numberValue(extracted.extracted_pages), totalPages: numberValue(extracted.total_pages) }
    });
    const zipUrl = String(item.full_zip_url ?? "");
    if (!zipUrl) return updateDocumentParseJob(id, { status: "failed", error: "MinerU 未返回解析结果文件" });
    const markdown = await downloadMarkdown(zipUrl);
    const parsedStorageKey = `document-parsing/${id}/parsed.md`;
    await storage().put({ key: parsedStorageKey, bytes: new TextEncoder().encode(markdown), contentType: "text/markdown; charset=utf-8" });
    return updateDocumentParseJob(id, { status: "completed", parsedStorageKey, error: null, progress: { stage: "解析完成", characters: markdown.length, totalPages: numberValue(extracted.total_pages) } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "查询解析进度失败";
    return updateDocumentParseJob(id, { status: "failed", error: message, progress: { stage: "解析失败" } });
  }
}

export function publicDocumentParseJob(job: NonNullable<Awaited<ReturnType<typeof getDocumentParseJob>>>) {
  return { id: job.id, fileName: job.sourceName, mimeType: job.sourceMimeType, size: job.sourceSize, status: job.status, provider: job.provider, modelVersion: job.modelVersion, progress: job.progress, error: job.error, createdAt: job.createdAt, updatedAt: job.updatedAt };
}

async function downloadMarkdown(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("MinerU 返回了不安全的结果地址");
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`下载 MinerU 解析结果失败（HTTP ${response.status}）`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > 300 * 1024 * 1024) throw new Error("MinerU 解析结果压缩包超过 300MB 安全上限");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 300 * 1024 * 1024) throw new Error("MinerU 解析结果压缩包超过 300MB 安全上限");
  const zip = await JSZip.loadAsync(bytes);
  const file = Object.values(zip.files).find((entry) => !entry.dir && /(^|\/)full\.md$/i.test(entry.name));
  if (!file) throw new Error("MinerU 结果中缺少 full.md");
  const markdown = (await file.async("string")).trim();
  if (!markdown) throw new Error("MinerU 返回的 Markdown 内容为空");
  return markdown;
}

async function mineruJson(response: Response, prefix: string) {
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || Number(payload.code ?? -1) !== 0) throw new Error(`${prefix}：${String(payload.msg ?? `HTTP ${response.status}`)}`);
  return payload;
}

function apiBase() { return (process.env.MINERU_API_BASE_URL?.trim() || "https://mineru.net/api/v4").replace(/\/+$/, ""); }
function modelVersion(name: string) { return documentExtension(name) === "html" ? "MinerU-HTML" : process.env.MINERU_MODEL_VERSION?.trim() || "vlm"; }
function safeFileName(value: string) { const cleaned = value.normalize("NFKC").replace(/[^\p{L}\p{N}._-]/gu, "-").replace(/-+/g, "-").slice(-160); return cleaned || `document-${randomUUID()}.pdf`; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function stringAt(value: unknown, ...path: string[]) { let current: unknown = value; for (const key of path) current = record(current)[key]; return typeof current === "string" ? current : ""; }
function arrayAt(value: unknown, ...path: string[]): unknown[] { let current: unknown = value; for (const key of path) current = record(current)[key]; return Array.isArray(current) ? current : []; }
function numberValue(value: unknown) { const number = Number(value); return Number.isFinite(number) && number >= 0 ? number : 0; }
function normalizeState(value: string) { return ({ "waiting-file": "submitted", pending: "pending", running: "running", converting: "converting" } as Record<string, string>)[value] ?? "pending"; }
function stateLabel(value: string) { return ({ "waiting-file": "等待文件进入解析队列", pending: "正在排队", running: "正在精确解析", converting: "正在生成结构化结果" } as Record<string, string>)[value] ?? "正在处理"; }
