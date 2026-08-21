import { IDS } from "@agenthub/shared";
import { routeError } from "@/lib/server";
import { publicDocumentParseJob, submitDocumentForParsing } from "@/lib/server/document-parsing";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "请选择要解析的文件" }, { status: 400 });
    return Response.json(publicDocumentParseJob(await submitDocumentForParsing(file, IDS.user)), { status: 202 });
  } catch (error) { return routeError(error); }
}
