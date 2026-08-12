import type { ProjectUnderstanding, WorkflowDefinition } from "@agenthub/agent-os";

export const IDS = {
  user: "10000000-0000-4000-8000-000000000001",
  manager: "20000000-0000-4000-8000-000000000001",
  researcher: "20000000-0000-4000-8000-000000000002",
  analyst: "20000000-0000-4000-8000-000000000003",
  planner: "20000000-0000-4000-8000-000000000004",
  designer: "20000000-0000-4000-8000-000000000005",
  purchaser: "20000000-0000-4000-8000-000000000006",
  managerVersion: "21000000-0000-4000-8000-000000000001",
  researcherVersion: "21000000-0000-4000-8000-000000000002",
  analystVersion: "21000000-0000-4000-8000-000000000003",
  plannerVersion: "21000000-0000-4000-8000-000000000004",
  designerVersion: "21000000-0000-4000-8000-000000000005",
  purchaserVersion: "21000000-0000-4000-8000-000000000006",
  modelManager: "30000000-0000-4000-8000-000000000001",
  modelPlanner: "30000000-0000-4000-8000-000000000002",
  modelResearch: "30000000-0000-4000-8000-000000000003",
  modelFast: "30000000-0000-4000-8000-000000000004",
  modelImage: "30000000-0000-4000-8000-000000000005",
  capWeb: "40000000-0000-4000-8000-000000000001",
  capImage: "40000000-0000-4000-8000-000000000002",
  capFile: "40000000-0000-4000-8000-000000000003",
  capKnowledge: "40000000-0000-4000-8000-000000000004",
  capStructured: "40000000-0000-4000-8000-000000000005"
} as const;

export function recommendedUnderstanding(brief: string): ProjectUnderstanding {
  const robot = /机器人|robot/i.test(brief);
  return {
    projectType: robot ? "视觉预热创意" : "整合营销项目",
    background: brief.trim().slice(0, 600),
    objectives: robot ? ["在正式演出前形成可展示的机器人话剧视觉", "验证 AI 团队从 Brief 到图片成果的协作闭环"] : ["把 Brief 转化为可执行、可确认的项目成果"],
    targetAudience: robot ? ["活动观众", "合作方", "社交媒体受众"] : ["项目目标人群"],
    deliverables: robot ? ["机器人话剧视觉需求", "视觉图片 V1", "Manager 阶段汇报"] : ["项目洞察", "创意方向", "交付成果"],
    constraints: ["关键节点由人确认", "成果必须显式流转并可追溯"],
    recommendedEmployees: ["Manager", "策划师 A", "设计师 A"],
    recommendedWorkflow: ["Brief 分析", "视觉需求整理", "图片生成", "Manager 汇报", "人工确认", "正式交付"]
  };
}

export function createRecommendedWorkflow(id: string): WorkflowDefinition {
  const node = (
    nodeId: string,
    nodeType: WorkflowDefinition["nodes"][number]["nodeType"],
    name: string,
    position: { x: number; y: number },
    employee?: { id: string; versionId: string },
    extras: Partial<WorkflowDefinition["nodes"][number]> = {}
  ): WorkflowDefinition["nodes"][number] => ({
    id: nodeId,
    nodeType,
    name,
    description: `完成${name}并把结构化成果交给下一环节`,
    ...(employee ? { assigneeEmployeeId: employee.id, assigneeEmployeeVersionId: employee.versionId } : {}),
    defaultInstruction: `请基于显式输入完成“${name}”，输出清晰、可执行、可追溯的成果。`,
    inputBindings: [],
    requiredCapabilities: nodeType === "agent_task" ? ["structured_output"] : [],
    requiresHumanConfirmation: nodeType === "human_confirmation",
    optional: false,
    enabled: true,
    position,
    retryPolicy: { maxAttempts: 2, backoffMs: 1_000 },
    metadata: {},
    ...extras
  });
  const nodes: WorkflowDefinition["nodes"] = [
    node("brief", "manager", "Brief 分析", { x: 0, y: 150 }, { id: IDS.manager, versionId: IDS.managerVersion }),
    node("visual", "agent_task", "视觉需求整理", { x: 300, y: 150 }, { id: IDS.planner, versionId: IDS.plannerVersion }),
    node("image", "agent_task", "图片生成", { x: 600, y: 150 }, { id: IDS.designer, versionId: IDS.designerVersion }, { requiredCapabilities: ["image_generation", "file_read"] }),
    node("report", "manager", "Manager 汇报", { x: 600, y: 420 }, { id: IDS.manager, versionId: IDS.managerVersion }),
    node("human", "human_confirmation", "人工确认", { x: 300, y: 420 }, undefined, { reviewNodeId: "image", retryPolicy: { maxAttempts: 1, backoffMs: 0 } }),
    node("deliverable", "deliverable", "正式交付", { x: 0, y: 420 }, { id: IDS.manager, versionId: IDS.managerVersion })
  ];
  const edges: WorkflowDefinition["edges"] = nodes.slice(0, -1).map((source, index) => ({
    id: `edge-${source.id}-${nodes[index + 1]!.id}`,
    sourceNodeId: source.id,
    targetNodeId: nodes[index + 1]!.id,
    mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }],
    metadata: { handoff: true }
  }));
  return {
    schemaVersion: 1,
    id,
    name: "机器人话剧视觉工作流",
    version: 1,
    settings: { executionMode: "sequential", maxNodeAttempts: 2 },
    nodes,
    edges,
    metadata: { template: "robot-theatre", recommendedBy: "Manager" }
  };
}

export const runtimeMode = (): "mock" | "real" | "hybrid" => {
  const configured = process.env.AGENTHUB_RUNTIME_MODE;
  return configured === "real" || configured === "hybrid" ? configured : "mock";
};
