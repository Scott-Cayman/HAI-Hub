import { IDS } from "@agenthub/shared";
import { publicDocumentParseJob, refreshDocumentParseJob } from "@/lib/server/document-parsing";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const job = await refreshDocumentParseJob((await context.params).id, IDS.user);
  return job ? Response.json(publicDocumentParseJob(job)) : Response.json({ error: "解析任务不存在" }, { status: 404 });
}
