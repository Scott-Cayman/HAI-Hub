import { z } from "zod";
import { removeWorkStageTemplate, updateWorkStageTemplate } from "@agenthub/db";
import { routeError } from "@/lib/server";

const patchSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  nodeType: z.enum(["agent_task", "manager", "human_confirmation"]).optional(),
  defaultEmployeeId: z.string().uuid().nullable().optional(),
  requiredCapabilities: z.array(z.string().trim().min(1)).optional(),
  defaultInstruction: z.string().trim().max(2000).optional(),
  requiresHumanConfirmation: z.boolean().optional(),
  enabled: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional()
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsed = patchSchema.parse(await request.json());
    const input = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
    return Response.json(await updateWorkStageTemplate((await params).id, input));
  }
  catch (error) { return routeError(error); }
}

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return Response.json({ deleted: await removeWorkStageTemplate((await params).id) }); }
  catch (error) { return routeError(error); }
}
