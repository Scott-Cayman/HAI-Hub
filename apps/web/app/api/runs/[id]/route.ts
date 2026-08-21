import { getRun, getRunDefinition, listArtifacts, listModelUsage, listProjectTasks } from "@agenthub/db";
import { toPublicArtifact } from "@/lib/public-artifact";
import { jsonNotFound, routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const [run, bundle, usageRows, tasks] = await Promise.all([getRun(id), getRunDefinition(id), listModelUsage(id), listProjectTasks(id)]);
    if (!run || !bundle) return jsonNotFound("运行");
    const artifacts = await listArtifacts(run.projectId, id);
    const total = bundle.definition.nodes.filter((node) => node.enabled).length;
    const usage = usageRows.reduce((totalUsage, item) => ({
      calls: totalUsage.calls + 1,
      promptTokens: totalUsage.promptTokens + item.promptTokens,
      completionTokens: totalUsage.completionTokens + item.completionTokens,
      imagesGenerated: totalUsage.imagesGenerated + item.imagesGenerated,
      latencyMs: totalUsage.latencyMs + item.latencyMs
    }), { calls: 0, promptTokens: 0, completionTokens: 0, imagesGenerated: 0, latencyMs: 0 });
    return Response.json({
      id: run.id,
      projectId: run.projectId,
      workflowVersionId: run.workflowVersionId,
      status: run.status,
      currentNodeId: run.currentNodeKey,
      progress: run.status === "completed" ? 100 : Math.min(98, Math.round((run.cursor / Math.max(1, total)) * 100)),
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      pausedAt: run.pausedAt,
      resumedAt: run.resumedAt,
      error: run.error,
      usage,
      nodeRuns: run.nodeRuns.map((item) => ({ id: item.id, nodeId: item.nodeKey, status: item.status, attempt: item.attempt })),
      tasks: tasks.map((task) => ({
        id: task.id,
        taskKey: task.taskKey,
        nodeId: task.nodeKey,
        sequence: task.sequence,
        title: task.title,
        objective: task.objective,
        assignee: task.assigneeNameSnapshot,
        status: task.status,
        acceptanceStatus: task.acceptanceStatus,
        acceptanceCriteria: task.acceptanceCriteria,
        acceptanceNote: task.acceptanceNote,
        dispatchedAt: task.dispatchedAt,
        submittedAt: task.submittedAt,
        acceptedAt: task.acceptedAt
      })),
      artifacts: artifacts.map(toPublicArtifact)
    });
  } catch (error) { return routeError(error); }
}
