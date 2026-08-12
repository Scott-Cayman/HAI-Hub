import { retryRun } from "@agenthub/db";
import { routeError } from "@/lib/server";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const run = await retryRun(id);
    return Response.json({ runId: run.id, status: run.status }, { status: 202 });
  } catch (error) {
    return routeError(error);
  }
}
