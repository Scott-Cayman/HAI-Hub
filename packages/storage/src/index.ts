import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

export interface ObjectStorageAdapter {
  put(input: { key: string; bytes: Uint8Array; contentType: string }): Promise<{ storageKey: string; size: number }>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string }>;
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
    const extension = key.split(".").pop()?.toLowerCase();
    const contentType = extension === "svg" ? "image/svg+xml" : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : extension === "webp" ? "image/webp" : extension === "pdf" ? "application/pdf" : "image/png";
    return { bytes: new Uint8Array(bytes), contentType };
  }

  async exists(key: string) { try { await stat(this.resolve(key)); return true; } catch { return false; } }
}
