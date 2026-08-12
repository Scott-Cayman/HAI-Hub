import { z } from "zod";
import { createWorkStageTemplate, listWorkStageTemplates } from "@agenthub/db";
import { routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

const stageSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  nodeType: z.enum(["agent_task", "manager", "human_confirmation"]),
  defaultEmployeeId: z.string().uuid().nullable().optional(),
  requiredCapabilities: z.array(z.string().trim().min(1)).default([]),
  defaultInstruction: z.string().trim().max(2000).default(""),
  requiresHumanConfirmation: z.boolean().default(false),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(100)
});

export async function GET(request: Request) {
  try {
    const includeDisabled = new URL(request.url).searchParams.get("includeDisabled") === "true";
    return Response.json(await listWorkStageTemplates({ includeDisabled }));
  } catch (error) { return routeError(error); }
}

export async function POST(request: Request) {
  try { return Response.json(await createWorkStageTemplate(stageSchema.parse(await request.json())), { status: 201 }); }
  catch (error) { return routeError(error); }
}
