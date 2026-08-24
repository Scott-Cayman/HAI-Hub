import { bigint, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const employeeStatusEnum = pgEnum("employee_status", ["draft", "active", "inactive", "archived"]);
export const workflowStatusEnum = pgEnum("workflow_status", ["draft", "published", "archived"]);
export const runStatusEnum = pgEnum("run_status", ["queued", "running", "pausing", "paused", "waiting_human", "completed", "failed", "canceled"]);
export const nodeRunStatusEnum = pgEnum("node_run_status", ["waiting", "running", "completed", "waiting_human", "failed", "disabled"]);
export const decisionActionEnum = pgEnum("decision_action", ["approve", "request_changes", "reject", "regenerate"]);
export const patchStatusEnum = pgEnum("patch_status", ["proposed", "applied", "rejected"]);

const createdUpdated = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  ...createdUpdated
});

export const modelPolicies = pgTable("model_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  provider: text("provider").notNull(),
  modelId: text("model_id").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  ...createdUpdated
});

export const apiChannels = pgTable("api_channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  platform: text("platform").notNull(),
  capabilities: jsonb("capabilities").$type<string[]>().default([]).notNull(),
  baseUrl: text("base_url").notNull(),
  authType: text("auth_type").notNull().default("bearer"),
  authHeaderName: text("auth_header_name"),
  secretCiphertext: text("secret_ciphertext"),
  secretHint: text("secret_hint"),
  defaultModel: text("default_model"),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  isDefault: boolean("is_default").default(false).notNull(),
  lastTestStatus: text("last_test_status").notNull().default("untested"),
  lastTestMode: text("last_test_mode"),
  lastTestLatencyMs: integer("last_test_latency_ms"),
  lastTestMessage: text("last_test_message"),
  lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
  ...createdUpdated
}, (table) => [index("api_channels_platform_idx").on(table.platform, table.enabled)]);

export const runtimeWorkers = pgTable("runtime_workers", {
  workerId: text("worker_id").primaryKey(),
  status: text("status").notNull().default("online"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [index("runtime_workers_last_seen_idx").on(table.lastSeenAt)]);

export const aiEmployees = pgTable("ai_employees", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  bio: text("bio").notNull().default(""),
  status: employeeStatusEnum("status").notNull().default("draft"),
  avatarSeed: text("avatar_seed").notNull(),
  currentVersionId: uuid("current_version_id"),
  ...createdUpdated
}, (table) => [index("ai_employees_status_idx").on(table.status)]);

export const aiEmployeeVersions = pgTable("ai_employee_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  employeeId: uuid("employee_id").notNull().references(() => aiEmployees.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  rolePrompt: text("role_prompt").notNull(),
  modelPolicyId: uuid("model_policy_id").notNull().references(() => modelPolicies.id),
  defaultTask: text("default_task").notNull().default(""),
  outputRequirements: text("output_requirements").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [uniqueIndex("employee_version_unique").on(table.employeeId, table.version)]);

export const capabilities = pgTable("capabilities", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  providerType: text("provider_type").notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  configSchema: jsonb("config_schema").$type<Record<string, unknown>>().default({}).notNull(),
  riskLevel: text("risk_level").notNull().default("read"),
  ...createdUpdated
});

export const employeeCapabilities = pgTable("employee_capabilities", {
  employeeVersionId: uuid("employee_version_id").notNull().references(() => aiEmployeeVersions.id, { onDelete: "cascade" }),
  capabilityId: uuid("capability_id").notNull().references(() => capabilities.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(true).notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull()
}, (table) => [primaryKey({ columns: [table.employeeVersionId, table.capabilityId] })]);

export const workStageTemplates = pgTable("work_stage_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  nodeType: text("node_type").notNull().default("agent_task"),
  defaultEmployeeId: uuid("default_employee_id").references(() => aiEmployees.id, { onDelete: "set null" }),
  requiredCapabilities: jsonb("required_capabilities").$type<string[]>().default([]).notNull(),
  defaultInstruction: text("default_instruction").notNull().default(""),
  requiresHumanConfirmation: boolean("requires_human_confirmation").default(false).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  sortOrder: integer("sort_order").default(100).notNull(),
  ...createdUpdated
}, (table) => [index("work_stage_templates_order_idx").on(table.enabled, table.sortOrder)]);

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  brief: text("brief").notNull(),
  briefStorageKey: text("brief_storage_key"),
  understanding: jsonb("understanding").$type<Record<string, unknown>>().default({}).notNull(),
  status: text("status").notNull().default("draft"),
  ...createdUpdated
}, (table) => [index("projects_owner_idx").on(table.ownerId)]);

export const documentParseJobs = pgTable("document_parse_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  sourceName: text("source_name").notNull(),
  sourceMimeType: text("source_mime_type").notNull(),
  sourceSize: integer("source_size").notNull(),
  sourceStorageKey: text("source_storage_key").notNull(),
  parsedStorageKey: text("parsed_storage_key"),
  provider: text("provider").notNull().default("mineru"),
  providerTaskId: text("provider_task_id"),
  providerDataId: text("provider_data_id"),
  modelVersion: text("model_version").notNull().default("vlm"),
  status: text("status").notNull().default("uploaded"),
  progress: jsonb("progress").$type<Record<string, unknown>>().default({}).notNull(),
  error: text("error"),
  ...createdUpdated
}, (table) => [
  index("document_parse_jobs_owner_idx").on(table.ownerId, table.createdAt),
  index("document_parse_jobs_project_idx").on(table.projectId, table.createdAt),
  index("document_parse_jobs_status_idx").on(table.status, table.updatedAt)
]);

export const gptCapabilitySessions = pgTable("gpt_capability_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  channelId: uuid("channel_id").notNull().references(() => apiChannels.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  employeeVersionId: uuid("employee_version_id").references(() => aiEmployeeVersions.id, { onDelete: "set null" }),
  agentKey: text("agent_key").notNull(),
  capabilityKey: text("capability_key").notNull(),
  remoteSessionId: text("remote_session_id").notNull(),
  remoteRequestId: text("remote_request_id"),
  remoteStatus: text("remote_status"),
  providerThreadId: text("provider_thread_id"),
  status: text("status").notNull().default("active"),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  ...createdUpdated
}, (table) => [
  uniqueIndex("gpt_capability_session_scope_unique").on(table.channelId, table.projectId, table.agentKey, table.capabilityKey),
  index("gpt_capability_sessions_project_idx").on(table.projectId, table.lastUsedAt)
]);

export const workflowDefinitions = pgTable("workflow_definitions", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  currentVersion: integer("current_version").notNull().default(1),
  ...createdUpdated
}, (table) => [uniqueIndex("workflow_project_unique").on(table.projectId)]);

export const workflowVersions = pgTable("workflow_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowDefinitionId: uuid("workflow_definition_id").notNull().references(() => workflowDefinitions.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  status: workflowStatusEnum("status").notNull().default("draft"),
  definition: jsonb("definition").$type<Record<string, unknown>>().notNull(),
  definitionHash: text("definition_hash").notNull(),
  lockVersion: integer("lock_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true })
}, (table) => [uniqueIndex("workflow_version_unique").on(table.workflowDefinitionId, table.version)]);

export const workflowNodes = pgTable("workflow_nodes", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id, { onDelete: "cascade" }),
  nodeKey: text("node_key").notNull(),
  nodeType: text("node_type").notNull(),
  name: text("name").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull()
}, (table) => [uniqueIndex("workflow_node_key_unique").on(table.workflowVersionId, table.nodeKey)]);

export const workflowEdges = pgTable("workflow_edges", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id, { onDelete: "cascade" }),
  edgeKey: text("edge_key").notNull(),
  sourceNodeKey: text("source_node_key").notNull(),
  targetNodeKey: text("target_node_key").notNull(),
  mappings: jsonb("mappings").$type<Array<Record<string, unknown>>>().notNull()
}, (table) => [uniqueIndex("workflow_edge_key_unique").on(table.workflowVersionId, table.edgeKey)]);

export const projectRuns = pgTable("project_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id),
  status: runStatusEnum("status").notNull().default("queued"),
  runtimeMode: text("runtime_mode").notNull().default("real"),
  currentNodeKey: text("current_node_key"),
  cursor: integer("cursor").notNull().default(0),
  context: jsonb("context").$type<Record<string, unknown>>().default({}).notNull(),
  error: text("error"),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lockedBy: text("locked_by"),
  pauseRequestedAt: timestamp("pause_requested_at", { withTimezone: true }),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  resumedAt: timestamp("resumed_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  ...createdUpdated
}, (table) => [index("project_runs_queue_idx").on(table.status, table.createdAt)]);

export const projectTasks = pgTable("project_tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => projectRuns.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  parentTaskId: uuid("parent_task_id"),
  taskKey: text("task_key").notNull(),
  nodeKey: text("node_key"),
  sequence: integer("sequence").notNull().default(0),
  title: text("title").notNull(),
  objective: text("objective").notNull().default(""),
  assigneeEmployeeId: uuid("assignee_employee_id").references(() => aiEmployees.id),
  assigneeEmployeeVersionId: uuid("assignee_employee_version_id").references(() => aiEmployeeVersions.id),
  assigneeNameSnapshot: text("assignee_name_snapshot"),
  status: text("status").notNull().default("planned"),
  acceptanceStatus: text("acceptance_status").notNull().default("pending"),
  acceptanceCriteria: jsonb("acceptance_criteria").$type<string[]>().default([]).notNull(),
  acceptanceEvidence: jsonb("acceptance_evidence").$type<Record<string, unknown>>().default({}).notNull(),
  acceptanceNote: text("acceptance_note"),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  ...createdUpdated
}, (table) => [
  uniqueIndex("project_tasks_run_key_unique").on(table.runId, table.taskKey),
  index("project_tasks_run_sequence_idx").on(table.runId, table.sequence)
]);

export const nodeRuns = pgTable("node_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => projectRuns.id, { onDelete: "cascade" }),
  nodeKey: text("node_key").notNull(),
  attempt: integer("attempt").notNull().default(1),
  status: nodeRunStatusEnum("status").notNull().default("waiting"),
  employeeId: uuid("employee_id").references(() => aiEmployees.id),
  employeeVersionId: uuid("employee_version_id").references(() => aiEmployeeVersions.id),
  modelPolicySnapshot: jsonb("model_policy_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
  capabilitiesSnapshot: jsonb("capabilities_snapshot").$type<Array<Record<string, unknown>>>().default([]).notNull(),
  promptSnapshot: text("prompt_snapshot").notNull().default(""),
  inputSnapshot: jsonb("input_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
  outputSnapshot: jsonb("output_snapshot").$type<Record<string, unknown>>().default({}).notNull(),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [uniqueIndex("node_run_attempt_unique").on(table.runId, table.nodeKey, table.attempt)]);

export const runEvents = pgTable("run_events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  runId: uuid("run_id").notNull().references(() => projectRuns.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  nodeKey: text("node_key"),
  nodeRunId: uuid("node_run_id").references(() => nodeRuns.id, { onDelete: "set null" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [index("run_events_stream_idx").on(table.runId, table.id)]);

export const artifacts = pgTable("artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  runId: uuid("run_id").references(() => projectRuns.id, { onDelete: "cascade" }),
  nodeRunId: uuid("node_run_id").references(() => nodeRuns.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  artifactType: text("artifact_type").notNull(),
  content: jsonb("content").$type<Record<string, unknown>>().default({}).notNull(),
  storageKey: text("storage_key"),
  mimeType: text("mime_type"),
  createdByEmployeeId: uuid("created_by_employee_id").references(() => aiEmployees.id),
  createdByEmployeeVersionId: uuid("created_by_employee_version_id").references(() => aiEmployeeVersions.id),
  inputArtifactIds: jsonb("input_artifact_ids").$type<string[]>().default([]).notNull(),
  version: integer("version").notNull().default(1),
  supersedesArtifactId: uuid("supersedes_artifact_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [index("artifacts_project_idx").on(table.projectId, table.createdAt), index("artifacts_run_idx").on(table.runId)]);

export const artifactVersions = pgTable("artifact_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  artifactId: uuid("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  content: jsonb("content").$type<Record<string, unknown>>().default({}).notNull(),
  storageKey: text("storage_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [uniqueIndex("artifact_version_unique").on(table.artifactId, table.version)]);

export const humanDecisions = pgTable("human_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => projectRuns.id, { onDelete: "cascade" }),
  nodeRunId: uuid("node_run_id").notNull().references(() => nodeRuns.id, { onDelete: "cascade" }),
  action: decisionActionEnum("action").notNull(),
  feedback: text("feedback").notNull().default(""),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [uniqueIndex("decision_idempotency_unique").on(table.runId, table.idempotencyKey)]);

export const graphPatchProposals = pgTable("graph_patch_proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowDefinitionId: uuid("workflow_definition_id").notNull().references(() => workflowDefinitions.id, { onDelete: "cascade" }),
  status: patchStatusEnum("status").notNull().default("proposed"),
  rationale: text("rationale").notNull(),
  patch: jsonb("patch").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const graphPatches = pgTable("graph_patches", {
  id: uuid("id").primaryKey().defaultRandom(),
  proposalId: uuid("proposal_id").references(() => graphPatchProposals.id),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id),
  patch: jsonb("patch").$type<Record<string, unknown>>().notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).defaultNow().notNull()
});

export const managerMessages = pgTable("manager_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  runId: uuid("run_id").references(() => projectRuns.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  messageType: text("message_type").notNull().default("message"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => [index("manager_messages_project_idx").on(table.projectId, table.createdAt)]);

export const modelUsage = pgTable("model_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => projectRuns.id, { onDelete: "cascade" }),
  nodeRunId: uuid("node_run_id").references(() => nodeRuns.id, { onDelete: "set null" }),
  provider: text("provider").notNull(),
  modelId: text("model_id").notNull(),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  imagesGenerated: integer("images_generated").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
