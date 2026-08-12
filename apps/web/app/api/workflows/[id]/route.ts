import { createWorkflowRevision, getWorkflow } from "@agenthub/db";
import { jsonNotFound, routeError } from "@/lib/server";
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) { try { const { id } = await params; const current = await getWorkflow(id); if (!current) return jsonNotFound("工作流"); const body = await request.json() as { definition: unknown; expectedVersion?: number }; const revision = await createWorkflowRevision(id, body.definition, body.expectedVersion); return Response.json({ workflowId: id, versionId: revision.id, version: revision.version, definition: revision.definition }); } catch (error) { return routeError(error); } }

