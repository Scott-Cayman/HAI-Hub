import { humanDecisionSchema } from "@agenthub/agent-os";
import { getWaitingNodeRun, resumeRun } from "@agenthub/db";
import { jsonNotFound, routeError } from "@/lib/server";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) { try { const { id } = await params; const waiting = await getWaitingNodeRun(id); if (!waiting) return jsonNotFound("等待确认的环节"); const body = await request.json() as { action?: string; feedback?: string }; const decision = humanDecisionSchema.parse({ runId: id, nodeRunId: waiting.id, action: body.action, feedback: body.feedback ?? "" }); const result = await resumeRun(decision, request.headers.get("idempotency-key") ?? crypto.randomUUID()); return Response.json({ decisionId: result.id, action: result.action }); } catch (error) { return routeError(error); } }

