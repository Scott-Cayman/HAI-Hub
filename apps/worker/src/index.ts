import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  buildContextPackage,
  humanDecisionSchema,
  projectUnderstandingSchema,
  topologicalSort,
  type ContextPackage,
  type WorkflowNodeDefinition
} from "@agenthub/agent-os";
import { CapabilityRegistry, FileReadCapability, ImageGenerationCapability, StructuredOutputCapability } from "@agenthub/capabilities";
import {
  appendRunEvent,
  claimQueuedRun,
  closeDb,
  createArtifact,
  createNodeRun,
  getCapabilityBindings,
  getEmployeeVersionRuntimeConfig,
  getRun,
  getRunDefinition,
  listArtifacts,
  recordModelUsage,
  resolveApiChannel,
  addManagerMessage,
  updateNodeRun,
  updateRun
} from "@agenthub/db";
import { createModelAdapter, type LogicalModelPolicy, type ModelProvider, type ModelRoute } from "@agenthub/model-router";
import { runtimeMode } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import {
  LangGraphRuntimeAdapter,
  type RunHandle,
  type RuntimeHumanDecisionInput,
  type RuntimeHumanInterruptInput,
  type RuntimeNodeExecutionInput
} from "@agenthub/workflow-runtime";

const workerId = `agenthub-${process.pid}-${randomUUID().slice(0, 6)}`;
const storage = new LocalObjectStorageAdapter();
const models = createModelAdapter(runtimeMode());
const capabilityRegistry = new CapabilityRegistry([
  new ImageGenerationCapability(storage),
  new StructuredOutputCapability(),
  new FileReadCapability()
]);
const workflowRuntime = new LangGraphRuntimeAdapter({
  hooks: {
    executeNode: executeRuntimeNode,
    onHumanInterrupt: waitForHuman,
    onHumanDecision: recordHumanDecision
  },
  ...(process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL, checkpointSchema: "agenthub_runtime" }
    : {})
});
let stopping = false;

const visualRequirementSchema = z.object({
  subject: z.string(),
  scene: z.string(),
  actions: z.array(z.string()),
  atmosphere: z.string(),
  lighting: z.string(),
  visualStyle: z.string(),
  imagePrompt: z.string().min(20)
});

const managerReportSchema = z.object({ summary: z.string(), completed: z.array(z.string()), decisionNeeded: z.string(), suggestedActions: z.array(z.string()) });
const agentTaskResultSchema = z.object({
  summary: z.string().min(1),
  deliverables: z.array(z.object({ title: z.string().min(1), content: z.string().min(1) })).min(1),
  findings: z.array(z.string()),
  nextActions: z.array(z.string())
});

async function main() {
  console.info(`[worker] ${workerId} started in ${runtimeMode()} mode`);
  while (!stopping) {
    try {
      const run = await claimQueuedRun(workerId);
      if (run) await executeRun(run.id);
      else await delay(750);
    } catch (error) {
      console.error("[worker] loop error", safeError(error));
      await delay(1_500);
    }
  }
  await workflowRuntime.close();
  await closeDb();
}

async function executeRun(runId: string) {
  const bundle = await getRunDefinition(runId);
  const snapshot = await getRun(runId);
  if (!bundle || !snapshot) return;
  try {
    const context = bundle.run.context as {
      decisionAction?: string;
      decisionNodeRunId?: string;
      humanFeedback?: string;
    };
    let handle: RunHandle;
    if (context.decisionAction) {
      const waitingNodeRun = [...snapshot.nodeRuns]
        .reverse()
        .find((item) => item.id === context.decisionNodeRunId || item.status === "waiting_human");
      if (!waitingNodeRun) throw new Error("人工决策缺少对应的节点运行记录");
      const decision = humanDecisionSchema.parse({
        runId,
        nodeRunId: waitingNodeRun.id,
        action: context.decisionAction,
        feedback: context.humanFeedback ?? ""
      });
      handle = await workflowRuntime.resume({
        runId,
        definition: bundle.definition,
        decision
      });
    } else {
      handle = await workflowRuntime.start({ runId, definition: bundle.definition });
    }
    await finalizeRun(bundle.project.id, bundle.definition.nodes.length, handle);
  } catch (error) {
    const message = safeError(error);
    await updateRun(runId, { status: "failed", error: message, lockedAt: null, lockedBy: null });
    await appendRunEvent({ runId, type: "RUN_FAILED", payload: { error: message } });
    console.error(`[worker] run ${runId} failed`, message);
  }
}

async function executeRuntimeNode(input: RuntimeNodeExecutionInput) {
  const bundle = await getRunDefinition(input.runId);
  const latest = await getRun(input.runId);
  if (!bundle || !latest) throw new Error("运行上下文不存在");
  if (latest.status === "canceled") throw new Error("运行已取消");
  const order = topologicalSort(bundle.definition);
  const index = order.indexOf(input.node.id);
  const attempt = latest.nodeRuns.filter((item) => item.nodeKey === input.node.id).length + 1;
  const [capabilityBindings, employeeRuntime] = await Promise.all([
    getCapabilityBindings(input.node.assigneeEmployeeVersionId ?? null, input.node.requiredCapabilities),
    getEmployeeVersionRuntimeConfig(input.node.assigneeEmployeeVersionId ?? null)
  ]);
  const modelRoute = employeeRuntime ? toModelRoute(employeeRuntime.policy.provider, employeeRuntime.policy.modelId, employeeRuntime.policy.config, employeeRuntime.channel) : undefined;
  await updateRun(input.runId, { status: "running", currentNodeKey: input.node.id, cursor: Math.max(0, index) });
  const nodeRun = await createNodeRun({
    runId: input.runId,
    nodeKey: input.node.id,
    attempt,
    status: "running",
    employeeId: input.node.assigneeEmployeeId ?? null,
    employeeVersionId: input.node.assigneeEmployeeVersionId ?? null,
    modelPolicySnapshot: employeeRuntime ? { policyId: employeeRuntime.policy.id, policyKey: employeeRuntime.policy.key, policyName: employeeRuntime.policy.name, provider: employeeRuntime.policy.provider, modelId: employeeRuntime.policy.modelId, config: employeeRuntime.policy.config, channelId: employeeRuntime.channel?.id, channelKey: employeeRuntime.channel?.key, employeeVersion: employeeRuntime.version.version, runtime: "langgraph" } : { logicalPolicy: modelPolicyFor(input.node), runtime: "langgraph" },
    capabilitiesSnapshot: capabilityBindings,
    promptSnapshot: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
    inputSnapshot: { brief: bundle.project.brief, humanFeedback: input.humanFeedback },
    startedAt: new Date()
  });
  await appendRunEvent({ runId: input.runId, type: "NODE_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, attempt, runtime: "langgraph" } });

  try {
    const unavailable = capabilityBindings.filter((item) => !item.exists || !item.enabled || !item.assigned);
    if (unavailable.length > 0) {
      throw new Error(`能力不可用：${unavailable.map((item) => item.key).join("、")}`);
    }
    if (input.node.assigneeEmployeeId) await appendRunEvent({ runId: input.runId, type: "AGENT_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { employeeId: input.node.assigneeEmployeeId, nodeName: input.node.name } });
    await delay(runtimeMode() === "mock" ? 520 : 80);
    const artifacts = await listArtifacts(bundle.project.id, input.runId);
    const context = buildRuntimeContext({
      definition: bundle.definition,
      projectId: bundle.project.id,
      runId: input.runId,
      node: input.node,
      brief: bundle.project.brief,
      nodeRuns: latest.nodeRuns,
      artifacts,
      humanFeedback: input.humanFeedback
    });
    await updateNodeRun(nodeRun.id, { inputSnapshot: context });
    const result = await executeNode({ node: input.node, runId: input.runId, nodeRunId: nodeRun.id, project: bundle.project, artifacts, context, ...(modelRoute ? { modelRoute } : {}), ...(employeeRuntime ? { employeeRolePrompt: employeeRuntime.version.rolePrompt } : {}) });
    await updateNodeRun(nodeRun.id, { status: "completed", outputSnapshot: result.output, completedAt: new Date() });
    if (input.node.assigneeEmployeeId) await appendRunEvent({ runId: input.runId, type: "AGENT_COMPLETED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { employeeId: input.node.assigneeEmployeeId, nodeName: input.node.name } });
    await appendRunEvent({ runId: input.runId, type: "NODE_COMPLETED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, artifactId: result.artifactId } });
    if (input.nextNodeId) {
      await appendRunEvent({ runId: input.runId, type: "HANDOFF_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { fromNodeId: input.node.id, toNodeId: input.nextNodeId, artifactId: result.artifactId } });
      await delay(runtimeMode() === "mock" ? 180 : 20);
      await appendRunEvent({ runId: input.runId, type: "HANDOFF_COMPLETED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { title: result.title, fromNodeId: input.node.id, toNodeId: input.nextNodeId, artifactId: result.artifactId } });
    }
    await updateRun(input.runId, { cursor: Math.max(0, index + 1) });
    return result;
  } catch (error) {
    const message = safeError(error);
    await updateNodeRun(nodeRun.id, { status: "failed", error: message, completedAt: new Date() });
    await appendRunEvent({ runId: input.runId, type: "NODE_FAILED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, attempt, error: message } });
    throw error;
  }
}

async function waitForHuman(input: RuntimeHumanInterruptInput) {
  const bundle = await getRunDefinition(input.runId);
  const latest = await getRun(input.runId);
  if (!bundle || !latest) throw new Error("运行上下文不存在");
  const existing = [...latest.nodeRuns].reverse().find((item) => item.nodeKey === input.node.id && item.status === "waiting_human");
  if (existing) return;
  const order = topologicalSort(bundle.definition);
  const index = order.indexOf(input.node.id);
  const attempt = latest.nodeRuns.filter((item) => item.nodeKey === input.node.id).length + 1;
  const nodeRun = await createNodeRun({
    runId: input.runId,
    nodeKey: input.node.id,
    attempt,
    status: "waiting_human",
    employeeId: null,
    employeeVersionId: null,
    modelPolicySnapshot: { runtime: "langgraph", checkpoint: "postgres" },
    capabilitiesSnapshot: [],
    promptSnapshot: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
    inputSnapshot: { brief: bundle.project.brief },
    startedAt: new Date()
  });
  await appendRunEvent({ runId: input.runId, type: "NODE_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, attempt, runtime: "langgraph" } });
  try {
    const artifacts = await listArtifacts(bundle.project.id, input.runId);
    const context = buildRuntimeContext({
      definition: bundle.definition,
      projectId: bundle.project.id,
      runId: input.runId,
      node: input.node,
      brief: bundle.project.brief,
      nodeRuns: latest.nodeRuns,
      artifacts,
      humanFeedback: String((bundle.run.context as { humanFeedback?: string }).humanFeedback ?? "")
    });
    await updateNodeRun(nodeRun.id, { inputSnapshot: context });
  } catch (error) {
    const message = safeError(error);
    await updateNodeRun(nodeRun.id, { status: "failed", error: message, completedAt: new Date() });
    await appendRunEvent({ runId: input.runId, type: "NODE_FAILED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, attempt, error: message } });
    throw error;
  }
  await updateRun(input.runId, { status: "waiting_human", currentNodeKey: input.node.id, cursor: Math.max(0, index), lockedAt: null, lockedBy: null });
  await appendRunEvent({ runId: input.runId, type: "WAITING_HUMAN", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, allowedActions: input.allowedActions, checkpoint: "postgres" } });
  await addManagerMessage({ projectId: bundle.project.id, runId: input.runId, role: "manager", messageType: "human_confirmation", content: "视觉草案已经完成。我已暂停工作流，请查看成果并决定通过、修改、重新生成或终止。", metadata: { nodeRunId: nodeRun.id } });
}

async function recordHumanDecision(input: RuntimeHumanDecisionInput) {
  const latest = await getRun(input.runId);
  const waiting = latest?.nodeRuns.find((item) => item.id === input.decision.nodeRunId);
  if (!waiting || waiting.status !== "waiting_human") return;
  await updateNodeRun(waiting.id, { status: "completed", completedAt: new Date(), outputSnapshot: { decision: input.decision.action, feedback: input.decision.feedback } });
  await appendRunEvent({ runId: input.runId, type: "NODE_COMPLETED", nodeKey: input.node.id, nodeRunId: waiting.id, payload: { nodeName: input.node.name, action: input.decision.action } });
}

async function finalizeRun(projectId: string, nodeCount: number, handle: RunHandle) {
  if (handle.status === "completed") {
    await updateRun(handle.runId, { status: "completed", context: {}, currentNodeKey: null, cursor: nodeCount, completedAt: new Date(), lockedAt: null, lockedBy: null });
    await appendRunEvent({ runId: handle.runId, type: "RUN_COMPLETED", payload: { artifactCount: (await listArtifacts(projectId, handle.runId)).length, runtime: "langgraph" } });
    await addManagerMessage({ projectId, runId: handle.runId, role: "manager", messageType: "run_completed", content: "本次工作流已经完成。所有成果都已归档，并保留了员工版本、输入、流转来源和运行时检查点。", metadata: { runtime: "langgraph" } });
  }
  if (handle.status === "canceled") {
    await updateRun(handle.runId, { status: "canceled", context: {}, currentNodeKey: null, completedAt: new Date(), lockedAt: null, lockedBy: null });
    await addManagerMessage({ projectId, runId: handle.runId, role: "manager", messageType: "run_canceled", content: "你已终止本次工作流。已有成果和执行记录仍然保留。", metadata: { runtime: "langgraph" } });
  }
}

async function executeNode(input: {
  node: WorkflowNodeDefinition;
  runId: string;
  nodeRunId: string;
  project: { id: string; brief: string; understanding: Record<string, unknown>; name: string };
  artifacts: Awaited<ReturnType<typeof listArtifacts>>;
  context: ContextPackage;
  modelRoute?: ModelRoute;
  employeeRolePrompt?: string;
}): Promise<{ output: Record<string, unknown>; artifactId: string; title: string }> {
  const common = { projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, runtimeMode: runtimeMode() } as const;
  const previousIds = input.context.artifactIds;
  let artifact: Awaited<ReturnType<typeof createArtifact>>;

  if (input.node.id === "brief" || input.node.name.includes("Brief")) {
    const mockValue = projectUnderstandingSchema.parse(input.project.understanding);
    const generated = await models.generateStructured({
      policyKey: "manager_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: projectUnderstandingSchema,
      systemPrompt: input.employeeRolePrompt ?? "你是 AI 执行经理，负责准确理解项目 Brief，并形成可供下游员工直接使用的结构化项目理解。",
      taskPrompt: JSON.stringify({ projectName: input.project.name, brief: input.project.brief, instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "" }),
      mockValue
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · 项目理解`, artifactType: "project_understanding", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: generated.isMock, structuredFallbackApplied: generated.structuredFallbackApplied }, inputArtifactIds: [], createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.id === "visual" || input.node.name.includes("视觉需求")) {
    const humanFeedback = input.context.humanFeedback ?? "";
    const mockValue = { subject: "3 个具有不同性格的机器人演员", scene: "真实剧场舞台，能看到幕布、台口与观众席暗部", actions: ["三台机器人正在配合表演", "彼此有清晰的戏剧关系", "动作自然且富有角色感"], atmosphere: "年轻、有戏剧性、有未来感但不冰冷", lighting: "温暖主舞台灯，辅以浅蓝轮廓光", visualStyle: "电影感舞台摄影，真实材质，克制科技感", imagePrompt: "三台机器人在真实剧场舞台上合作演出话剧，具有清晰角色关系与自然动作，温暖主舞台灯和浅蓝轮廓光，观众席暗部隐约可见，电影感舞台摄影，年轻、有戏剧性、未来感但不冰冷，高级品牌预热视觉。" };
    const generated = await models.generateStructured({ policyKey: "planner_frontier", ...(input.modelRoute ? { route: input.modelRoute } : {}), schema: visualRequirementSchema, systemPrompt: input.employeeRolePrompt ?? "你是策划师 A，只整理可供设计师直接执行的视觉需求。", taskPrompt: JSON.stringify({ context: input.context, instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "" }), mockValue: { ...mockValue, imagePrompt: `${mockValue.imagePrompt}${humanFeedback ? ` 修改要求：${humanFeedback}` : ""}` } });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: "机器人话剧视觉需求", artifactType: "visual_requirement", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: generated.isMock, structuredFallbackApplied: generated.structuredFallbackApplied }, inputArtifactIds: previousIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.id === "image" || input.node.requiredCapabilities.includes("image_generation")) {
    const previous = isRecord(input.context.inputs.previous) ? input.context.inputs.previous : {};
    const upstream = isRecord(previous.content) ? previous.content : previous;
    const basePrompt = String(upstream.imagePrompt ?? "三台具有鲜明角色差异的机器人在真实剧场舞台合作表演话剧，电影感摄影，温暖舞台灯光，画面不含文字。");
    const prompt = input.context.humanFeedback ? `${basePrompt}\n本轮必须落实的人工修改要求：${input.context.humanFeedback}` : basePrompt;
    const priorImage = [...input.artifacts].reverse().find((item) => item.artifactType === "image");
    const lineageIds = [...new Set([...previousIds, ...(priorImage ? [priorImage.id] : [])])];
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_STARTED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation" } });
    const imageChannel = await resolveApiChannel("openai", "image");
    const imageRoute: ModelRoute | undefined = imageChannel ? { provider: "openai", modelId: imageChannel.defaultModel ?? process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini", config: { ...imageChannel.config, baseUrl: imageChannel.baseUrl, apiKey: imageChannel.apiKey, channelId: imageChannel.id } } : undefined;
    const generated = await capabilityRegistry.execute("image_generation", { ...common, ...(imageRoute ? { imageRoute } : {}) }, { prompt, title: `机器人话剧视觉 V${input.artifacts.filter((item) => item.artifactType === "image").length + 1}` });
    if (generated.usage) await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.usage.provider, modelId: generated.usage.modelId, promptTokens: generated.usage.promptTokens, completionTokens: generated.usage.completionTokens, imagesGenerated: generated.usage.imagesGenerated, latencyMs: generated.usage.latencyMs });
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_COMPLETED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation", isMock: generated.isMock, provider: generated.usage?.provider, modelId: generated.usage?.modelId } });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: String(generated.content.title ?? "机器人话剧视觉"), artifactType: "image", content: { ...generated.content, summary: generated.isMock ? "Mock 图像适配器已生成可追溯预览；配置服务端密钥后将调用真实模型。" : "设计师 A 已完成真实图像生成。", isMock: generated.isMock }, storageKey: generated.storageKey, mimeType: generated.mimeType, inputArtifactIds: lineageIds, version: input.artifacts.filter((item) => item.artifactType === "image").length + 1, ...(priorImage ? { supersedesArtifactId: priorImage.id } : {}), createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.id === "report" || input.node.name.includes("汇报")) {
    const images = input.artifacts.filter((item) => item.artifactType === "image");
    const mockValue = { summary: "视觉需求和首版图片已经完成，成果链路与执行记录已保存。", completed: ["Brief 理解", "视觉需求整理", `${images.length} 版视觉图片`], decisionNeeded: "请判断当前视觉是否可以继续交付。", suggestedActions: ["通过", "要求修改", "补充要求", "重新生成"] };
    const generated = await models.generateStructured({ policyKey: "manager_frontier", ...(input.modelRoute ? { route: input.modelRoute } : {}), schema: managerReportSchema, systemPrompt: input.employeeRolePrompt ?? "你是 AI 执行经理，只汇总员工成果并向人请求明确判断。", taskPrompt: JSON.stringify({ context: input.context, imageVersions: images.length }), mockValue });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: "Manager 阶段汇报", artifactType: "manager_report", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: generated.isMock, structuredFallbackApplied: generated.structuredFallbackApplied }, inputArtifactIds: previousIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
    await addManagerMessage({ projectId: input.project.id, runId: input.runId, role: "manager", messageType: "report", content: `${generated.data.summary}\n\n${generated.data.decisionNeeded}`, metadata: { artifactId: artifact.id } });
  } else if (input.node.nodeType !== "deliverable") {
    const instruction = input.node.customInstruction ?? input.node.defaultInstruction ?? input.node.description ?? "请基于已接收的项目上下文完成本环节工作。";
    const mockValue = {
      summary: `${input.node.name}已完成，并形成可供下游继续使用的结构化成果。`,
      deliverables: [{ title: input.node.name, content: `已根据项目 Brief、上游成果与节点要求完成“${input.node.name}”。` }],
      findings: ["关键输入已纳入本环节判断", "输出已经按工作流上下文整理"],
      nextActions: ["将本环节成果流转给下一节点"]
    };
    const generated = await models.generateStructured({
      policyKey: input.node.nodeType === "manager" ? "manager_frontier" : "planner_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: agentTaskResultSchema,
      systemPrompt: input.employeeRolePrompt ?? `你是负责“${input.node.name}”的 AI 员工。必须基于项目 Brief 和上游真实成果工作，不得声称执行了未实际提供的外部工具。`,
      taskPrompt: JSON.stringify({ node: { id: input.node.id, name: input.node.name, type: input.node.nodeType, instruction }, context: input.context }),
      mockValue
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · ${input.node.name}`, artifactType: "agent_output", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: generated.isMock, structuredFallbackApplied: generated.structuredFallbackApplied }, inputArtifactIds: previousIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else {
    const artifactIds = input.artifacts.map((item) => item.id);
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · 正式交付`, artifactType: "deliverable", content: { summary: "工作流已通过人工确认，项目成果正式归档。", artifactIds, approval: input.context.inputs.previous, isMock: runtimeMode() === "mock" }, inputArtifactIds: artifactIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  }
  return { output: artifact.content, artifactId: artifact.id, title: artifact.title };
}

function buildRuntimeContext(input: {
  definition: Parameters<typeof buildContextPackage>[0]["definition"];
  projectId: string;
  runId: string;
  node: WorkflowNodeDefinition;
  brief: string;
  nodeRuns: NonNullable<Awaited<ReturnType<typeof getRun>>>["nodeRuns"];
  artifacts: Awaited<ReturnType<typeof listArtifacts>>;
  humanFeedback: string;
}): ContextPackage {
  const sourceNodeIds = new Set([
    ...input.definition.edges.filter((edge) => edge.targetNodeId === input.node.id).map((edge) => edge.sourceNodeId),
    ...input.node.inputBindings.map((binding) => binding.sourceNodeId)
  ]);
  const outputs = [...sourceNodeIds].flatMap((sourceNodeId) => {
    const nodeRun = [...input.nodeRuns].reverse().find((item) => item.nodeKey === sourceNodeId && item.status === "completed");
    if (!nodeRun) return [];
    const artifact = [...input.artifacts].reverse().find((item) => item.nodeRunId === nodeRun.id);
    return [{
      nodeId: sourceNodeId,
      value: {
        content: artifact?.content ?? nodeRun.outputSnapshot,
        nodeRun: { id: nodeRun.id, attempt: nodeRun.attempt },
        ...(artifact ? { artifact: { id: artifact.id, title: artifact.title, artifactType: artifact.artifactType, version: artifact.version } } : {})
      },
      artifactIds: artifact ? [artifact.id] : []
    }];
  });
  return buildContextPackage({
    definition: input.definition,
    projectId: input.projectId,
    runId: input.runId,
    nodeId: input.node.id,
    brief: input.brief,
    outputs,
    ...(input.humanFeedback ? { humanFeedback: input.humanFeedback } : {})
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function modelPolicyFor(node: WorkflowNodeDefinition): LogicalModelPolicy {
  if (node.requiredCapabilities.includes("image_generation")) return "image_default";
  if (node.nodeType === "manager") return "manager_frontier";
  return "planner_frontier";
}
function toModelRoute(provider: string, modelId: string, config: Record<string, unknown>, channel?: { id: string; baseUrl: string; apiKey: string | null }) : ModelRoute {
  if (!["openai", "anthropic", "ollama"].includes(provider)) throw new Error(`不支持的模型渠道：${provider}`);
  return { provider: provider as ModelProvider, modelId, config: { ...config, ...(channel ? { channelId: channel.id, baseUrl: channel.baseUrl, apiKey: channel.apiKey } : {}) } };
}
function safeError(error: unknown) { return error instanceof Error ? error.message : String(error); }
function delay(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)); }
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { stopping = true; });
void main();
