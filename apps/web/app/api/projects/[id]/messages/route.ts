import { addManagerMessage, createGraphPatchProposal, getWorkflowForProject, listManagerMessages } from "@agenthub/db";
import type { GraphPatch } from "@agenthub/agent-os";
import { z } from "zod";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return Response.json({ data: await listManagerMessages(id) });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { content } = z.object({ content: z.string().min(2).max(2_000) }).parse(await request.json());
    await addManagerMessage({ projectId: id, role: "human", content, messageType: "message", metadata: {} });
    const workflow = await getWorkflowForProject(id);
    let proposal: Awaited<ReturnType<typeof createGraphPatchProposal>> | null = null;
    let response = "我已记录这条补充要求，并会把它加入当前节点的执行上下文。";
    if (workflow && /年报|插入|增加.*分析|补充.*任务/.test(content)) {
      const patch: GraphPatch = {
        operation: "INSERT_NODE",
        afterNodeId: workflow.definition.nodes.find((node) => node.id === "brief")?.id ?? workflow.definition.nodes[0]!.id,
        beforeNodeId: workflow.definition.nodes.find((node) => node.id === "visual")?.id ?? workflow.definition.nodes[1]!.id,
        node: {
          nodeType: "agent_task",
          name: "近三年年报分析",
          description: "判断经营战略变化与本项目 KPI 的关系",
          defaultInstruction: "分析企业近三年年报，并判断经营战略变化与本项目 KPI 的关系。",
          inputBindings: [], requiredCapabilities: ["web_search", "file_read", "structured_output"], requiresHumanConfirmation: false,
          optional: true, enabled: true, position: { x: 125, y: 380 }, retryPolicy: { maxAttempts: 2, backoffMs: 1_000 }, metadata: {}
        }
      };
      proposal = await createGraphPatchProposal({ workflowDefinitionId: workflow.workflowId, rationale: "这项分析会影响后续视觉需求与 KPI 判断，建议作为显式环节插入工作流。", patch });
      response = "我建议在 Brief 分析后插入「近三年年报分析」。确认后，画布和实际运行路径会一起更新。";
    }
    const manager = await addManagerMessage({ projectId: id, role: "manager", content: response, messageType: proposal ? "graph_patch_proposal" : "message", metadata: proposal ? { proposalId: proposal.id, patch: proposal.patch, rationale: proposal.rationale } : {} });
    return Response.json({ data: { message: manager, proposal } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "消息处理失败" }, { status: 400 }); }
}

