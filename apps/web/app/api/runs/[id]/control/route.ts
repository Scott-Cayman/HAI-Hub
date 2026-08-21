import { z } from "zod";
import { requestRunPause, resumePausedRun } from "@agenthub/db";
import { routeError } from "@/lib/server";

const runControlSchema = z.object({ action: z.enum(["pause", "resume"]) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { action } = runControlSchema.parse(await request.json());
    const run = action === "pause" ? await requestRunPause(id) : await resumePausedRun(id);
    return Response.json({
      runId: run.id,
      status: run.status,
      cursor: run.cursor,
      currentNodeId: run.currentNodeKey,
      pausedAt: run.pausedAt,
      resumedAt: run.resumedAt
    }, { status: 202 });
  } catch (error) {
    return routeError(error);
  }
}
