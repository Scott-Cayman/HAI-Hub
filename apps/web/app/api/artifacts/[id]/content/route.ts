import { getArtifact } from "@agenthub/db";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { jsonNotFound, routeError } from "@/lib/server";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) { try { const artifact = await getArtifact((await params).id); if (!artifact?.storageKey) return jsonNotFound("成果文件"); const file = await new LocalObjectStorageAdapter().get(artifact.storageKey); return new Response(file.bytes, { headers: { "content-type": artifact.mimeType ?? file.contentType, "cache-control": "private, max-age=3600", "content-disposition": `inline; filename="artifact-${artifact.id}.${extension(artifact.mimeType ?? file.contentType)}"` } }); } catch (error) { return routeError(error); } }
function extension(type:string){return type.includes("svg")?"svg":type.includes("jpeg")?"jpg":type.includes("pdf")?"pdf":"png"}

