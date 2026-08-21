export const MINERU_EXTENSIONS = ["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "png", "jpg", "jpeg", "jp2", "webp", "gif", "bmp", "html"] as const;
export const LOCAL_TEXT_EXTENSIONS = ["txt", "md", "csv", "json", "xml", "yaml", "yml"] as const;
export const DOCUMENT_EXTENSIONS = [...MINERU_EXTENSIONS, ...LOCAL_TEXT_EXTENSIONS] as const;
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(",");
export const DOCUMENT_MAX_BYTES = 200 * 1024 * 1024;

export type DocumentParsingMode = "mineru" | "local_text" | "unsupported";

export function documentExtension(name: string) {
  return name.toLowerCase().split(".").pop()?.replace(/[^a-z0-9]/g, "") ?? "";
}

export function documentParsingMode(name: string): DocumentParsingMode {
  const extension = documentExtension(name);
  if ((MINERU_EXTENSIONS as readonly string[]).includes(extension)) return "mineru";
  if ((LOCAL_TEXT_EXTENSIONS as readonly string[]).includes(extension)) return "local_text";
  return "unsupported";
}

export function documentMimeType(name: string, supplied?: string) {
  if (supplied && supplied !== "application/octet-stream") return supplied;
  const extension = documentExtension(name);
  return ({
    pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", jp2: "image/jp2", webp: "image/webp", gif: "image/gif", bmp: "image/bmp",
    html: "text/html", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json", xml: "application/xml", yaml: "application/yaml", yml: "application/yaml"
  } as Record<string, string>)[extension] ?? "application/octet-stream";
}

export function isSupportedDocument(name: string) { return documentParsingMode(name) !== "unsupported"; }
export function isImageDocument(name: string) { return /\.(?:png|jpe?g|jp2|webp|gif|bmp)$/i.test(name); }
