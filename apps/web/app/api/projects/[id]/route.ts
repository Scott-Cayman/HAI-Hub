import { getProject, getWorkflowForProject, listArtifacts, listManagerMessages } from "@agenthub/db";
import { toPublicArtifact } from "@/lib/public-artifact";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project) return Response.json({ error: "项目不存在" }, { status: 404 });
  const [workflow, artifacts, messages] = await Promise.all([getWorkflowForProject(id), listArtifacts(id), listManagerMessages(id)]);
  return Response.json({ data: { project, workflow, artifacts: artifacts.map(toPublicArtifact), messages } });
}
