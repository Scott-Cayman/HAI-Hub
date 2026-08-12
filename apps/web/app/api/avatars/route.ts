import { randomUUID } from "node:crypto";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { routeError } from "@/lib/server";

const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("请选择头像图片");
    const extension = allowedTypes.get(file.type);
    if (!extension) throw new Error("头像仅支持 JPG、PNG 或 WebP");
    if (file.size > 5 * 1024 * 1024) throw new Error("头像文件不能超过 5MB");
    const filename = `${randomUUID()}.${extension}`;
    const storage = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
    await storage.put({ key: `avatars/${filename}`, bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type });
    return Response.json({ url: `/api/avatars/${filename}` }, { status: 201 });
  } catch (error) { return routeError(error); }
}
