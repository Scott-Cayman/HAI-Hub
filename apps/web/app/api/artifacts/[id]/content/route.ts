import { getArtifact } from "@agenthub/db";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { sanitizeArtifactContentForPresentation } from "@agenthub/shared";
import { jsonNotFound, routeError } from "@/lib/server";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const artifact = await getArtifact((await params).id);
    if (!artifact) return jsonNotFound("成果文件");
    const isJson = artifact.mimeType?.includes("json") || artifact.storageKey?.endsWith(".json") || artifact.artifactType === "web_search_evidence";
    if (isJson) {
      const bytes = new TextEncoder().encode(JSON.stringify(sanitizeArtifactContentForPresentation(artifact.content, artifact.artifactType), null, 2));
      const disposition = new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline";
      return new Response(bytes, { headers: { "content-type": "application/json; charset=utf-8", "content-length": String(bytes.byteLength), "cache-control": "private, max-age=300", "content-disposition": `${disposition}; filename="artifact-${artifact.id}.json"` } });
    }
    if (!artifact.storageKey) return jsonNotFound("成果文件");
    const storage = new LocalObjectStorageAdapter();
    const metadata = await storage.metadata(artifact.storageKey);
    const contentType = artifact.mimeType ?? metadata.contentType;
    const range = parseRange(request.headers.get("range"), metadata.size);
    const url = new URL(request.url);
    const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
    const common = {
      "accept-ranges": "bytes",
      "content-type": contentType,
      "cache-control": "private, max-age=3600",
      "content-disposition": `${disposition}; filename="artifact-${artifact.id}.${extension(contentType)}"`
    };
    if (range) {
      const file = await storage.getRange(artifact.storageKey, range.start, range.end);
      return new Response(file.bytes, { status: 206, headers: { ...common, "content-length": String(file.bytes.byteLength), "content-range": `bytes ${range.start}-${range.end}/${metadata.size}` } });
    }
    const file = await storage.get(artifact.storageKey);
    return new Response(file.bytes, { headers: { ...common, "content-length": String(metadata.size) } });
  } catch (error) { return routeError(error); }
}

function parseRange(value: string | null, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value ?? "");
  if (!match) return null;
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start <= end ? { start, end } : null;
}

function extension(type:string) {
  if (type.includes("svg")) return "svg";
  if (type.includes("jpeg")) return "jpg";
  if (type.includes("png")) return "png";
  if (type.includes("webp")) return "webp";
  if (type.includes("pdf")) return "pdf";
  if (type.includes("wordprocessing")) return "docx";
  if (type.includes("spreadsheet")) return "xlsx";
  if (type.includes("csv")) return "csv";
  if (type.includes("json")) return "json";
  return "bin";
}
