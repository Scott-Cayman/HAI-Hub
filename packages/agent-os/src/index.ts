import { z } from "zod";

export const nodeTypeSchema = z.enum([
  "agent_task",
  "manager",
  "human_confirmation",
  "merge",
  "deliverable"
]);

export const runStatusSchema = z.enum([
  "queued",
  "running",
  "pausing",
  "paused",
  "waiting_human",
  "completed",
  "failed",
  "canceled"
]);

export const nodeStatusSchema = z.enum([
  "waiting",
  "running",
  "completed",
  "waiting_human",
  "failed",
  "disabled"
]);

export const positionSchema = z.object({ x: z.number(), y: z.number() });

export const inputBindingSchema = z.object({
  sourceNodeId: z.string().min(1),
  sourcePath: z.string().startsWith("/"),
  targetPath: z.string().startsWith("/"),
  required: z.boolean().default(true)
});

export const retryPolicySchema = z.object({
  maxAttempts: z.number().int().min(1).max(5).default(2),
  backoffMs: z.number().int().min(0).max(60_000).default(1_000)
});

export const workflowNodeSchema = z.object({
  id: z.string().min(1),
  nodeType: nodeTypeSchema,
  name: z.string().min(1).max(80),
  description: z.string().max(500).optional(),
  assigneeEmployeeId: z.string().uuid().optional(),
  assigneeEmployeeVersionId: z.string().uuid().optional(),
  defaultInstruction: z.string().max(8_000).optional(),
  customInstruction: z.string().max(8_000).optional(),
  inputBindings: z.array(inputBindingSchema).default([]),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  requiredCapabilities: z.array(z.string()).default([]),
  requiresHumanConfirmation: z.boolean().default(false),
  reviewNodeId: z.string().optional(),
  optional: z.boolean().default(false),
  enabled: z.boolean().default(true),
  position: positionSchema,
  retryPolicy: retryPolicySchema.default({ maxAttempts: 2, backoffMs: 1_000 }),
  metadata: z.record(z.string(), z.unknown()).default({})
});

export const edgeMappingSchema = z.object({
  sourcePath: z.string().startsWith("/"),
  targetPath: z.string().startsWith("/"),
  required: z.boolean().default(true)
});

export const workflowEdgeSchema = z.object({
  id: z.string().min(1),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  condition: z.record(z.string(), z.unknown()).optional(),
  mappings: z.array(edgeMappingSchema).min(1),
  metadata: z.record(z.string(), z.unknown()).default({})
});

export const workflowDefinitionSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  version: z.number().int().min(1),
  settings: z.object({
    executionMode: z.literal("sequential").default("sequential"),
    maxNodeAttempts: z.number().int().min(1).max(5).default(2)
  }),
  nodes: z.array(workflowNodeSchema).min(2),
  edges: z.array(workflowEdgeSchema).min(1),
  metadata: z.record(z.string(), z.unknown()).default({})
});

export const aiEmployeeSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(80),
  role: z.string().min(1).max(80),
  bio: z.string().max(500),
  status: z.enum(["draft", "active", "inactive", "archived"]),
  avatarSeed: z.string(),
  currentVersionId: z.string().uuid().nullable(),
  version: z.object({
    id: z.string().uuid(),
    version: z.number().int().positive(),
    rolePrompt: z.string().min(20),
    modelPolicyKey: z.string().min(1),
    defaultTask: z.string(),
    outputRequirements: z.string(),
    capabilityKeys: z.array(z.string())
  }).optional()
});

export const capabilitySchema = z.object({
  id: z.string().uuid(),
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().min(1),
  description: z.string(),
  providerType: z.enum(["model_native", "tool", "mcp", "internal"]),
  enabled: z.boolean(),
  configSchema: z.record(z.string(), z.unknown()).default({}),
  riskLevel: z.enum(["read", "write", "external_action", "sensitive_action"])
});

export const projectUnderstandingSchema = z.object({
  projectType: z.string(),
  background: z.string(),
  objectives: z.array(z.string()).min(1),
  targetAudience: z.array(z.string()),
  deliverables: z.array(z.string()).min(1),
  constraints: z.array(z.string()),
  recommendedEmployees: z.array(z.string()),
  recommendedWorkflow: z.array(z.string())
});

const campaignSectionSchema = (minimumLength: number) => z.string().min(minimumLength);

export const campaignProposalSchema = z.object({
  documentTitle: z.string().min(8),
  executiveSummary: campaignSectionSchema(500),
  projectUnderstanding: campaignSectionSchema(700),
  strategicInsight: campaignSectionSchema(1_000),
  creativeConcept: campaignSectionSchema(800),
  activityArchitecture: campaignSectionSchema(1_200),
  experienceAndSpace: campaignSectionSchema(1_200),
  agendaAndExecution: campaignSectionSchema(1_200),
  communicationPlan: campaignSectionSchema(800),
  operationsAndRisk: campaignSectionSchema(900),
  measurementAndKpi: campaignSectionSchema(500),
  visualProductionBrief: z.array(z.object({
    assetName: z.string().min(2),
    category: z.enum(["核心视觉", "空间设计", "互动体验", "功能空间", "平面物料", "传播物料", "PPT视觉"]),
    purpose: z.string().min(20),
    mustShow: z.array(z.string().min(1)).min(2),
    suggestedFormat: z.string().min(2)
  })).min(8),
  pptOutline: z.array(z.object({
    slideTitle: z.string().min(2),
    keyMessage: z.string().min(20),
    supportingArtifactNames: z.array(z.string())
  })).min(18)
});

export const visualPromptSpecSchema = z.object({
  visualDna: z.string().min(30),
  outputType: z.string().min(8),
  subject: z.string().min(20),
  environment: z.string().min(20),
  composition: z.string().min(20),
  camera: z.string().min(15),
  spatialStructure: z.string().min(20),
  material: z.string().min(15),
  lighting: z.string().min(15),
  color: z.string().min(15),
  action: z.string().min(10),
  emotion: z.string().min(10),
  style: z.string().min(15),
  constraints: z.array(z.string().min(4)).min(5)
});

export const visualProductionPlanSchema = z.object({
  directionName: z.string().min(2),
  promptTarget: z.object({
    provider: z.string().min(2),
    modelId: z.string().min(2),
    adapterId: z.string().min(2),
    contractVersion: z.literal(1)
  }).optional(),
  visualGuideline: z.object({
    concept: z.string().min(80),
    palette: z.array(z.string().min(2)).min(3),
    materials: z.array(z.string().min(2)).min(2),
    lighting: z.string().min(30),
    cameraLanguage: z.string().min(30),
    typography: z.string().min(20),
    consistencyRules: z.array(z.string().min(8)).min(4),
    avoid: z.array(z.string().min(4)).min(3)
  }),
  productionItems: z.array(z.object({
    assetName: z.string().min(2),
    category: z.enum(["核心视觉", "空间设计", "互动体验", "功能空间", "平面物料", "传播物料", "PPT视觉"]),
    priority: z.enum(["P0", "P1", "P2"]),
    purpose: z.string().min(20),
    aspectRatio: z.enum(["16:9", "4:3", "3:2", "1:1", "9:16"]),
    mustShow: z.array(z.string().min(1)).min(3),
    promptSpec: visualPromptSpecSchema,
    prompt: z.string().min(120),
    fileName: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/i)
  })).min(8)
});

export const pmTaskPlanSchema = z.object({
  projectUnderstanding: projectUnderstandingSchema,
  projectTask: z.object({
    title: z.string().min(1),
    objective: z.string().min(1),
    acceptanceCriteria: z.array(z.string().min(1)).min(1)
  }),
  specialRequirements: z.array(z.string()),
  tasks: z.array(z.object({
    nodeId: z.string().min(1),
    title: z.string().min(1),
    objective: z.string().min(1),
    assignee: z.string().min(1),
    dependencies: z.array(z.string()),
    acceptanceCriteria: z.array(z.string().min(1)).min(1),
    requiresHumanApproval: z.boolean()
  })).min(1)
});

export const pmTaskAcceptanceSchema = z.object({
  accepted: z.boolean(),
  summary: z.string().min(1),
  evidence: z.array(z.string()),
  issues: z.array(z.string()),
  nextTaskInstruction: z.string()
});

export const humanDecisionSchema = z.object({
  runId: z.string().uuid(),
  nodeRunId: z.string().uuid(),
  action: z.enum(["approve", "request_changes", "reject", "regenerate"]),
  feedback: z.string().max(4_000).default("")
});

export const artifactSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  runId: z.string().uuid().nullable(),
  nodeRunId: z.string().uuid().nullable(),
  title: z.string(),
  artifactType: z.enum(["project_understanding", "project_task_plan", "visual_requirement", "image", "manager_report", "agent_output", "deliverable", "document"]),
  content: z.record(z.string(), z.unknown()),
  storageKey: z.string().nullable(),
  inputArtifactIds: z.array(z.string().uuid()),
  createdByEmployeeId: z.string().uuid().nullable(),
  createdByEmployeeVersionId: z.string().uuid().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string()
});

export const deliveryManifestItemSchema = z.object({
  artifactId: z.string().uuid(),
  title: z.string().min(1),
  artifactType: z.string().min(1),
  version: z.number().int().positive(),
  mimeType: z.string().nullable(),
  sourceNodeId: z.string().nullable(),
  sourceNodeName: z.string().nullable(),
  sourceEmployeeName: z.string().nullable(),
  stageOrder: z.number().int().nonnegative(),
  createdAt: z.string()
});

export const deliveryManifestSchema = z.object({
  summary: z.string().min(1),
  artifactIds: z.array(z.string().uuid()),
  items: z.array(deliveryManifestItemSchema),
  generatedAt: z.string()
});

export const contextPackageSchema = z.object({
  projectId: z.string().uuid(),
  runId: z.string().uuid(),
  nodeId: z.string(),
  brief: z.string(),
  inputs: z.record(z.string(), z.unknown()),
  artifactIds: z.array(z.string().uuid()),
  humanFeedback: z.string().optional()
});

export const runEventTypeSchema = z.enum([
  "RUN_CREATED", "RUN_STARTED", "NODE_QUEUED", "NODE_STARTED",
  "TASK_PLAN_CREATED", "TASK_DISPATCHED", "TASK_SUBMITTED", "TASK_ACCEPTED", "TASK_REJECTED",
  "AGENT_STARTED", "AGENT_COMPLETED", "CAPABILITY_STARTED", "CAPABILITY_COMPLETED",
  "MODEL_STATUS", "MODEL_STREAM",
  "ARTIFACT_CREATED", "HANDOFF_STARTED", "HANDOFF_COMPLETED", "WAITING_HUMAN",
  "HUMAN_DECISION_RECEIVED", "GRAPH_PATCH_PROPOSED", "GRAPH_PATCH_APPLIED",
  "NODE_COMPLETED", "NODE_FAILED", "RUN_PAUSE_REQUESTED", "RUN_PAUSED",
  "RUN_RESUME_REQUESTED", "RUN_RESUMED", "RUN_COMPLETED", "RUN_FAILED"
]);

export const runEventSchema = z.object({
  id: z.number().int().nonnegative(),
  runId: z.string().uuid(),
  type: runEventTypeSchema,
  nodeId: z.string().nullable(),
  nodeRunId: z.string().uuid().nullable(),
  payload: z.record(z.string(), z.unknown()),
  occurredAt: z.string()
});

const patchNodeInputSchema = workflowNodeSchema.omit({ id: true });
export const graphPatchSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("INSERT_NODE"), afterNodeId: z.string(), beforeNodeId: z.string(), node: patchNodeInputSchema }),
  z.object({ operation: z.literal("UPDATE_NODE"), nodeId: z.string(), changes: workflowNodeSchema.partial() }),
  z.object({ operation: z.literal("REMOVE_NODE"), nodeId: z.string() }),
  z.object({ operation: z.literal("CONNECT"), edge: workflowEdgeSchema })
]);

export const graphPatchProposalSchema = z.object({
  id: z.string().uuid(),
  workflowId: z.string().uuid(),
  status: z.enum(["proposed", "applied", "rejected"]),
  rationale: z.string(),
  patch: graphPatchSchema
});

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;
export type WorkflowNodeDefinition = z.infer<typeof workflowNodeSchema>;
export type WorkflowEdgeDefinition = z.infer<typeof workflowEdgeSchema>;
export type AIEmployee = z.infer<typeof aiEmployeeSchema>;
export type CapabilityDefinition = z.infer<typeof capabilitySchema>;
export type ProjectUnderstanding = z.infer<typeof projectUnderstandingSchema>;
export type CampaignProposal = z.infer<typeof campaignProposalSchema>;
export type VisualProductionPlan = z.infer<typeof visualProductionPlanSchema>;
export type PmTaskPlan = z.infer<typeof pmTaskPlanSchema>;
export type PmTaskAcceptance = z.infer<typeof pmTaskAcceptanceSchema>;
export type HumanDecision = z.infer<typeof humanDecisionSchema>;
export type Artifact = z.infer<typeof artifactSchema>;
export type DeliveryManifest = z.infer<typeof deliveryManifestSchema>;
export type DeliveryManifestItem = z.infer<typeof deliveryManifestItemSchema>;
export type ContextPackage = z.infer<typeof contextPackageSchema>;
export type RunEvent = z.infer<typeof runEventSchema>;
export type RunEventType = z.infer<typeof runEventTypeSchema>;
export type GraphPatch = z.infer<typeof graphPatchSchema>;
export type GraphPatchProposal = z.infer<typeof graphPatchProposalSchema>;

export type WorkflowValidationResult = { valid: true; order: string[] } | { valid: false; errors: string[] };

export type DeliveryManifestCandidate = {
  id: string;
  title: string;
  artifactType: string;
  version: number;
  mimeType?: string | null;
  sourceNodeId?: string | null;
  sourceNodeName?: string | null;
  sourceEmployeeName?: string | null;
  stageOrder?: number;
  createdAt: string | Date;
  supersedesArtifactId?: string | null;
};

export function buildDeliveryManifest(input: {
  projectName: string;
  artifacts: DeliveryManifestCandidate[];
  generatedAt?: string;
}): DeliveryManifest {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const supersededIds = new Set(input.artifacts.map((artifact) => artifact.supersedesArtifactId).filter((id): id is string => !!id));
  const items = input.artifacts
    .filter((artifact) => artifact.artifactType !== "deliverable" && !supersededIds.has(artifact.id))
    .map((artifact) => deliveryManifestItemSchema.parse({
      artifactId: artifact.id,
      title: artifact.title,
      artifactType: artifact.artifactType,
      version: artifact.version,
      mimeType: artifact.mimeType ?? null,
      sourceNodeId: artifact.sourceNodeId ?? null,
      sourceNodeName: artifact.sourceNodeName ?? null,
      sourceEmployeeName: artifact.sourceEmployeeName ?? null,
      stageOrder: artifact.stageOrder ?? Number.MAX_SAFE_INTEGER,
      createdAt: artifact.createdAt instanceof Date ? artifact.createdAt.toISOString() : artifact.createdAt
    }))
    .sort((left, right) => left.stageOrder - right.stageOrder
      || new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
      || left.title.localeCompare(right.title, "zh-CN"));

  return deliveryManifestSchema.parse({
    summary: `${input.projectName} 已完成正式交付，共归档 ${items.length} 项有效成果。`,
    artifactIds: items.map((item) => item.artifactId),
    items,
    generatedAt
  });
}

export type WorkflowPreflightSeverity = "error" | "warning";
export type WorkflowArtifactContract = "any" | "text" | "structured_data" | "image" | "document" | "decision" | "deliverable";
export type WorkflowPreflightIssue = {
  code: string;
  severity: WorkflowPreflightSeverity;
  title: string;
  message: string;
  suggestion: string;
  nodeIds: string[];
  edgeIds: string[];
};
export type WorkflowPreflightEmployee = {
  id: string;
  versionId?: string | undefined;
  status: string;
  capabilityKeys: string[];
};
export type WorkflowPreflightResult = {
  executable: boolean;
  issues: WorkflowPreflightIssue[];
  order: string[];
  summary: { errors: number; warnings: number };
};

const artifactContracts = new Set<WorkflowArtifactContract>(["any", "text", "structured_data", "image", "document", "decision", "deliverable"]);

function explicitContract(node: WorkflowNodeDefinition, key: "inputArtifactType" | "outputArtifactType") {
  const value = node.metadata[key];
  return typeof value === "string" && artifactContracts.has(value as WorkflowArtifactContract) ? value as WorkflowArtifactContract : undefined;
}

function inferredInputContract(node: WorkflowNodeDefinition): WorkflowArtifactContract {
  if (node.nodeType === "human_confirmation" || node.nodeType === "deliverable" || node.nodeType === "manager") return "any";
  if (node.requiredCapabilities.includes("image_generation")) return "structured_data";
  return "any";
}

function inferredOutputContract(node: WorkflowNodeDefinition): WorkflowArtifactContract {
  if (node.nodeType === "human_confirmation") return "decision";
  if (node.nodeType === "deliverable") return "deliverable";
  if (node.requiredCapabilities.includes("image_generation")) return "image";
  return "structured_data";
}

function contractsCompatible(source: WorkflowArtifactContract, target: WorkflowArtifactContract) {
  if (target === "any" || source === target) return true;
  if (target === "structured_data" && (source === "text" || source === "decision")) return true;
  if (target === "text" && source === "structured_data") return true;
  if (target === "document" && source === "text") return true;
  return false;
}

export function preflightWorkflow(input: unknown, options?: { employees?: WorkflowPreflightEmployee[] }): WorkflowPreflightResult {
  const parsed = workflowDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue): WorkflowPreflightIssue => ({
      code: "SCHEMA_INVALID",
      severity: "error",
      title: "工作流定义不完整",
      message: `${issue.path.join(".") || "工作流"}：${issue.message}`,
      suggestion: "补全工作环节和连接配置后重新检查。",
      nodeIds: [],
      edgeIds: []
    }));
    return { executable: false, issues, order: [], summary: { errors: issues.length, warnings: 0 } };
  }

  const workflow = parsed.data;
  const enabledNodes = workflow.nodes.filter((node) => node.enabled);
  const enabledNodeIds = new Set(enabledNodes.map((node) => node.id));
  const issues: WorkflowPreflightIssue[] = [];
  const addIssue = (issue: Omit<WorkflowPreflightIssue, "nodeIds" | "edgeIds"> & { nodeIds?: string[]; edgeIds?: string[] }) => {
    issues.push({ ...issue, nodeIds: issue.nodeIds ?? [], edgeIds: issue.edgeIds ?? [] });
  };

  const nodeIdCounts = new Map<string, number>();
  const edgeIdCounts = new Map<string, number>();
  for (const node of workflow.nodes) nodeIdCounts.set(node.id, (nodeIdCounts.get(node.id) ?? 0) + 1);
  for (const edge of workflow.edges) edgeIdCounts.set(edge.id, (edgeIdCounts.get(edge.id) ?? 0) + 1);
  for (const [nodeId, count] of nodeIdCounts) if (count > 1) addIssue({ code: "DUPLICATE_NODE_ID", severity: "error", title: "工作环节标识重复", message: `存在 ${count} 个相同标识的工作环节。`, suggestion: "删除重复环节后重新添加。", nodeIds: [nodeId] });
  for (const [edgeId, count] of edgeIdCounts) if (count > 1) addIssue({ code: "DUPLICATE_EDGE_ID", severity: "error", title: "连接标识重复", message: `存在 ${count} 条相同标识的连接。`, suggestion: "删除重复连接后重新连接。", edgeIds: [edgeId] });

  const adjacency = new Map(enabledNodes.map((node) => [node.id, [] as string[]]));
  const reverse = new Map(enabledNodes.map((node) => [node.id, [] as string[]]));
  const indegree = new Map(enabledNodes.map((node) => [node.id, 0]));
  const outdegree = new Map(enabledNodes.map((node) => [node.id, 0]));
  const pairIds = new Map<string, string[]>();
  const enabledEdges: WorkflowEdgeDefinition[] = [];

  for (const edge of workflow.edges) {
    const sourceExists = nodeIdCounts.has(edge.sourceNodeId);
    const targetExists = nodeIdCounts.has(edge.targetNodeId);
    if (!sourceExists || !targetExists) {
      addIssue({ code: "DANGLING_EDGE", severity: "error", title: "连接指向不存在的环节", message: `连接“${edge.id}”的${!sourceExists ? "起点" : "终点"}已不存在。`, suggestion: "删除这条连接并从有效工作环节重新连接。", edgeIds: [edge.id], nodeIds: [edge.sourceNodeId, edge.targetNodeId].filter((id) => nodeIdCounts.has(id)) });
      continue;
    }
    if (edge.sourceNodeId === edge.targetNodeId) {
      addIssue({ code: "SELF_LOOP", severity: "error", title: "工作环节不能连接自身", message: "自连接无法形成可执行的前后关系。", suggestion: "删除自连接，改为连接到其他工作环节。", nodeIds: [edge.sourceNodeId], edgeIds: [edge.id] });
      continue;
    }
    const sourceEnabled = enabledNodeIds.has(edge.sourceNodeId);
    const targetEnabled = enabledNodeIds.has(edge.targetNodeId);
    if (sourceEnabled !== targetEnabled) {
      addIssue({ code: "DISABLED_CONNECTION", severity: "error", title: "连接跨越了已停用环节", message: "连接的一端已停用，运行时不会产生完整输入。", suggestion: "启用相关工作环节，或删除这条连接。", nodeIds: [edge.sourceNodeId, edge.targetNodeId], edgeIds: [edge.id] });
    }
    if (!sourceEnabled || !targetEnabled) continue;
    enabledEdges.push(edge);
    adjacency.get(edge.sourceNodeId)?.push(edge.targetNodeId);
    reverse.get(edge.targetNodeId)?.push(edge.sourceNodeId);
    indegree.set(edge.targetNodeId, (indegree.get(edge.targetNodeId) ?? 0) + 1);
    outdegree.set(edge.sourceNodeId, (outdegree.get(edge.sourceNodeId) ?? 0) + 1);
    const pairKey = `${edge.sourceNodeId}->${edge.targetNodeId}`;
    pairIds.set(pairKey, [...(pairIds.get(pairKey) ?? []), edge.id]);
  }

  for (const [pair, edgeIds] of pairIds) if (edgeIds.length > 1) {
    addIssue({ code: "DUPLICATE_CONNECTION", severity: "warning", title: "两个环节存在重复连接", message: `连接 ${pair} 被配置了 ${edgeIds.length} 次，可能导致输入重复。`, suggestion: "保留一条包含完整映射的连接即可。", edgeIds });
  }

  const roots = enabledNodes.filter((node) => (indegree.get(node.id) ?? 0) === 0);
  const queue = roots.map((node) => node.id);
  const workingIndegree = new Map(indegree);
  const order: string[] = [];
  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (!nodeId) break;
    order.push(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) {
      const degree = (workingIndegree.get(next) ?? 1) - 1;
      workingIndegree.set(next, degree);
      if (degree === 0) queue.push(next);
    }
  }
  const cyclicNodeIds = enabledNodes.map((node) => node.id).filter((nodeId) => !order.includes(nodeId));
  if (cyclicNodeIds.length > 0) {
    const cyclicSet = new Set(cyclicNodeIds);
    addIssue({ code: "CYCLE", severity: "error", title: "工作流存在循环依赖", message: `有 ${cyclicNodeIds.length} 个工作环节互相等待，运行无法确定起点。`, suggestion: "删除其中一条回连线，使所有连接保持单向前进。", nodeIds: cyclicNodeIds, edgeIds: enabledEdges.filter((edge) => cyclicSet.has(edge.sourceNodeId) && cyclicSet.has(edge.targetNodeId)).map((edge) => edge.id) });
  }

  const isUpstream = (sourceId: string, targetId: string) => {
    const seen = new Set<string>();
    const pending = [sourceId];
    while (pending.length > 0) {
      const nodeId = pending.shift();
      if (!nodeId || seen.has(nodeId)) continue;
      if (nodeId === targetId) return true;
      seen.add(nodeId);
      pending.push(...(adjacency.get(nodeId) ?? []));
    }
    return false;
  };
  for (const node of enabledNodes.filter((item) => item.nodeType === "human_confirmation" && item.reviewNodeId)) {
    const review = workflow.nodes.find((item) => item.id === node.reviewNodeId);
    if (!review) addIssue({ code: "REVIEW_NODE_MISSING", severity: "error", title: "人工确认引用的审核对象不存在", message: `“${node.name}”找不到需要审核的工作环节。`, suggestion: "重新指定一个有效的上游工作环节。", nodeIds: [node.id] });
    else if (!review.enabled) addIssue({ code: "REVIEW_NODE_DISABLED", severity: "error", title: "人工确认的审核对象已停用", message: `“${node.name}”无法审核已停用的“${review.name}”。`, suggestion: "启用审核对象，或重新指定其他上游成果。", nodeIds: [node.id, review.id] });
    else if (!isUpstream(review.id, node.id)) addIssue({ code: "REVIEW_NODE_NOT_UPSTREAM", severity: "error", title: "人工确认没有位于审核对象之后", message: `“${review.name}”的成果不会流入“${node.name}”。`, suggestion: "调整连接，让审核对象位于人工确认的上游。", nodeIds: [node.id, review.id] });
  }

  const deliverables = enabledNodes.filter((node) => node.nodeType === "deliverable");
  if (deliverables.length === 0) addIssue({ code: "NO_DELIVERABLE", severity: "error", title: "流程没有最终交付", message: "当前连接中没有一个启用的正式交付环节，成果无法闭环归档。", suggestion: "添加“正式交付”环节，并把最终成果连接到它。" });
  if (deliverables.length > 1) addIssue({ code: "MULTIPLE_DELIVERABLES", severity: "warning", title: "流程包含多个最终交付", message: `当前有 ${deliverables.length} 个正式交付环节，请确认是否需要并行交付。`, suggestion: "如果只需要一个结果，请合并分支后保留一个正式交付。", nodeIds: deliverables.map((node) => node.id) });
  if (roots.length > 1) addIssue({ code: "MULTIPLE_STARTS", severity: "warning", title: "流程存在多个入口", message: `当前有 ${roots.length} 个没有上游输入的起始环节，它们会分别从项目 Brief 启动。`, suggestion: "如果这些环节不是并行任务，请把它们连接成单一入口。", nodeIds: roots.map((node) => node.id) });

  for (const deliverable of deliverables) {
    if ((indegree.get(deliverable.id) ?? 0) === 0) addIssue({ code: "DELIVERABLE_WITHOUT_INPUT", severity: "error", title: "正式交付没有接收成果", message: `“${deliverable.name}”没有任何上游输入。`, suggestion: "把最终审核或成果环节连接到正式交付。", nodeIds: [deliverable.id] });
    if ((outdegree.get(deliverable.id) ?? 0) > 0) addIssue({ code: "DELIVERABLE_HAS_OUTPUT", severity: "error", title: "正式交付后仍有后续步骤", message: `“${deliverable.name}”必须是流程终点。`, suggestion: "删除正式交付之后的连接，或把交付环节移动到最后。", nodeIds: [deliverable.id], edgeIds: enabledEdges.filter((edge) => edge.sourceNodeId === deliverable.id).map((edge) => edge.id) });
  }

  const reachesDeliverable = new Set<string>();
  const reverseQueue = deliverables.map((node) => node.id);
  while (reverseQueue.length > 0) {
    const nodeId = reverseQueue.shift();
    if (!nodeId || reachesDeliverable.has(nodeId)) continue;
    reachesDeliverable.add(nodeId);
    reverseQueue.push(...(reverse.get(nodeId) ?? []));
  }
  for (const node of enabledNodes) {
    const incoming = indegree.get(node.id) ?? 0;
    const outgoing = outdegree.get(node.id) ?? 0;
    if (incoming === 0 && outgoing === 0) addIssue({ code: "ISOLATED_NODE", severity: "error", title: "存在孤立工作环节", message: `“${node.name}”没有连接到流程。`, suggestion: "把它连接到上游和下游，或从画布删除。", nodeIds: [node.id] });
    else if (node.nodeType !== "deliverable" && outgoing === 0) addIssue({ code: "DEAD_END", severity: "error", title: "流程存在断头分支", message: `“${node.name}”产生的成果没有流向正式交付。`, suggestion: "将它连接到下一工作环节或正式交付。", nodeIds: [node.id] });
    else if (deliverables.length > 0 && !reachesDeliverable.has(node.id)) addIssue({ code: "NO_PATH_TO_DELIVERABLE", severity: "error", title: "工作环节无法到达最终交付", message: `“${node.name}”所在分支不会产生可交付结果。`, suggestion: "调整连接，使该分支最终汇入正式交付。", nodeIds: [node.id] });
    if (node.nodeType === "human_confirmation" && incoming === 0) addIssue({ code: "HUMAN_WITHOUT_INPUT", severity: "error", title: "人工确认没有待审核成果", message: `“${node.name}”前面没有可供人工判断的结果。`, suggestion: "把需要审核的工作环节连接到人工确认。", nodeIds: [node.id] });
    if (node.nodeType === "merge" && incoming < 2) addIssue({ code: "MERGE_WITH_ONE_INPUT", severity: "warning", title: "汇合环节没有汇合多个分支", message: `“${node.name}”目前只有 ${incoming} 个上游输入。`, suggestion: "连接至少两个分支，或改用普通工作环节。", nodeIds: [node.id] });
  }

  for (const node of enabledNodes) {
    for (const binding of node.inputBindings) {
      if (!nodeIdCounts.has(binding.sourceNodeId)) {
        addIssue({ code: "INPUT_SOURCE_MISSING", severity: "error", title: "输入引用的上游环节不存在", message: `“${node.name}”引用了已删除的输入来源“${binding.sourceNodeId}”。`, suggestion: "删除这项输入绑定，或重新选择有效上游。", nodeIds: [node.id] });
        continue;
      }
      const edge = enabledEdges.find((item) => item.sourceNodeId === binding.sourceNodeId && item.targetNodeId === node.id);
      if (!edge) addIssue({ code: "INPUT_WITHOUT_EDGE", severity: "error", title: "必需输入没有连接", message: `“${node.name}”声明了来自“${binding.sourceNodeId}”的输入，但画布上没有对应连接。`, suggestion: "建立对应连接，或删除这项输入绑定。", nodeIds: [node.id, binding.sourceNodeId] });
      else if (!edge.mappings.some((mapping) => mapping.sourcePath === binding.sourcePath && mapping.targetPath === binding.targetPath)) addIssue({ code: "INPUT_MAPPING_MISMATCH", severity: "error", title: "上下游数据映射不一致", message: `“${node.name}”需要的 ${binding.targetPath} 没有从上游正确映射。`, suggestion: "修改连接的数据映射，使来源路径和接收路径一致。", nodeIds: [node.id, binding.sourceNodeId], edgeIds: [edge.id] });
    }
  }

  for (const edge of enabledEdges) {
    const source = enabledNodes.find((node) => node.id === edge.sourceNodeId);
    const target = enabledNodes.find((node) => node.id === edge.targetNodeId);
    if (!source || !target) continue;
    const explicitSource = explicitContract(source, "outputArtifactType");
    const explicitTarget = explicitContract(target, "inputArtifactType");
    const sourceContract = explicitSource ?? inferredOutputContract(source);
    const targetContract = explicitTarget ?? inferredInputContract(target);
    if (!contractsCompatible(sourceContract, targetContract)) addIssue({
      code: "DATA_CONTRACT_MISMATCH",
      severity: explicitSource || explicitTarget ? "error" : "warning",
      title: "上下游成果类型不兼容",
      message: `“${source.name}”输出 ${sourceContract}，但“${target.name}”需要 ${targetContract}。`,
      suggestion: "调整任一环节的输入/输出类型，或插入一个格式转换工作环节。",
      nodeIds: [source.id, target.id],
      edgeIds: [edge.id]
    });
  }

  if (options?.employees) {
    const employeeById = new Map(options.employees.map((employee) => [employee.id, employee]));
    for (const node of enabledNodes.filter((item) => item.nodeType === "agent_task" || item.nodeType === "manager")) {
      const employee = node.assigneeEmployeeId ? employeeById.get(node.assigneeEmployeeId) : undefined;
      if (!employee) {
        addIssue({ code: "UNASSIGNED_EMPLOYEE", severity: node.requiredCapabilities.length > 0 ? "error" : "warning", title: "工作环节尚未指派员工", message: `“${node.name}”没有可执行任务的 AI 员工。`, suggestion: "在右侧配置中选择一位在岗员工。", nodeIds: [node.id] });
        continue;
      }
      if (employee.status !== "active") addIssue({ code: "EMPLOYEE_INACTIVE", severity: "error", title: "指派员工当前不可用", message: `“${node.name}”指派的员工不在岗。`, suggestion: "更换为在岗员工，或在员工中心启用该员工。", nodeIds: [node.id] });
      if (node.assigneeEmployeeVersionId && employee.versionId && node.assigneeEmployeeVersionId !== employee.versionId) addIssue({ code: "EMPLOYEE_VERSION_STALE", severity: "warning", title: "员工配置不是最新版本", message: `“${node.name}”仍绑定员工的旧版本配置。`, suggestion: "重新选择该员工以同步最新模型与能力。", nodeIds: [node.id] });
      const missingCapabilities = node.requiredCapabilities.filter((key) => !employee.capabilityKeys.includes(key));
      if (missingCapabilities.length > 0) addIssue({ code: "CAPABILITY_MISSING", severity: "error", title: "员工缺少执行能力", message: `“${node.name}”缺少：${missingCapabilities.join("、")}。`, suggestion: "更换员工，或在员工中心为其配置所需能力。", nodeIds: [node.id] });
    }
  }

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return { executable: errors === 0, issues, order: cyclicNodeIds.length > 0 ? [] : order, summary: { errors, warnings } };
}

export function validateWorkflow(input: unknown): WorkflowValidationResult {
  const parsed = workflowDefinitionSchema.safeParse(input);
  if (!parsed.success) return { valid: false, errors: parsed.error.issues.map((issue) => issue.message) };
  const workflow = parsed.data;
  const errors: string[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const node of workflow.nodes) {
    if (nodeIds.has(node.id)) errors.push(`节点 ID 重复：${node.id}`);
    nodeIds.add(node.id);
  }
  for (const edge of workflow.edges) {
    if (edgeIds.has(edge.id)) errors.push(`连线 ID 重复：${edge.id}`);
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.sourceNodeId)) errors.push(`连线 ${edge.id} 的来源节点不存在`);
    if (!nodeIds.has(edge.targetNodeId)) errors.push(`连线 ${edge.id} 的目标节点不存在`);
    if (edge.sourceNodeId === edge.targetNodeId) errors.push(`连线 ${edge.id} 不能自环`);
  }
  const humanNodes = workflow.nodes.filter((node) => node.nodeType === "human_confirmation");
  for (const node of humanNodes) {
    if (node.reviewNodeId && !nodeIds.has(node.reviewNodeId)) errors.push(`人工确认节点 ${node.id} 的复核节点不存在`);
  }
  for (const node of workflow.nodes) {
    for (const binding of node.inputBindings) {
      if (!nodeIds.has(binding.sourceNodeId)) errors.push(`节点 ${node.id} 的输入来源 ${binding.sourceNodeId} 不存在`);
      if (binding.sourceNodeId === node.id) errors.push(`节点 ${node.id} 的输入不能来自自身`);
    }
  }
  let order: string[] = [];
  if (errors.length === 0) {
    try { order = topologicalSort(workflow); } catch (error) { errors.push(error instanceof Error ? error.message : "工作流包含循环"); }
  }
  if (errors.length === 0) {
    for (const node of humanNodes.filter((item) => item.enabled && item.reviewNodeId)) {
      const review = workflow.nodes.find((item) => item.id === node.reviewNodeId);
      if (!review?.enabled) errors.push(`人工确认节点 ${node.id} 的复核节点必须启用`);
      else if (review.id === node.id) errors.push(`人工确认节点 ${node.id} 不能复核自身`);
      else if (order.indexOf(review.id) >= order.indexOf(node.id)) errors.push(`人工确认节点 ${node.id} 的复核节点必须位于其上游`);
    }
    for (const edge of workflow.edges) {
      const source = workflow.nodes.find((item) => item.id === edge.sourceNodeId);
      const target = workflow.nodes.find((item) => item.id === edge.targetNodeId);
      if (!source || !target || !target.enabled || !edge.mappings.some((mapping) => mapping.required)) continue;
      if (!source.enabled) errors.push(`连线 ${edge.id} 的必需输入来源必须启用`);
      else if (order.indexOf(source.id) >= order.indexOf(target.id)) errors.push(`连线 ${edge.id} 的输入来源必须位于目标节点上游`);
    }
    for (const node of workflow.nodes.filter((item) => item.enabled)) {
      for (const binding of node.inputBindings.filter((item) => item.required)) {
        const source = workflow.nodes.find((item) => item.id === binding.sourceNodeId);
        if (!source?.enabled) errors.push(`节点 ${node.id} 的必需输入来源 ${binding.sourceNodeId} 必须启用`);
        else if (order.indexOf(source.id) >= order.indexOf(node.id)) errors.push(`节点 ${node.id} 的输入来源 ${source.id} 必须位于其上游`);
      }
    }
  }
  return errors.length > 0 ? { valid: false, errors } : { valid: true, order };
}

export function topologicalSort(workflow: WorkflowDefinition): string[] {
  const enabled = workflow.nodes.filter((node) => node.enabled).map((node) => node.id);
  const enabledSet = new Set(enabled);
  const indegree = new Map(enabled.map((id) => [id, 0]));
  const adjacency = new Map(enabled.map((id) => [id, [] as string[]]));
  for (const edge of workflow.edges) {
    if (!enabledSet.has(edge.sourceNodeId) || !enabledSet.has(edge.targetNodeId)) continue;
    indegree.set(edge.targetNodeId, (indegree.get(edge.targetNodeId) ?? 0) + 1);
    adjacency.get(edge.sourceNodeId)?.push(edge.targetNodeId);
  }
  const queue = workflow.nodes.filter((node) => node.enabled && indegree.get(node.id) === 0).map((node) => node.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    order.push(id);
    for (const next of adjacency.get(id) ?? []) {
      const nextDegree = (indegree.get(next) ?? 1) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) queue.push(next);
    }
  }
  if (order.length !== enabled.length) throw new Error("工作流必须是无环图");
  return order;
}

function pointerParts(pointer: string): string[] {
  return pointer.split("/").slice(1).map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function readPointer(source: unknown, pointer: string): unknown {
  return pointerParts(pointer).reduce<unknown>((value, key) => {
    if (typeof value !== "object" || value === null || !(key in value)) return undefined;
    return (value as Record<string, unknown>)[key];
  }, source);
}

export function writePointer(target: Record<string, unknown>, pointer: string, value: unknown): void {
  const parts = pointerParts(pointer);
  let cursor = target;
  parts.forEach((part, index) => {
    if (index === parts.length - 1) { cursor[part] = value; return; }
    const next = cursor[part];
    if (typeof next !== "object" || next === null || Array.isArray(next)) cursor[part] = {};
    cursor = cursor[part] as Record<string, unknown>;
  });
}

export function mapEdgeOutput(source: unknown, mappings: WorkflowEdgeDefinition["mappings"]): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const mapping of mappings) {
    const value = readPointer(source, mapping.sourcePath);
    if (value === undefined && mapping.required) throw new Error(`必需映射缺失：${mapping.sourcePath}`);
    if (value !== undefined) writePointer(output, mapping.targetPath, value);
  }
  return output;
}

export type NodeOutputPacket = {
  nodeId: string;
  value: unknown;
  artifactIds: string[];
};

export function buildContextPackage(input: {
  definition: WorkflowDefinition;
  projectId: string;
  runId: string;
  nodeId: string;
  brief: string;
  outputs: NodeOutputPacket[];
  humanFeedback?: string;
}): ContextPackage {
  const node = input.definition.nodes.find((item) => item.id === input.nodeId);
  if (!node) throw new Error(`上下文目标节点不存在：${input.nodeId}`);
  const outputByNode = new Map(input.outputs.map((item) => [item.nodeId, item]));
  const inputs: Record<string, unknown> = {};
  const artifactIds = new Set<string>();

  const applyMappings = (
    sourceNodeId: string,
    mappings: WorkflowEdgeDefinition["mappings"],
    label: string
  ) => {
    const source = outputByNode.get(sourceNodeId);
    try {
      const mapped = mapEdgeOutput(source?.value, mappings);
      mergeRecords(inputs, mapped);
      source?.artifactIds.forEach((id) => artifactIds.add(id));
    } catch (error) {
      const message = error instanceof Error ? error.message : "输入映射失败";
      throw new Error(`节点 ${node.id} 的${label}映射失败：${message}`);
    }
  };

  for (const edge of input.definition.edges.filter((item) => item.targetNodeId === node.id)) {
    applyMappings(edge.sourceNodeId, edge.mappings, `连线 ${edge.id}`);
  }
  for (const binding of node.inputBindings) {
    applyMappings(binding.sourceNodeId, [{
      sourcePath: binding.sourcePath,
      targetPath: binding.targetPath,
      required: binding.required
    }], `输入 ${binding.sourceNodeId}`);
  }

  return contextPackageSchema.parse({
    projectId: input.projectId,
    runId: input.runId,
    nodeId: input.nodeId,
    brief: input.brief,
    inputs,
    artifactIds: [...artifactIds],
    ...(input.humanFeedback ? { humanFeedback: input.humanFeedback } : {})
  });
}

function mergeRecords(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    const current = target[key];
    if (isPlainRecord(current) && isPlainRecord(value)) mergeRecords(current, value);
    else target[key] = value;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function applyGraphPatch(workflow: WorkflowDefinition, input: GraphPatch): WorkflowDefinition {
  const patch = graphPatchSchema.parse(input);
  let next: WorkflowDefinition = structuredClone(workflow);
  if (patch.operation === "UPDATE_NODE") {
    next.nodes = next.nodes.map((node) => node.id === patch.nodeId ? workflowNodeSchema.parse({ ...node, ...patch.changes, id: node.id }) : node);
  }
  if (patch.operation === "REMOVE_NODE") {
    next.nodes = next.nodes.filter((node) => node.id !== patch.nodeId);
    next.edges = next.edges.filter((edge) => edge.sourceNodeId !== patch.nodeId && edge.targetNodeId !== patch.nodeId);
  }
  if (patch.operation === "CONNECT") next.edges = [...next.edges, patch.edge];
  if (patch.operation === "INSERT_NODE") {
    const node = workflowNodeSchema.parse({ ...patch.node, id: `node-${crypto.randomUUID()}` });
    const replaced = next.edges.find((edge) => edge.sourceNodeId === patch.afterNodeId && edge.targetNodeId === patch.beforeNodeId);
    next.edges = next.edges.filter((edge) => edge.id !== replaced?.id);
    next.nodes = [...next.nodes, node];
    next.edges.push(
      workflowEdgeSchema.parse({ id: `edge-${crypto.randomUUID()}`, sourceNodeId: patch.afterNodeId, targetNodeId: node.id, mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} }),
      workflowEdgeSchema.parse({ id: `edge-${crypto.randomUUID()}`, sourceNodeId: node.id, targetNodeId: patch.beforeNodeId, mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} })
    );
  }
  const validation = validateWorkflow(next);
  if (!validation.valid) throw new Error(validation.errors.join("；"));
  return workflowDefinitionSchema.parse(next);
}

export function canonicalWorkflowHash(workflow: WorkflowDefinition): string {
  const canonicalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => [key, canonicalize(nested)]));
    }
    return value;
  };
  const canonical = JSON.stringify(canonicalize(workflow));
  let hash = 2166136261;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= canonical.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `wf-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function artifactLineage(artifacts: Artifact[], artifactId: string): Artifact[] {
  const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const seen = new Set<string>();
  const ordered: Artifact[] = [];
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const artifact = byId.get(id);
    if (!artifact) return;
    artifact.inputArtifactIds.forEach(visit);
    ordered.push(artifact);
  };
  visit(artifactId);
  return ordered;
}
