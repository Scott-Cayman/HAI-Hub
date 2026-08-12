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
  artifactType: z.enum(["project_understanding", "visual_requirement", "image", "manager_report", "deliverable", "document"]),
  content: z.record(z.string(), z.unknown()),
  storageKey: z.string().nullable(),
  inputArtifactIds: z.array(z.string().uuid()),
  createdByEmployeeId: z.string().uuid().nullable(),
  createdByEmployeeVersionId: z.string().uuid().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string()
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
  "AGENT_STARTED", "AGENT_COMPLETED", "CAPABILITY_STARTED", "CAPABILITY_COMPLETED",
  "ARTIFACT_CREATED", "HANDOFF_STARTED", "HANDOFF_COMPLETED", "WAITING_HUMAN",
  "HUMAN_DECISION_RECEIVED", "GRAPH_PATCH_PROPOSED", "GRAPH_PATCH_APPLIED",
  "NODE_COMPLETED", "NODE_FAILED", "RUN_RESUMED", "RUN_COMPLETED", "RUN_FAILED"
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
export type HumanDecision = z.infer<typeof humanDecisionSchema>;
export type Artifact = z.infer<typeof artifactSchema>;
export type ContextPackage = z.infer<typeof contextPackageSchema>;
export type RunEvent = z.infer<typeof runEventSchema>;
export type RunEventType = z.infer<typeof runEventTypeSchema>;
export type GraphPatch = z.infer<typeof graphPatchSchema>;
export type GraphPatchProposal = z.infer<typeof graphPatchProposalSchema>;

export type WorkflowValidationResult = { valid: true; order: string[] } | { valid: false; errors: string[] };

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
