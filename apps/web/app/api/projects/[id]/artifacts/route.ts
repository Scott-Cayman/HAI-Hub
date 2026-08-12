import { listArtifacts } from "@agenthub/db";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const runId = new URL(request.url).searchParams.get("runId") ?? undefined;
  return Response.json({ data: await listArtifacts(id, runId) });
}

