export type NodeType = "manager" | "agent_task" | "human_confirmation" | "merge" | "deliverable";
export type RunStatus = "queued" | "running" | "waiting_human" | "completed" | "failed" | "canceled";
export type NodeRunStatus = "waiting" | "queued" | "running" | "completed" | "waiting_human" | "failed" | "disabled";

export type WorkflowNode = {
  id: string;
  nodeType: NodeType;
  name: string;
  description?: string;
  assigneeEmployeeId?: string | undefined;
  assigneeEmployeeVersionId?: string | undefined;
  customInstruction?: string;
  defaultInstruction?: string;
  inputBindings: { sourceNodeId?: string; sourcePath: string; targetPath: string }[];
  outputSchema?: Record<string, unknown>;
  requiredCapabilities: string[];
  requiresHumanConfirmation: boolean;
  optional: boolean;
  enabled: boolean;
  position: { x: number; y: number };
  retryPolicy?: { maxAttempts: number };
  metadata?: Record<string, unknown>;
};

export type WorkflowEdge = {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  mappings: { sourcePath: string; targetPath: string; required?: boolean }[];
  metadata?: Record<string, unknown>;
};

export type WorkflowDefinition = {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  settings: { executionMode: "sequential"; maxNodeAttempts: number };
};

export type EmployeeOption = { id: string; versionId?: string | undefined; name: string; role: string; description?: string | undefined; avatar?: string | null | undefined; status: string; modelProvider?: string | undefined; modelId?: string | undefined; capabilities: { key: string; name: string }[] };
export type WorkflowPayload = { project: { id: string; name: string; brief: string; status: string }; workflowId: string; version: number; definition: WorkflowDefinition; employees: EmployeeOption[] };
export type WorkStageTemplate = {
  id: string;
  key: string;
  name: string;
  description: string;
  nodeType: "agent_task" | "manager" | "human_confirmation";
  defaultEmployeeId?: string | null;
  requiredCapabilities: string[];
  defaultInstruction: string;
  requiresHumanConfirmation: boolean;
  enabled: boolean;
  sortOrder: number;
  defaultEmployee?: { id: string; name: string; role: string } | null;
};

export type RunEvent = { id: number; runId: string; eventType: string; nodeId?: string | null; nodeRunId?: string | null; payload: Record<string, unknown>; createdAt: string };
export type Artifact = { id: string; projectId: string; runId: string; nodeRunId?: string | null; title: string; artifactType: string; content: Record<string, unknown> | null; storageKey?: string | null; createdByEmployeeId?: string | null; inputArtifactIds: string[]; version: number; isMock: boolean; createdAt: string };
export type RunSnapshot = { id: string; projectId: string; workflowVersionId: string; status: RunStatus; currentNodeId?: string | null; progress: number; startedAt?: string | null; completedAt?: string | null; error?: string | null; usage: { calls: number; promptTokens: number; completionTokens: number; imagesGenerated: number; latencyMs: number }; nodeRuns: { nodeId: string; status: NodeRunStatus; attempt: number }[]; artifacts: Artifact[] };
