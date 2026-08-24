import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { GraphPatch, HumanDecision, ProjectUnderstanding, RunEventType, WorkflowDefinition } from "@agenthub/agent-os";
import { canonicalWorkflowHash, workflowDefinitionSchema } from "@agenthub/agent-os";
import * as schema from "./schema";
import { decryptSecret, encryptSecret, secretHint } from "./secrets";

export * from "./schema";

let client: ReturnType<typeof postgres> | undefined;
let database: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function getDb() {
  if (!database) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL 未配置");
    client = postgres(url, { max: 10, prepare: false });
    database = drizzle(client, { schema });
  }
  return database;
}

export async function closeDb(): Promise<void> { if (client) await client.end(); }

export async function listProjects() {
  return getDb().select().from(schema.projects).orderBy(desc(schema.projects.updatedAt));
}

export async function listProjectsWithLatestRun() {
  const items = await listProjects();
  return Promise.all(items.map(async (project) => ({ project, latestRun: await getLatestRunForProject(project.id) })));
}

export async function getProject(id: string) {
  const [project] = await getDb().select().from(schema.projects).where(eq(schema.projects.id, id)).limit(1);
  return project;
}

export async function createProject(input: { ownerId: string; name: string; brief: string; understanding: ProjectUnderstanding; briefStorageKey?: string }) {
  const rows = await getDb().insert(schema.projects).values(input).returning();
  return rows[0]!;
}

export async function createDocumentParseJob(input: typeof schema.documentParseJobs.$inferInsert) {
  const [job] = await getDb().insert(schema.documentParseJobs).values(input).returning();
  if (!job) throw new Error("文档解析任务创建失败");
  return job;
}

export async function getDocumentParseJob(id: string) {
  const [job] = await getDb().select().from(schema.documentParseJobs).where(eq(schema.documentParseJobs.id, id)).limit(1);
  return job;
}

export async function updateDocumentParseJob(id: string, input: Partial<typeof schema.documentParseJobs.$inferInsert>) {
  const [job] = await getDb().update(schema.documentParseJobs).set({ ...input, updatedAt: new Date() }).where(eq(schema.documentParseJobs.id, id)).returning();
  if (!job) throw new Error("文档解析任务不存在");
  return job;
}

export async function createWorkflow(projectId: string, definition: WorkflowDefinition) {
  return getDb().transaction(async (tx) => {
    const [workflow] = await tx.insert(schema.workflowDefinitions).values({ projectId, name: definition.name }).returning();
    if (!workflow) throw new Error("工作流创建失败");
    const [version] = await tx.insert(schema.workflowVersions).values({
      workflowDefinitionId: workflow.id,
      version: definition.version,
      status: "draft",
      definition,
      definitionHash: canonicalWorkflowHash(definition)
    }).returning();
    if (!version) throw new Error("工作流版本创建失败");
    await syncWorkflowProjection(tx, version.id, definition);
    return { workflow, version, definition };
  });
}

type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function syncWorkflowProjection(tx: DbTransaction, versionId: string, definition: WorkflowDefinition) {
  await tx.delete(schema.workflowNodes).where(eq(schema.workflowNodes.workflowVersionId, versionId));
  await tx.delete(schema.workflowEdges).where(eq(schema.workflowEdges.workflowVersionId, versionId));
  if (definition.nodes.length) await tx.insert(schema.workflowNodes).values(definition.nodes.map((node) => ({ workflowVersionId: versionId, nodeKey: node.id, nodeType: node.nodeType, name: node.name, config: node })));
  if (definition.edges.length) await tx.insert(schema.workflowEdges).values(definition.edges.map((edge) => ({ workflowVersionId: versionId, edgeKey: edge.id, sourceNodeKey: edge.sourceNodeId, targetNodeKey: edge.targetNodeId, mappings: edge.mappings })));
}

export async function getWorkflowForProject(projectId: string) {
  const [row] = await getDb().select({
    workflowId: schema.workflowDefinitions.id,
    versionId: schema.workflowVersions.id,
    version: schema.workflowVersions.version,
    status: schema.workflowVersions.status,
    lockVersion: schema.workflowVersions.lockVersion,
    definition: schema.workflowVersions.definition
  }).from(schema.workflowDefinitions)
    .innerJoin(schema.workflowVersions, eq(schema.workflowVersions.workflowDefinitionId, schema.workflowDefinitions.id))
    .where(eq(schema.workflowDefinitions.projectId, projectId))
    .orderBy(desc(schema.workflowVersions.version)).limit(1);
  if (!row) return undefined;
  return { ...row, definition: workflowDefinitionSchema.parse(row.definition) };
}

export async function getWorkflow(workflowId: string) {
  const [row] = await getDb().select({
    workflowId: schema.workflowDefinitions.id,
    projectId: schema.workflowDefinitions.projectId,
    versionId: schema.workflowVersions.id,
    version: schema.workflowVersions.version,
    status: schema.workflowVersions.status,
    lockVersion: schema.workflowVersions.lockVersion,
    definition: schema.workflowVersions.definition
  }).from(schema.workflowDefinitions)
    .innerJoin(schema.workflowVersions, eq(schema.workflowVersions.workflowDefinitionId, schema.workflowDefinitions.id))
    .where(eq(schema.workflowDefinitions.id, workflowId))
    .orderBy(desc(schema.workflowVersions.version)).limit(1);
  if (!row) return undefined;
  return { ...row, definition: workflowDefinitionSchema.parse(row.definition) };
}

export async function createWorkflowRevision(workflowId: string, definitionInput: unknown, expectedVersion?: number) {
  const parsed = workflowDefinitionSchema.parse(definitionInput);
  return getDb().transaction(async (tx) => {
    const [latest] = await tx.select().from(schema.workflowVersions)
      .where(eq(schema.workflowVersions.workflowDefinitionId, workflowId))
      .orderBy(desc(schema.workflowVersions.version)).limit(1);
    if (!latest) throw new Error("工作流不存在");
    if (expectedVersion !== undefined && latest.version !== expectedVersion) throw new Error("WORKFLOW_CONFLICT");
    const nextDefinition = workflowDefinitionSchema.parse({ ...parsed, version: latest.version + 1 });
    const [version] = await tx.insert(schema.workflowVersions).values({
      workflowDefinitionId: workflowId,
      version: latest.version + 1,
      status: "draft",
      definition: nextDefinition,
      definitionHash: canonicalWorkflowHash(nextDefinition)
    }).returning();
    if (!version) throw new Error("工作流版本创建失败");
    await tx.update(schema.workflowDefinitions).set({ currentVersion: version.version, updatedAt: new Date() }).where(eq(schema.workflowDefinitions.id, workflowId));
    await syncWorkflowProjection(tx, version.id, nextDefinition);
    return { ...version, definition: nextDefinition };
  });
}

export async function saveWorkflow(versionId: string, definitionInput: unknown, expectedLockVersion: number) {
  const definition = workflowDefinitionSchema.parse(definitionInput);
  return getDb().transaction(async (tx) => {
    const updated = await tx.update(schema.workflowVersions).set({
      definition,
      definitionHash: canonicalWorkflowHash(definition),
      lockVersion: sql`${schema.workflowVersions.lockVersion} + 1`
    }).where(and(eq(schema.workflowVersions.id, versionId), eq(schema.workflowVersions.lockVersion, expectedLockVersion), eq(schema.workflowVersions.status, "draft"))).returning();
    const row = updated[0];
    if (!row) throw new Error("WORKFLOW_CONFLICT");
    await syncWorkflowProjection(tx, versionId, definition);
    return { ...row, definition };
  });
}

export async function publishWorkflow(versionId: string) {
  const [row] = await getDb().update(schema.workflowVersions).set({ status: "published", publishedAt: new Date() }).where(eq(schema.workflowVersions.id, versionId)).returning();
  return row;
}

export async function listEmployees() {
  const rows = await getDb().select({ employee: schema.aiEmployees, version: schema.aiEmployeeVersions, policy: schema.modelPolicies }).from(schema.aiEmployees)
    .leftJoin(schema.aiEmployeeVersions, eq(schema.aiEmployeeVersions.id, schema.aiEmployees.currentVersionId))
    .leftJoin(schema.modelPolicies, eq(schema.modelPolicies.id, schema.aiEmployeeVersions.modelPolicyId))
    .orderBy(asc(schema.aiEmployees.createdAt));
  const versionIds = rows.flatMap((row) => row.version ? [row.version.id] : []);
  const bindings = versionIds.length ? await getDb().select({ versionId: schema.employeeCapabilities.employeeVersionId, key: schema.capabilities.key }).from(schema.employeeCapabilities)
    .innerJoin(schema.capabilities, eq(schema.capabilities.id, schema.employeeCapabilities.capabilityId))
    .where(and(inArray(schema.employeeCapabilities.employeeVersionId, versionIds), eq(schema.employeeCapabilities.enabled, true))) : [];
  return rows.map(({ employee, version, policy }) => ({
    ...employee,
    version: version ? { ...version, modelPolicyKey: policy?.key ?? "utility_fast", modelPolicyName: policy?.name ?? "未配置", modelProvider: policy?.provider ?? "openai", modelId: policy?.modelId ?? "", modelConfig: policy?.config ?? {}, capabilityKeys: bindings.filter((binding) => binding.versionId === version.id).map((binding) => binding.key) } : null
  }));
}

export async function getEmployee(id: string) { return (await listEmployees()).find((employee) => employee.id === id); }

export async function getModelPolicyByKey(key: string) {
  return (await getDb().select().from(schema.modelPolicies).where(eq(schema.modelPolicies.key, key)).limit(1))[0];
}

export type ApiChannelInput = {
  key: string;
  name: string;
  platform: string;
  capabilities: string[];
  baseUrl: string;
  authType: string;
  authHeaderName?: string | null | undefined;
  apiKey?: string | null | undefined;
  defaultModel?: string | null | undefined;
  config?: Record<string, unknown> | undefined;
  enabled?: boolean | undefined;
  isDefault?: boolean | undefined;
};

export type ApiChannelPatch = {
  key?: string | undefined;
  name?: string | undefined;
  platform?: string | undefined;
  capabilities?: string[] | undefined;
  baseUrl?: string | undefined;
  authType?: string | undefined;
  authHeaderName?: string | null | undefined;
  apiKey?: string | null | undefined;
  clearApiKey?: boolean | undefined;
  defaultModel?: string | null | undefined;
  config?: Record<string, unknown> | undefined;
  enabled?: boolean | undefined;
  isDefault?: boolean | undefined;
};

let environmentChannelsEnsured = false;

function publicApiChannel(row: typeof schema.apiChannels.$inferSelect) {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    platform: row.platform,
    capabilities: row.capabilities,
    baseUrl: row.baseUrl,
    authType: row.authType,
    authHeaderName: row.authHeaderName,
    secretConfigured: Boolean(row.secretCiphertext || row.secretHint),
    secretHint: row.secretHint,
    defaultModel: row.defaultModel,
    config: row.config,
    enabled: row.enabled,
    isDefault: row.isDefault,
    lastTestStatus: row.lastTestStatus,
    lastTestMode: row.lastTestMode,
    lastTestLatencyMs: row.lastTestLatencyMs,
    lastTestMessage: row.lastTestMessage,
    lastTestedAt: row.lastTestedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

function encryptedEnvironmentSecret(value: string | undefined) {
  if (!value) return { secretCiphertext: null, secretHint: null };
  try { return { secretCiphertext: encryptSecret(value), secretHint: secretHint(value) }; }
  catch { return { secretCiphertext: null, secretHint: "环境变量托管" }; }
}

export async function ensureEnvironmentApiChannels() {
  if (environmentChannelsEnsured) return;
  environmentChannelsEnsured = true;
  const candidates: Array<typeof schema.apiChannels.$inferInsert> = [];
  const ollamaBaseUrl = process.env.OLLAMA_BASE_URL?.trim().replace(/\/+$/, "");
  if (ollamaBaseUrl) candidates.push({ key: "ollama-local", name: "Ollama 本地模型", platform: "ollama", capabilities: ["text", "vision", "embedding"], baseUrl: ollamaBaseUrl, authType: "none", defaultModel: process.env.OLLAMA_DEFAULT_MODEL ?? "gemma4:26b", isDefault: true, config: { source: "environment", models: { text: process.env.OLLAMA_DEFAULT_MODEL ?? "gemma4:26b", vision: process.env.OLLAMA_VISION_MODEL ?? process.env.OLLAMA_DEFAULT_MODEL ?? "gemma4:26b", embedding: process.env.OLLAMA_EMBEDDING_MODEL ?? "" } } });
  const textKey = process.env.OPENAI_TEXT_API_KEY ?? process.env.OPENAI_API_KEY;
  if (textKey) candidates.push({ key: "openai-compatible-text", name: "OpenAI 兼容 · 文本", platform: "openai", capabilities: ["text", "vision", "embedding"], baseUrl: String(process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").trim().replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, ""), authType: "bearer", defaultModel: process.env.OPENAI_MANAGER_MODEL ?? "gpt-5.6-sol", isDefault: true, config: { source: "environment", models: { text: process.env.OPENAI_MANAGER_MODEL ?? "gpt-5.6-sol", vision: process.env.OPENAI_VISION_MODEL ?? process.env.OPENAI_MANAGER_MODEL ?? "gpt-5.6-sol", embedding: process.env.OPENAI_EMBEDDING_MODEL ?? "" } }, ...encryptedEnvironmentSecret(textKey) });
  const imageKey = process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY;
  if (imageKey) candidates.push({ key: "openai-compatible-image", name: "OpenAI 兼容 · 图片", platform: "openai", capabilities: ["image"], baseUrl: String(process.env.OPENAI_IMAGE_BASE_URL ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").trim().replace(/\/+$/, ""), authType: "bearer", defaultModel: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini", isDefault: true, config: { source: "environment", quality: process.env.OPENAI_IMAGE_QUALITY ?? "low", models: { image: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini" } }, ...encryptedEnvironmentSecret(imageKey) });
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (anthropicKey) candidates.push({ key: "anthropic-default", name: "Anthropic", platform: "anthropic", capabilities: ["text", "vision"], baseUrl: String(process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com/v1").trim().replace(/\/+$/, ""), authType: "x-api-key", defaultModel: process.env.ANTHROPIC_DEFAULT_MODEL ?? "claude-sonnet-4-5", isDefault: true, config: { source: "environment" }, ...encryptedEnvironmentSecret(anthropicKey) });
  const metasoKey = process.env.METASO_API_KEY;
  if (metasoKey) candidates.push({ key: "metaso-web-search", name: "秘塔 AI 搜索", platform: "metaso", capabilities: ["web_search"], baseUrl: String(process.env.METASO_BASE_URL ?? "https://metaso.cn").trim().replace(/\/+$/, ""), authType: "bearer", isDefault: true, config: { source: "environment", timeoutMs: Number(process.env.METASO_TIMEOUT_MS ?? 120_000) }, ...encryptedEnvironmentSecret(metasoKey) });
  for (const candidate of candidates) await getDb().insert(schema.apiChannels).values(candidate).onConflictDoNothing({ target: schema.apiChannels.key });
}

export async function listApiChannels() {
  await ensureEnvironmentApiChannels();
  const rows = await getDb().select().from(schema.apiChannels).orderBy(desc(schema.apiChannels.isDefault), asc(schema.apiChannels.createdAt));
  return rows.map(publicApiChannel);
}

export async function heartbeatWorker(workerId: string, status = "online", metadata: Record<string, unknown> = {}) {
  const now = new Date();
  const [worker] = await getDb().insert(schema.runtimeWorkers).values({
    workerId,
    status,
    metadata,
    startedAt: now,
    lastSeenAt: now
  }).onConflictDoUpdate({
    target: schema.runtimeWorkers.workerId,
    set: { status, metadata, lastSeenAt: now }
  }).returning();
  return worker;
}

export async function getWorkerHealth(maxAgeMs = 45_000) {
  const threshold = new Date(Date.now() - maxAgeMs);
  const workers = await getDb().select().from(schema.runtimeWorkers)
    .where(and(eq(schema.runtimeWorkers.status, "online"), gt(schema.runtimeWorkers.lastSeenAt, threshold)))
    .orderBy(desc(schema.runtimeWorkers.lastSeenAt));
  return {
    ready: workers.length > 0,
    activeCount: workers.length,
    lastSeenAt: workers[0]?.lastSeenAt ?? null
  };
}

export async function getApiChannel(id: string) {
  await ensureEnvironmentApiChannels();
  const [row] = await getDb().select().from(schema.apiChannels).where(eq(schema.apiChannels.id, id)).limit(1);
  return row ? publicApiChannel(row) : undefined;
}

export async function getApiChannelRuntime(id: string) {
  await ensureEnvironmentApiChannels();
  const [row] = await getDb().select().from(schema.apiChannels).where(eq(schema.apiChannels.id, id)).limit(1);
  if (!row) return undefined;
  return { ...row, apiKey: decryptSecret(row.secretCiphertext) ?? environmentApiKey(row.platform, row.capabilities) };
}

export async function resolveApiChannel(platform: string, capability: string) {
  await ensureEnvironmentApiChannels();
  const rows = await getDb().select().from(schema.apiChannels).where(and(eq(schema.apiChannels.platform, platform), eq(schema.apiChannels.enabled, true))).orderBy(desc(schema.apiChannels.isDefault), asc(schema.apiChannels.createdAt));
  const row = rows.find((item) => item.capabilities.includes(capability));
  if (!row) return undefined;
  return { ...row, apiKey: decryptSecret(row.secretCiphertext) ?? environmentApiKey(row.platform, row.capabilities) };
}

function environmentApiKey(platform: string, capabilities: string[]) {
  if (platform === "openai" && capabilities.includes("image")) return process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY ?? null;
  if (platform === "openai") return process.env.OPENAI_TEXT_API_KEY ?? process.env.OPENAI_API_KEY ?? null;
  if (platform === "anthropic") return process.env.ANTHROPIC_API_KEY ?? null;
  if (platform === "metaso") return process.env.METASO_API_KEY ?? null;
  return null;
}

export type GptCapabilitySessionScope = {
  channelId: string;
  projectId: string;
  employeeVersionId?: string | null | undefined;
  agentKey: string;
  capabilityKey: string;
};

export async function getGptCapabilitySession(scope: GptCapabilitySessionScope) {
  const [row] = await getDb().select().from(schema.gptCapabilitySessions).where(and(
    eq(schema.gptCapabilitySessions.channelId, scope.channelId),
    eq(schema.gptCapabilitySessions.projectId, scope.projectId),
    eq(schema.gptCapabilitySessions.agentKey, scope.agentKey),
    eq(schema.gptCapabilitySessions.capabilityKey, scope.capabilityKey),
    eq(schema.gptCapabilitySessions.status, "active")
  )).limit(1);
  return row;
}

export async function saveGptCapabilitySession(scope: GptCapabilitySessionScope & {
  remoteSessionId: string;
  remoteRequestId?: string | null | undefined;
  remoteStatus?: string | null | undefined;
  providerThreadId?: string | null | undefined;
}) {
  const now = new Date();
  const [row] = await getDb().insert(schema.gptCapabilitySessions).values({
    channelId: scope.channelId,
    projectId: scope.projectId,
    employeeVersionId: scope.employeeVersionId ?? null,
    agentKey: scope.agentKey,
    capabilityKey: scope.capabilityKey,
    remoteSessionId: scope.remoteSessionId,
    remoteRequestId: scope.remoteRequestId ?? null,
    remoteStatus: scope.remoteStatus ?? null,
    providerThreadId: scope.providerThreadId ?? null,
    lastUsedAt: now,
    updatedAt: now
  }).onConflictDoUpdate({
    target: [schema.gptCapabilitySessions.channelId, schema.gptCapabilitySessions.projectId, schema.gptCapabilitySessions.agentKey, schema.gptCapabilitySessions.capabilityKey],
    set: {
      employeeVersionId: scope.employeeVersionId ?? null,
      remoteSessionId: scope.remoteSessionId,
      ...(scope.remoteRequestId !== undefined ? { remoteRequestId: scope.remoteRequestId } : {}),
      ...(scope.remoteStatus !== undefined ? { remoteStatus: scope.remoteStatus } : {}),
      ...(scope.providerThreadId !== undefined ? { providerThreadId: scope.providerThreadId } : {}),
      status: "active",
      lastUsedAt: now,
      updatedAt: now
    }
  }).returning();
  if (!row) throw new Error("GPT 会话映射保存失败");
  return row;
}

export async function createApiChannel(input: ApiChannelInput) {
  const [created] = await getDb().insert(schema.apiChannels).values({
    key: input.key,
    name: input.name,
    platform: input.platform,
    capabilities: input.capabilities,
    baseUrl: input.baseUrl.replace(/\/+$/, ""),
    authType: input.authType,
    authHeaderName: input.authHeaderName ?? null,
    secretCiphertext: input.apiKey ? encryptSecret(input.apiKey) : null,
    secretHint: input.apiKey ? secretHint(input.apiKey) : null,
    defaultModel: input.defaultModel ?? null,
    config: input.config ?? {},
    enabled: input.enabled ?? true,
    isDefault: input.isDefault ?? false
  }).returning();
  if (!created) throw new Error("API 渠道创建失败");
  await writeApiChannelAudit("api_channel.created", created.id, { key: created.key, platform: created.platform, capabilities: created.capabilities });
  return publicApiChannel(created);
}

export async function updateApiChannel(id: string, input: ApiChannelPatch) {
  const current = await getApiChannelRuntime(id);
  if (!current) return undefined;
  const secretUpdate = input.apiKey
    ? { secretCiphertext: encryptSecret(input.apiKey), secretHint: secretHint(input.apiKey) }
    : input.clearApiKey ? { secretCiphertext: null, secretHint: null } : {};
  const [updated] = await getDb().update(schema.apiChannels).set({
    ...(input.key !== undefined ? { key: input.key } : {}),
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.platform !== undefined ? { platform: input.platform } : {}),
    ...(input.capabilities !== undefined ? { capabilities: input.capabilities } : {}),
    ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl.replace(/\/+$/, "") } : {}),
    ...(input.authType !== undefined ? { authType: input.authType } : {}),
    ...(input.authHeaderName !== undefined ? { authHeaderName: input.authHeaderName } : {}),
    ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
    ...(input.config !== undefined ? { config: input.config } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
    ...secretUpdate,
    updatedAt: new Date()
  }).where(eq(schema.apiChannels.id, id)).returning();
  if (!updated) return undefined;
  await writeApiChannelAudit("api_channel.updated", id, { key: updated.key, platform: updated.platform, secretChanged: Boolean(input.apiKey || input.clearApiKey) });
  return publicApiChannel(updated);
}

export async function recordApiChannelTest(id: string, result: { status: string; mode: string; capability?: string; latencyMs: number; message: string; models?: string[] }) {
  const [current] = await getDb().select().from(schema.apiChannels).where(eq(schema.apiChannels.id, id)).limit(1);
  if (!current) return undefined;
  const priorValidation = isRecord(current.config.validation) ? current.config.validation : {};
  const priorModels = Array.isArray(current.config.discoveredModels) ? current.config.discoveredModels.filter((model): model is string => typeof model === "string") : [];
  const validationKey = result.mode === "connectivity" ? "connectivity" : result.capability ?? "communication";
  const config = {
    ...current.config,
    ...(result.models?.length ? { discoveredModels: [...new Set([...priorModels, ...result.models])].slice(0, 200) } : {}),
    validation: { ...priorValidation, [validationKey]: { status: result.status, mode: result.mode, capability: result.capability, latencyMs: result.latencyMs, message: result.message.slice(0, 500), testedAt: new Date().toISOString() } }
  };
  const [updated] = await getDb().update(schema.apiChannels).set({ config, lastTestStatus: result.status, lastTestMode: result.capability ? `${result.mode}:${result.capability}` : result.mode, lastTestLatencyMs: result.latencyMs, lastTestMessage: result.message.slice(0, 500), lastTestedAt: new Date(), updatedAt: new Date() }).where(eq(schema.apiChannels.id, id)).returning();
  if (updated) await writeApiChannelAudit("api_channel.tested", id, { status: result.status, mode: result.mode, capability: result.capability, latencyMs: result.latencyMs });
  return updated ? publicApiChannel(updated) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function removeApiChannel(id: string) {
  const [deleted] = await getDb().delete(schema.apiChannels).where(eq(schema.apiChannels.id, id)).returning();
  if (deleted) await writeApiChannelAudit("api_channel.deleted", id, { key: deleted.key, platform: deleted.platform });
  return Boolean(deleted);
}

async function writeApiChannelAudit(action: string, entityId: string, metadata: Record<string, unknown>) {
  await getDb().insert(schema.auditLogs).values({ action, entityType: "api_channel", entityId, metadata });
}

export async function ensureModelPolicy(input: { provider: string; modelId: string; name?: string; config?: Record<string, unknown> }) {
  const requestedChannelId = typeof input.config?.channelId === "string" ? input.config.channelId : null;
  const requestedImageChannelId = typeof input.config?.imageChannelId === "string" ? input.config.imageChannelId : null;
  const requestedImageModelId = typeof input.config?.imageModelId === "string" ? input.config.imageModelId : null;
  const candidates = await getDb().select().from(schema.modelPolicies).where(and(eq(schema.modelPolicies.provider, input.provider), eq(schema.modelPolicies.modelId, input.modelId)));
  const existing = candidates.find((item) => {
    const channelId = typeof item.config.channelId === "string" ? item.config.channelId : null;
    const imageChannelId = typeof item.config.imageChannelId === "string" ? item.config.imageChannelId : null;
    const imageModelId = typeof item.config.imageModelId === "string" ? item.config.imageModelId : null;
    return channelId === requestedChannelId && imageChannelId === requestedImageChannelId && imageModelId === requestedImageModelId;
  });
  if (existing) return existing;
  const slug = input.modelId.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "model";
  const digest = createHash("sha256").update(`${input.provider}:${input.modelId}:${requestedChannelId ?? "default"}:${requestedImageChannelId ?? "default-image"}:${requestedImageModelId ?? "default-image-model"}`).digest("hex").slice(0, 8);
  const key = `${input.provider}_${slug}_${digest}`;
  const [created] = await getDb().insert(schema.modelPolicies).values({ key, name: input.name ?? `${input.provider === "ollama" ? "Ollama 本地" : input.provider} · ${input.modelId}`, provider: input.provider, modelId: input.modelId, config: input.config ?? {}, enabled: true }).onConflictDoNothing({ target: schema.modelPolicies.key }).returning();
  return created ?? getModelPolicyByKey(key);
}

export async function getEmployeeVersionRuntimeConfig(versionId: string | null) {
  if (!versionId) return undefined;
  const [row] = await getDb().select({ version: schema.aiEmployeeVersions, policy: schema.modelPolicies }).from(schema.aiEmployeeVersions)
    .innerJoin(schema.modelPolicies, eq(schema.modelPolicies.id, schema.aiEmployeeVersions.modelPolicyId))
    .where(eq(schema.aiEmployeeVersions.id, versionId)).limit(1);
  if (!row) return undefined;
  const configuredChannelId = typeof row.policy.config.channelId === "string" ? row.policy.config.channelId : null;
  const configuredChannel = configuredChannelId ? await getApiChannelRuntime(configuredChannelId) : undefined;
  const channel = configuredChannel?.enabled && configuredChannel.capabilities.includes("text")
    ? configuredChannel
    : await resolveApiChannel(row.policy.provider, "text");
  if (channelIsUsable(row.policy.provider, channel)) return { ...row, channel, requestedPolicy: row.policy, fallbackReason: null };

  const fallbackChannel = await resolveApiChannel("ollama", "text");
  if (!fallbackChannel) return { ...row, channel, requestedPolicy: row.policy, fallbackReason: null };
  const fallbackModelId = fallbackChannel.defaultModel ?? process.env.OLLAMA_DEFAULT_MODEL ?? "gemma4:26b";
  const [fallbackPolicy] = await getDb().select().from(schema.modelPolicies)
    .where(and(eq(schema.modelPolicies.provider, "ollama"), eq(schema.modelPolicies.modelId, fallbackModelId), eq(schema.modelPolicies.enabled, true))).limit(1);
  if (!fallbackPolicy) return { ...row, channel, requestedPolicy: row.policy, fallbackReason: null };
  return {
    version: row.version,
    policy: fallbackPolicy,
    channel: fallbackChannel,
    requestedPolicy: row.policy,
    fallbackReason: `${row.policy.provider}/${row.policy.modelId} 没有可用文本渠道，已使用项目默认本地模型 ${fallbackPolicy.modelId}`
  };
}

function channelIsUsable(provider: string, channel: Awaited<ReturnType<typeof resolveApiChannel>>) {
  if (!channel) return false;
  if (provider !== channel.platform) return false;
  if (provider === "ollama" || channel.authType === "none") return true;
  return Boolean(channel.apiKey);
}

export async function createEmployee(input: { name: string; role: string; bio: string; avatar?: string; rolePrompt: string; modelPolicyId: string; capabilityIds: string[]; defaultTask?: string; outputRequirements?: string }) {
  return getDb().transaction(async (tx) => {
    const [employee] = await tx.insert(schema.aiEmployees).values({ name: input.name, role: input.role, bio: input.bio, status: "active", avatarSeed: input.avatar ?? "" }).returning();
    if (!employee) throw new Error("员工创建失败");
    const [version] = await tx.insert(schema.aiEmployeeVersions).values({ employeeId: employee.id, version: 1, rolePrompt: input.rolePrompt, modelPolicyId: input.modelPolicyId, defaultTask: input.defaultTask?.trim() || input.role, outputRequirements: input.outputRequirements?.trim() || "结构化、可追溯、可直接流转" }).returning();
    if (!version) throw new Error("员工版本创建失败");
    await tx.update(schema.aiEmployees).set({ currentVersionId: version.id }).where(eq(schema.aiEmployees.id, employee.id));
    if (input.capabilityIds.length) await tx.insert(schema.employeeCapabilities).values(input.capabilityIds.map((capabilityId) => ({ employeeVersionId: version.id, capabilityId })));
    return { ...employee, currentVersionId: version.id, version };
  });
}

export async function updateEmployeeStatus(id: string, status: "draft" | "active" | "inactive" | "archived") {
  return (await getDb().update(schema.aiEmployees).set({ status, updatedAt: new Date() }).where(eq(schema.aiEmployees.id, id)).returning())[0];
}

export async function duplicateEmployee(id: string) {
  const employee = await getEmployee(id);
  if (!employee?.version) throw new Error("员工不存在");
  const caps = await getDb().select({ id: schema.capabilities.id }).from(schema.employeeCapabilities).innerJoin(schema.capabilities, eq(schema.capabilities.id, schema.employeeCapabilities.capabilityId)).where(eq(schema.employeeCapabilities.employeeVersionId, employee.version.id));
  return createEmployee({ name: `${employee.name} 副本`, role: employee.role, bio: employee.bio, avatar: employee.avatarSeed, rolePrompt: employee.version.rolePrompt, modelPolicyId: employee.version.modelPolicyId, capabilityIds: caps.map((capability) => capability.id), defaultTask: employee.version.defaultTask, outputRequirements: employee.version.outputRequirements });
}

export async function iterateEmployee(id: string, input: { name: string; role: string; bio: string; avatar?: string; rolePrompt: string; modelPolicyId: string; capabilityIds: string[]; defaultTask: string; outputRequirements: string }) {
  return getDb().transaction(async (tx) => {
    const [employee] = await tx.select().from(schema.aiEmployees).where(eq(schema.aiEmployees.id, id)).limit(1);
    if (!employee) throw new Error("员工不存在");
    const [latest] = await tx.select().from(schema.aiEmployeeVersions).where(eq(schema.aiEmployeeVersions.employeeId, id)).orderBy(desc(schema.aiEmployeeVersions.version)).limit(1);
    const [version] = await tx.insert(schema.aiEmployeeVersions).values({ employeeId: id, version: (latest?.version ?? 0) + 1, rolePrompt: input.rolePrompt, modelPolicyId: input.modelPolicyId, defaultTask: input.defaultTask, outputRequirements: input.outputRequirements }).returning();
    if (!version) throw new Error("员工版本创建失败");
    await tx.update(schema.aiEmployees).set({ name: input.name, role: input.role, bio: input.bio, avatarSeed: input.avatar ?? "", currentVersionId: version.id, updatedAt: new Date() }).where(eq(schema.aiEmployees.id, id));
    if (input.capabilityIds.length) await tx.insert(schema.employeeCapabilities).values(input.capabilityIds.map((capabilityId) => ({ employeeVersionId: version.id, capabilityId })));
    return version;
  });
}

export async function listModelPolicies() { return getDb().select().from(schema.modelPolicies).where(eq(schema.modelPolicies.enabled, true)).orderBy(asc(schema.modelPolicies.createdAt)); }

export async function listCapabilities() {
  const rows = await getDb().select().from(schema.capabilities).orderBy(asc(schema.capabilities.createdAt));
  const counts = await getDb().select({ capabilityId: schema.employeeCapabilities.capabilityId, count: sql<number>`count(*)::int` }).from(schema.employeeCapabilities).where(eq(schema.employeeCapabilities.enabled, true)).groupBy(schema.employeeCapabilities.capabilityId);
  return rows.map((row) => ({ ...row, employeeCount: counts.find((count) => count.capabilityId === row.id)?.count ?? 0 }));
}

export async function toggleCapability(id: string, enabled: boolean) {
  return (await getDb().update(schema.capabilities).set({ enabled, updatedAt: new Date() }).where(eq(schema.capabilities.id, id)).returning())[0];
}

export type WorkStageTemplateInput = {
  key?: string | undefined;
  name: string;
  description: string;
  nodeType: "agent_task" | "manager" | "human_confirmation";
  defaultEmployeeId?: string | null | undefined;
  requiredCapabilities: string[];
  defaultInstruction: string;
  requiresHumanConfirmation: boolean;
  enabled?: boolean | undefined;
  sortOrder?: number | undefined;
};

export async function listWorkStageTemplates(options?: { includeDisabled?: boolean }) {
  const rows = options?.includeDisabled
    ? await getDb().select().from(schema.workStageTemplates).orderBy(asc(schema.workStageTemplates.sortOrder), asc(schema.workStageTemplates.createdAt))
    : await getDb().select().from(schema.workStageTemplates).where(eq(schema.workStageTemplates.enabled, true)).orderBy(asc(schema.workStageTemplates.sortOrder), asc(schema.workStageTemplates.createdAt));
  const employees = await listEmployees();
  return rows.map((row) => ({
    ...row,
    defaultEmployee: row.defaultEmployeeId ? employees.find((employee) => employee.id === row.defaultEmployeeId) ?? null : null
  }));
}

export async function createWorkStageTemplate(input: WorkStageTemplateInput) {
  const [created] = await getDb().insert(schema.workStageTemplates).values({
    key: input.key ?? `custom-${randomUUID()}`,
    name: input.name,
    description: input.description,
    nodeType: input.nodeType,
    defaultEmployeeId: input.defaultEmployeeId ?? null,
    requiredCapabilities: input.requiredCapabilities,
    defaultInstruction: input.defaultInstruction,
    requiresHumanConfirmation: input.requiresHumanConfirmation,
    enabled: input.enabled ?? true,
    sortOrder: input.sortOrder ?? 100
  }).returning();
  if (!created) throw new Error("工作环节创建失败");
  await getDb().insert(schema.auditLogs).values({ action: "work_stage_template.created", entityType: "work_stage_template", entityId: created.id, metadata: { key: created.key, name: created.name } });
  return created;
}

export async function updateWorkStageTemplate(id: string, input: Partial<WorkStageTemplateInput>) {
  const [updated] = await getDb().update(schema.workStageTemplates).set({
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.nodeType !== undefined ? { nodeType: input.nodeType } : {}),
    ...(input.defaultEmployeeId !== undefined ? { defaultEmployeeId: input.defaultEmployeeId } : {}),
    ...(input.requiredCapabilities !== undefined ? { requiredCapabilities: input.requiredCapabilities } : {}),
    ...(input.defaultInstruction !== undefined ? { defaultInstruction: input.defaultInstruction } : {}),
    ...(input.requiresHumanConfirmation !== undefined ? { requiresHumanConfirmation: input.requiresHumanConfirmation } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    updatedAt: new Date()
  }).where(eq(schema.workStageTemplates.id, id)).returning();
  if (updated) await getDb().insert(schema.auditLogs).values({ action: "work_stage_template.updated", entityType: "work_stage_template", entityId: id, metadata: { name: updated.name } });
  return updated;
}

export async function removeWorkStageTemplate(id: string) {
  const [deleted] = await getDb().delete(schema.workStageTemplates).where(eq(schema.workStageTemplates.id, id)).returning();
  if (deleted) await getDb().insert(schema.auditLogs).values({ action: "work_stage_template.deleted", entityType: "work_stage_template", entityId: id, metadata: { name: deleted.name } });
  return Boolean(deleted);
}

export async function getCapabilityBindings(employeeVersionId: string | null, keys: string[]) {
  if (keys.length === 0) return [];
  const capabilities = await getDb().select({
    id: schema.capabilities.id,
    key: schema.capabilities.key,
    name: schema.capabilities.name,
    providerType: schema.capabilities.providerType,
    enabled: schema.capabilities.enabled,
    riskLevel: schema.capabilities.riskLevel
  }).from(schema.capabilities).where(inArray(schema.capabilities.key, keys));
  const capabilityIds = capabilities.map((item) => item.id);
  const assignedIds = employeeVersionId && capabilityIds.length
    ? new Set((await getDb().select({ capabilityId: schema.employeeCapabilities.capabilityId })
      .from(schema.employeeCapabilities)
      .where(and(
        eq(schema.employeeCapabilities.employeeVersionId, employeeVersionId),
        eq(schema.employeeCapabilities.enabled, true),
        inArray(schema.employeeCapabilities.capabilityId, capabilityIds)
      ))).map((item) => item.capabilityId))
    : new Set<string>();
  return keys.map((key) => {
    const capability = capabilities.find((item) => item.key === key);
    return {
      key,
      name: capability?.name ?? key,
      providerType: capability?.providerType ?? "unknown",
      riskLevel: capability?.riskLevel ?? "unknown",
      enabled: capability?.enabled ?? false,
      assigned: capability ? assignedIds.has(capability.id) : false,
      exists: Boolean(capability)
    };
  });
}

export async function createRun(input: { projectId: string; workflowVersionId: string; runtimeMode: string }) {
  return getDb().transaction(async (tx) => {
    const [run] = await tx.insert(schema.projectRuns).values(input).returning();
    if (!run) throw new Error("运行创建失败");
    await tx.insert(schema.runEvents).values({ runId: run.id, type: "RUN_CREATED", payload: { runtimeMode: input.runtimeMode } });
    return run;
  });
}

export async function getRun(id: string) {
  const [run] = await getDb().select().from(schema.projectRuns).where(eq(schema.projectRuns.id, id)).limit(1);
  if (!run) return undefined;
  const nodes = await getDb().select().from(schema.nodeRuns).where(eq(schema.nodeRuns.runId, id)).orderBy(asc(schema.nodeRuns.createdAt));
  return { ...run, nodeRuns: nodes };
}

export type ProjectTaskDraft = {
  taskKey: string;
  nodeKey?: string | null;
  sequence: number;
  title: string;
  objective: string;
  assigneeEmployeeId?: string | null;
  assigneeEmployeeVersionId?: string | null;
  assigneeNameSnapshot?: string | null;
  acceptanceCriteria: string[];
};

export async function ensureProjectTaskLedger(input: {
  runId: string;
  projectId: string;
  projectTitle: string;
  projectObjective: string;
  projectAcceptanceCriteria: string[];
  tasks: ProjectTaskDraft[];
}) {
  return getDb().transaction(async (tx) => {
    const existing = await tx.select().from(schema.projectTasks).where(eq(schema.projectTasks.runId, input.runId)).orderBy(asc(schema.projectTasks.sequence));
    if (existing.length) return existing;
    const [root] = await tx.insert(schema.projectTasks).values({
      runId: input.runId,
      projectId: input.projectId,
      taskKey: "workflow",
      sequence: 0,
      title: input.projectTitle,
      objective: input.projectObjective,
      status: "in_progress",
      acceptanceCriteria: input.projectAcceptanceCriteria
    }).returning();
    if (!root) throw new Error("项目 Task 创建失败");
    if (input.tasks.length) await tx.insert(schema.projectTasks).values(input.tasks.map((task) => ({
      runId: input.runId,
      projectId: input.projectId,
      parentTaskId: root.id,
      taskKey: task.taskKey,
      nodeKey: task.nodeKey ?? null,
      sequence: task.sequence,
      title: task.title,
      objective: task.objective,
      assigneeEmployeeId: task.assigneeEmployeeId ?? null,
      assigneeEmployeeVersionId: task.assigneeEmployeeVersionId ?? null,
      assigneeNameSnapshot: task.assigneeNameSnapshot ?? null,
      acceptanceCriteria: task.acceptanceCriteria
    })));
    await tx.insert(schema.runEvents).values({ runId: input.runId, type: "TASK_PLAN_CREATED", payload: { taskCount: input.tasks.length, rootTaskId: root.id } });
    return tx.select().from(schema.projectTasks).where(eq(schema.projectTasks.runId, input.runId)).orderBy(asc(schema.projectTasks.sequence));
  });
}

export async function listProjectTasks(runId: string) {
  return getDb().select().from(schema.projectTasks).where(eq(schema.projectTasks.runId, runId)).orderBy(asc(schema.projectTasks.sequence));
}

export async function applyPmTaskPlan(runId: string, input: {
  projectTask: { title: string; objective: string; acceptanceCriteria: string[] };
  tasks: Array<{ nodeId: string; title: string; objective: string; assignee: string; acceptanceCriteria: string[] }>;
}) {
  return getDb().transaction(async (tx) => {
    await tx.update(schema.projectTasks).set({
      title: input.projectTask.title,
      objective: input.projectTask.objective,
      acceptanceCriteria: input.projectTask.acceptanceCriteria,
      updatedAt: new Date()
    }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.taskKey, "workflow")));
    for (const task of input.tasks) await tx.update(schema.projectTasks).set({
      title: task.title,
      objective: task.objective,
      assigneeNameSnapshot: task.assignee,
      acceptanceCriteria: task.acceptanceCriteria,
      updatedAt: new Date()
    }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, task.nodeId)));
    return tx.select().from(schema.projectTasks).where(eq(schema.projectTasks.runId, runId)).orderBy(asc(schema.projectTasks.sequence));
  });
}

export async function dispatchProjectTask(runId: string, nodeKey: string) {
  return getDb().transaction(async (tx) => {
    const [task] = await tx.select().from(schema.projectTasks).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, nodeKey))).limit(1);
    if (!task) return undefined;
    const earlier = await tx.select().from(schema.projectTasks).where(and(eq(schema.projectTasks.runId, runId), sql`${schema.projectTasks.sequence} > 0`, sql`${schema.projectTasks.sequence} < ${task.sequence}`));
    const blocked = earlier.find((item) => item.acceptanceStatus !== "accepted");
    if (blocked) throw new Error(`PM 尚未验收前置任务“${blocked.title}”，不能下放“${task.title}”`);
    if (task.status === "in_progress" && task.acceptanceStatus === "pending") return task;
    const [updated] = await tx.update(schema.projectTasks).set({ status: "in_progress", acceptanceStatus: "pending", dispatchedAt: new Date(), updatedAt: new Date() }).where(eq(schema.projectTasks.id, task.id)).returning();
    await tx.insert(schema.runEvents).values({ runId, type: "TASK_DISPATCHED", nodeKey, payload: { taskId: task.id, title: task.title, assignee: task.assigneeNameSnapshot } });
    return updated;
  });
}

export async function submitProjectTask(runId: string, nodeKey: string, evidence: Record<string, unknown>) {
  const [updated] = await getDb().update(schema.projectTasks).set({ status: "submitted", acceptanceEvidence: evidence, submittedAt: new Date(), updatedAt: new Date() }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, nodeKey))).returning();
  if (updated) await appendRunEvent({ runId, type: "TASK_SUBMITTED", nodeKey, payload: { taskId: updated.id, title: updated.title, ...evidence } });
  return updated;
}

export async function acceptProjectTask(runId: string, nodeKey: string, note: string, evidence: Record<string, unknown> = {}) {
  const [updated] = await getDb().update(schema.projectTasks).set({ status: "accepted", acceptanceStatus: "accepted", acceptanceNote: note, acceptanceEvidence: evidence, acceptedAt: new Date(), updatedAt: new Date() }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, nodeKey))).returning();
  if (updated) await appendRunEvent({ runId, type: "TASK_ACCEPTED", nodeKey, payload: { taskId: updated.id, title: updated.title, note } });
  return updated;
}

export async function rejectProjectTask(runId: string, nodeKey: string, note: string, evidence: Record<string, unknown> = {}) {
  const [updated] = await getDb().update(schema.projectTasks).set({ status: "rejected", acceptanceStatus: "rejected", acceptanceNote: note, acceptanceEvidence: evidence, updatedAt: new Date() }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, nodeKey))).returning();
  if (updated) await appendRunEvent({ runId, type: "TASK_REJECTED", nodeKey, payload: { taskId: updated.id, title: updated.title, note } });
  return updated;
}

export async function setProjectTaskWaitingHuman(runId: string, nodeKey: string) {
  return (await getDb().update(schema.projectTasks).set({ status: "waiting_human", acceptanceStatus: "human_required", dispatchedAt: new Date(), updatedAt: new Date() }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.nodeKey, nodeKey))).returning())[0];
}

export async function completeProjectTaskLedger(runId: string, note: string) {
  const tasks = await listProjectTasks(runId);
  const incomplete = tasks.filter((task) => task.taskKey !== "workflow" && task.acceptanceStatus !== "accepted");
  if (incomplete.length) throw new Error(`项目仍有 ${incomplete.length} 项 Task 未通过 PM 验收`);
  return (await getDb().update(schema.projectTasks).set({ status: "accepted", acceptanceStatus: "accepted", acceptanceNote: note, acceptedAt: new Date(), updatedAt: new Date() }).where(and(eq(schema.projectTasks.runId, runId), eq(schema.projectTasks.taskKey, "workflow"))).returning())[0];
}

export async function getLatestRunForProject(projectId: string) {
  return (await getDb().select().from(schema.projectRuns).where(eq(schema.projectRuns.projectId, projectId)).orderBy(desc(schema.projectRuns.createdAt)).limit(1))[0];
}

export async function getWaitingNodeRun(runId: string) {
  return (await getDb().select().from(schema.nodeRuns).where(and(eq(schema.nodeRuns.runId, runId), eq(schema.nodeRuns.status, "waiting_human"))).orderBy(desc(schema.nodeRuns.createdAt)).limit(1))[0];
}

export async function claimQueuedRun(workerId: string) {
  return getDb().transaction(async (tx) => {
    const result = await tx.execute(sql`
      select id, status, cursor, resumed_at
      from project_runs
      where status = 'queued'
         or (status = 'running' and locked_at < now() - interval '2 minutes')
      order by created_at asc
      for update skip locked
      limit 1
    `);
    const claimed = result[0] as { id?: string; status?: string; cursor?: number; resumed_at?: Date | null } | undefined;
    const id = claimed?.id;
    if (!id) return undefined;
    const [run] = await tx.update(schema.projectRuns).set({
      status: "running",
      lockedAt: new Date(),
      lockedBy: workerId,
      startedAt: sql`coalesce(${schema.projectRuns.startedAt}, now())`,
      updatedAt: new Date()
    }).where(eq(schema.projectRuns.id, id)).returning();
    if (run) await tx.insert(schema.runEvents).values({
      runId: id,
      type: claimed?.status === "queued" && claimed.cursor === 0 && !claimed.resumed_at ? "RUN_STARTED" : "RUN_RESUMED",
      payload: { workerId, recovered: claimed?.status === "running" }
    });
    return run;
  });
}

export async function getRunDefinition(runId: string) {
  const [row] = await getDb().select({ run: schema.projectRuns, project: schema.projects, definition: schema.workflowVersions.definition }).from(schema.projectRuns)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.projectRuns.projectId))
    .innerJoin(schema.workflowVersions, eq(schema.workflowVersions.id, schema.projectRuns.workflowVersionId))
    .where(eq(schema.projectRuns.id, runId)).limit(1);
  return row ? { ...row, definition: workflowDefinitionSchema.parse(row.definition) } : undefined;
}

export async function appendRunEvent(input: { runId: string; type: RunEventType; nodeKey?: string; nodeRunId?: string; payload?: Record<string, unknown> }) {
  return (await getDb().insert(schema.runEvents).values({ runId: input.runId, type: input.type, nodeKey: input.nodeKey, nodeRunId: input.nodeRunId, payload: input.payload ?? {} }).returning())[0];
}

export async function listRunEvents(runId: string, after = 0) {
  return getDb().select().from(schema.runEvents).where(and(eq(schema.runEvents.runId, runId), gt(schema.runEvents.id, after))).orderBy(asc(schema.runEvents.id));
}

export async function createNodeRun(input: typeof schema.nodeRuns.$inferInsert) { return (await getDb().insert(schema.nodeRuns).values(input).returning())[0]!; }
export async function updateNodeRun(id: string, values: Partial<typeof schema.nodeRuns.$inferInsert>) { return (await getDb().update(schema.nodeRuns).set(values).where(eq(schema.nodeRuns.id, id)).returning())[0]; }
export async function updateRun(id: string, values: Partial<typeof schema.projectRuns.$inferInsert>) { return (await getDb().update(schema.projectRuns).set({ ...values, updatedAt: new Date() }).where(eq(schema.projectRuns.id, id)).returning())[0]; }

export async function requestRunPause(id: string) {
  return getDb().transaction(async (tx) => {
    const rows = await tx.execute(sql`select * from project_runs where id = ${id} for update`);
    const current = rows[0] as { status?: string } | undefined;
    if (!current?.status) throw new Error("运行不存在");
    if (current.status === "paused" || current.status === "pausing") {
      return (await tx.select().from(schema.projectRuns).where(eq(schema.projectRuns.id, id)).limit(1))[0]!;
    }
    if (current.status !== "queued" && current.status !== "running") {
      if (current.status === "waiting_human") throw new Error("运行已停在人工确认点，请先完成确认，无需重复暂停");
      throw new Error("只有排队中或执行中的运行可以暂停");
    }
    const now = new Date();
    const pauseImmediately = current.status === "queued";
    const [updated] = await tx.update(schema.projectRuns).set({
      status: pauseImmediately ? "paused" : "pausing",
      pauseRequestedAt: now,
      pausedAt: pauseImmediately ? now : null,
      ...(pauseImmediately ? { lockedAt: null, lockedBy: null } : {}),
      updatedAt: now
    }).where(and(eq(schema.projectRuns.id, id), inArray(schema.projectRuns.status, ["queued", "running"]))).returning();
    if (!updated) throw new Error("运行状态已变化，请刷新后重试");
    await tx.insert(schema.runEvents).values({
      runId: id,
      type: pauseImmediately ? "RUN_PAUSED" : "RUN_PAUSE_REQUESTED",
      nodeKey: updated.currentNodeKey,
      payload: { cursor: updated.cursor, currentNodeId: updated.currentNodeKey, checkpoint: "postgres", mode: pauseImmediately ? "immediate" : "after_current_node" }
    });
    return updated;
  });
}

export async function pauseRunAtCheckpoint(id: string) {
  return getDb().transaction(async (tx) => {
    const [current] = await tx.select().from(schema.projectRuns).where(eq(schema.projectRuns.id, id)).limit(1);
    if (!current) throw new Error("运行不存在");
    if (current.status === "paused") return { run: current, changed: false };
    if (current.status !== "pausing") return { run: current, changed: false };
    const now = new Date();
    const [updated] = await tx.update(schema.projectRuns).set({
      status: "paused",
      pausedAt: now,
      lockedAt: null,
      lockedBy: null,
      updatedAt: now
    }).where(and(eq(schema.projectRuns.id, id), eq(schema.projectRuns.status, "pausing"))).returning();
    if (!updated) return { run: current, changed: false };
    await tx.insert(schema.runEvents).values({
      runId: id,
      type: "RUN_PAUSED",
      nodeKey: updated.currentNodeKey,
      payload: { cursor: updated.cursor, currentNodeId: updated.currentNodeKey, checkpoint: "postgres", mode: "safe_checkpoint" }
    });
    return { run: updated, changed: true };
  });
}

export async function resumePausedRun(id: string) {
  return getDb().transaction(async (tx) => {
    const [run] = await tx.select().from(schema.projectRuns).where(eq(schema.projectRuns.id, id)).limit(1);
    if (!run) throw new Error("运行不存在");
    if (run.status !== "paused") throw new Error("只有已暂停的运行可以继续执行");
    const now = new Date();
    const [updated] = await tx.update(schema.projectRuns).set({
      status: "queued",
      error: null,
      lockedAt: null,
      lockedBy: null,
      resumedAt: now,
      completedAt: null,
      updatedAt: now
    }).where(and(eq(schema.projectRuns.id, id), eq(schema.projectRuns.status, "paused"))).returning();
    if (!updated) throw new Error("运行状态已变化，请刷新后重试");
    await tx.insert(schema.runEvents).values({
      runId: id,
      type: "RUN_RESUME_REQUESTED",
      nodeKey: updated.currentNodeKey,
      payload: { cursor: updated.cursor, currentNodeId: updated.currentNodeKey, checkpoint: "postgres" }
    });
    return updated;
  });
}

export async function retryRun(id: string) {
  return getDb().transaction(async (tx) => {
    const [run] = await tx.select().from(schema.projectRuns).where(eq(schema.projectRuns.id, id)).limit(1);
    if (!run) throw new Error("运行不存在");
    if (run.status !== "failed") throw new Error("只有失败的运行可以重试");
    const [updated] = await tx.update(schema.projectRuns).set({
      status: "queued",
      error: null,
      lockedAt: null,
      lockedBy: null,
      pauseRequestedAt: null,
      pausedAt: null,
      updatedAt: new Date()
    }).where(and(eq(schema.projectRuns.id, id), eq(schema.projectRuns.status, "failed"))).returning();
    if (!updated) throw new Error("运行状态已变化，请刷新后重试");
    return updated;
  });
}

export async function createArtifact(input: typeof schema.artifacts.$inferInsert) {
  return getDb().transaction(async (tx) => {
    const [artifact] = await tx.insert(schema.artifacts).values(input).returning();
    if (!artifact) throw new Error("Artifact 创建失败");
    await tx.insert(schema.artifactVersions).values({ artifactId: artifact.id, version: artifact.version, content: artifact.content, storageKey: artifact.storageKey });
    await tx.insert(schema.runEvents).values({ runId: artifact.runId!, type: "ARTIFACT_CREATED", nodeRunId: artifact.nodeRunId, payload: { artifactId: artifact.id, title: artifact.title, artifactType: artifact.artifactType, storageKey: artifact.storageKey } });
    return artifact;
  });
}

export async function listArtifacts(projectId: string, runId?: string) {
  const condition = runId ? and(eq(schema.artifacts.projectId, projectId), eq(schema.artifacts.runId, runId)) : eq(schema.artifacts.projectId, projectId);
  return getDb().select().from(schema.artifacts).where(condition).orderBy(asc(schema.artifacts.createdAt));
}

export async function getArtifact(id: string) { return (await getDb().select().from(schema.artifacts).where(eq(schema.artifacts.id, id)).limit(1))[0]; }

export async function resumeRun(input: HumanDecision, idempotencyKey: string) {
  return getDb().transaction(async (tx) => {
    const existing = await tx.select().from(schema.humanDecisions).where(and(eq(schema.humanDecisions.runId, input.runId), eq(schema.humanDecisions.idempotencyKey, idempotencyKey))).limit(1);
    if (existing[0]) return existing[0];
    const [run] = await tx.select().from(schema.projectRuns).where(eq(schema.projectRuns.id, input.runId)).limit(1);
    if (!run || run.status !== "waiting_human") throw new Error("运行当前不等待人工确认");
    const [decision] = await tx.insert(schema.humanDecisions).values({ ...input, idempotencyKey }).returning();
    if (!decision) throw new Error("人工决策写入失败");
    await tx.insert(schema.runEvents).values({ runId: input.runId, type: "HUMAN_DECISION_RECEIVED", nodeRunId: input.nodeRunId, payload: { action: input.action, feedback: input.feedback } });
    await tx.update(schema.projectRuns).set({
      status: "queued",
      lockedAt: null,
      lockedBy: null,
      context: sql`${schema.projectRuns.context} || ${JSON.stringify({ humanFeedback: input.feedback, decisionAction: input.action, decisionNodeRunId: input.nodeRunId })}::jsonb`,
      updatedAt: new Date()
    }).where(eq(schema.projectRuns.id, input.runId));
    return decision;
  });
}

export async function listManagerMessages(projectId: string) { return getDb().select().from(schema.managerMessages).where(eq(schema.managerMessages.projectId, projectId)).orderBy(asc(schema.managerMessages.createdAt)); }
export async function addManagerMessage(input: typeof schema.managerMessages.$inferInsert) { return (await getDb().insert(schema.managerMessages).values(input).returning())[0]!; }
export async function recordModelUsage(input: typeof schema.modelUsage.$inferInsert) { return (await getDb().insert(schema.modelUsage).values(input).returning())[0]!; }
export async function listModelUsage(runId: string) { return getDb().select().from(schema.modelUsage).where(eq(schema.modelUsage.runId, runId)).orderBy(asc(schema.modelUsage.createdAt)); }

export async function createGraphPatchProposal(input: { workflowDefinitionId: string; rationale: string; patch: GraphPatch }) {
  return (await getDb().insert(schema.graphPatchProposals).values(input).returning())[0]!;
}
