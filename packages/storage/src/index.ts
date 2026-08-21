import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

export interface ObjectStorageAdapter {
  put(input: { key: string; bytes: Uint8Array; contentType: string }): Promise<{ storageKey: string; size: number }>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string }>;
  getRange(key: string, start: number, end: number): Promise<{ bytes: Uint8Array; contentType: string }>;
  metadata(key: string): Promise<{ size: number; contentType: string }>;
  exists(key: string): Promise<boolean>;
}

export class LocalObjectStorageAdapter implements ObjectStorageAdapter {
  constructor(private readonly root = process.env.ARTIFACT_STORAGE_PATH ?? join(process.cwd(), "data", "artifacts")) {}

  private resolve(key: string): string {
    const safe = normalize(key).replace(/^([/\\])+/, "");
    if (safe.includes("..")) throw new Error("非法 storage key");
    return join(this.root, safe);
  }

  async put(input: { key: string; bytes: Uint8Array; contentType: string }) {
    const path = this.resolve(input.key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, input.bytes);
    return { storageKey: input.key, size: input.bytes.byteLength };
  }

  async get(key: string) {
    const path = this.resolve(key);
    const bytes = await readFile(path);
    return { bytes: new Uint8Array(bytes), contentType: inferContentType(key) };
  }

  async getRange(key: string, start: number, end: number) {
    const size = Math.max(0, end - start + 1);
    const handle = await open(this.resolve(key), "r");
    try {
      const bytes = new Uint8Array(size);
      const result = await handle.read(bytes, 0, size, start);
      return { bytes: bytes.subarray(0, result.bytesRead), contentType: inferContentType(key) };
    } finally {
      await handle.close();
    }
  }

  async metadata(key: string) {
    const file = await stat(this.resolve(key));
    return { size: file.size, contentType: inferContentType(key) };
  }

  async exists(key: string) { try { await stat(this.resolve(key)); return true; } catch { return false; } }
}

function inferContentType(key: string) {
  const extension = key.split(".").pop()?.toLowerCase();
  return ({
    svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
    pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
    csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", json: "application/json; charset=utf-8"
  } as Record<string, string>)[extension ?? ""] ?? "application/octet-stream";
}
