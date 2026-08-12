import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { jsonNotFound, routeError } from "@/lib/server";

const safeFile = /^[0-9a-f-]+\.(?:jpg|png|webp)$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  try {
    const { file } = await params;
    if (!safeFile.test(file)) return jsonNotFound("头像");
    const storage = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
    const key = `avatars/${file}`;
    if (!(await storage.exists(key))) return jsonNotFound("头像");
    const image = await storage.get(key);
    return new Response(image.bytes, { headers: { "content-type": image.contentType, "cache-control": "public, max-age=31536000, immutable" } });
  } catch (error) { return routeError(error); }
}
