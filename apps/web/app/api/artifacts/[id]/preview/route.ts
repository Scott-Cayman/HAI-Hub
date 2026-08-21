import { getArtifact } from "@agenthub/db";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import mammoth from "mammoth";
import sharp from "sharp";
import * as XLSX from "xlsx";
import { sanitizeArtifactContentForPresentation } from "@agenthub/shared";
import { jsonNotFound, routeError } from "@/lib/server";

const OFFICE_LIMIT = 100 * 1024 * 1024;
const TEXT_PREVIEW_BYTES = 512 * 1024;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const artifact = await getArtifact((await params).id);
    if (!artifact) return jsonNotFound("成果");
    const contentUrl = `/api/artifacts/${artifact.id}/content`;
    const presentationContent = sanitizeArtifactContentForPresentation(artifact.content, artifact.artifactType);
    if (!artifact.storageKey) return Response.json({ kind: "structured", content: presentationContent, contentUrl: null, size: 0, truncated: false });

    const storage = new LocalObjectStorageAdapter();
    const metadata = await storage.metadata(artifact.storageKey);
    const mimeType = artifact.mimeType ?? metadata.contentType;
    if (new URL(request.url).searchParams.get("asset") === "thumbnail") {
      if (!mimeType.startsWith("image/")) return new Response("Not an image", { status: 415 });
      const source = await storage.get(artifact.storageKey);
      const bytes = await sharp(source.bytes, { limitInputPixels: 180_000_000 }).rotate().resize({ width: 1600, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
      return new Response(bytes, { headers: { "content-type": "image/webp", "cache-control": "private, max-age=86400", "x-source-bytes": String(metadata.size), "x-preview-bytes": String(bytes.byteLength) } });
    }

    const common = { contentUrl, downloadUrl: `${contentUrl}?download=1`, mimeType, size: metadata.size };
    if (mimeType.includes("json") || /\.json$/i.test(artifact.storageKey)) {
      const size = new TextEncoder().encode(JSON.stringify(presentationContent, null, 2)).byteLength;
      return Response.json({ kind: "structured", content: presentationContent, ...common, size, truncated: false });
    }
    if (mimeType.startsWith("image/")) return Response.json({ kind: "image", previewUrl: `/api/artifacts/${artifact.id}/preview?asset=thumbnail`, ...common, compressed: true });
    if (mimeType === "application/pdf") return Response.json({ kind: "pdf", ...common, rangeStreaming: true });
    if (mimeType.includes("presentationml")) return Response.json({ kind: "presentation", content: presentationContent, ...common, message: "PPTX 原文件已生成，可在线查看制作摘要与来源，也可下载后播放或继续编辑。" });
    if (metadata.size > OFFICE_LIMIT && isOffice(mimeType)) {
      return Response.json({ kind: "large", ...common, truncated: true, message: "文件超过 100 MB，平台已保留分段下载；建议上传导出的 PDF 版本以获得完整在线预览。" });
    }

    if (mimeType.includes("wordprocessingml")) {
      const file = await storage.get(artifact.storageKey);
      const result = await mammoth.convertToHtml({ buffer: Buffer.from(file.bytes) }, { includeDefaultStyleMap: true });
      return Response.json({ kind: "word", html: result.value, warnings: result.messages.slice(0, 10).map((item) => item.message), ...common, compressed: result.value.length < metadata.size });
    }
    if (mimeType.includes("spreadsheet") || mimeType === "application/vnd.ms-excel") {
      const file = await storage.get(artifact.storageKey);
      const workbook = XLSX.read(file.bytes, { type: "array", dense: true, cellText: true, cellDates: true });
      const sheets = workbook.SheetNames.slice(0, 5).map((name) => {
        const rows = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(workbook.Sheets[name]!, { header: 1, raw: false, blankrows: false });
        return { name, rows: rows.slice(0, 200).map((row) => row.slice(0, 40)), totalRows: rows.length, truncated: rows.length > 200 || rows.some((row) => row.length > 40) };
      });
      return Response.json({ kind: "spreadsheet", sheets, workbookTruncated: workbook.SheetNames.length > 5, ...common, compressed: true });
    }
    if (isText(mimeType, artifact.storageKey)) {
      const end = Math.min(metadata.size, TEXT_PREVIEW_BYTES) - 1;
      const file = end >= 0 ? await storage.getRange(artifact.storageKey, 0, end) : { bytes: new Uint8Array() };
      const text = new TextDecoder("utf-8", { fatal: false }).decode(file.bytes);
      return Response.json({ kind: mimeType.includes("json") ? "json" : "text", text, ...common, truncated: metadata.size > TEXT_PREVIEW_BYTES, compressed: true });
    }
    return Response.json({ kind: "unsupported", ...common, message: "此格式暂不支持浏览器内解析，可安全下载原文件。" });
  } catch (error) { return routeError(error); }
}

function isOffice(type: string) {
  return type.includes("wordprocessingml") || type.includes("spreadsheet") || type.includes("presentationml") || type === "application/vnd.ms-excel";
}

function isText(type: string, key: string) {
  return type.startsWith("text/") || type.includes("json") || /\.(md|txt|csv|json)$/i.test(key);
}
