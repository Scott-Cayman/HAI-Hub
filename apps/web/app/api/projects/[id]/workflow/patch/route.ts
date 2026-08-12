import { applyGraphPatch, graphPatchSchema } from "@agenthub/agent-os";
import { getWorkflowForProject, saveWorkflow } from "@agenthub/db";
import { z } from "zod";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const current = await getWorkflowForProject(id);
    if (!current) return Response.json({ error: "工作流不存在" }, { status: 404 });
    const body = z.object({ patch: graphPatchSchema, expectedLockVersion: z.number().int() }).parse(await request.json());
    const definition = applyGraphPatch(current.definition, body.patch);
    const saved = await saveWorkflow(current.versionId, definition, body.expectedLockVersion);
    return Response.json({ data: saved });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "工作流修改失败" }, { status: 400 });
  }
}

