import { getArtifact } from "@agenthub/db";
import { jsonNotFound, routeError } from "@/lib/server";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) { try { const artifact = await getArtifact((await params).id); if (!artifact) return jsonNotFound("成果"); return Response.json({ ...artifact, isMock: artifact.content.isMock === true || artifact.content.mode === "mock" }); } catch (error) { return routeError(error); } }

