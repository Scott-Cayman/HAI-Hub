import { DOCUMENT_ACCEPT, DOCUMENT_MAX_BYTES, isSupportedDocument } from "@/lib/document-formats";

export { DOCUMENT_ACCEPT };

export type DocumentParseJobView = {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  status: string;
  provider: string;
  modelVersion: string;
  progress: Record<string, unknown>;
  error?: string | null;
};

export async function parseDocument(file: File, onUpdate?: (job: DocumentParseJobView) => void) {
  if (!isSupportedDocument(file.name)) throw new Error("不支持此格式；请上传 PDF、Word、PPT、Excel、图片、HTML 或常见文本文件");
  if (file.size > DOCUMENT_MAX_BYTES) throw new Error("单个文件不能超过 200MB");
  const form = new FormData();
  form.set("file", file);
  let job = await requestJob("/api/document-parsing", { method: "POST", body: form });
  onUpdate?.(job);
  for (let attempt = 0; !["completed", "failed"].includes(job.status) && attempt < 360; attempt += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, 2_000));
    job = await requestJob(`/api/document-parsing/${job.id}`);
    onUpdate?.(job);
  }
  if (job.status === "failed") throw new Error(job.error || "文档解析失败");
  if (job.status !== "completed") throw new Error("文档解析时间过长，请稍后重试");
  return job;
}

export function documentParseStatus(job: DocumentParseJobView | null) {
  if (!job) return "等待上传";
  const stage = typeof job.progress.stage === "string" ? job.progress.stage : "正在处理";
  const extracted = Number(job.progress.extractedPages ?? 0);
  const total = Number(job.progress.totalPages ?? 0);
  return extracted > 0 && total > 0 ? `${stage} · ${extracted}/${total} 页` : stage;
}

async function requestJob(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = await response.json().catch(() => ({})) as DocumentParseJobView & { error?: string };
  if (!response.ok) throw new Error(payload.error || `文档解析请求失败（HTTP ${response.status}）`);
  return payload;
}
