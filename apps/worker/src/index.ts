import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  buildContextPackage,
  buildDeliveryManifest,
  campaignProposalSchema,
  humanDecisionSchema,
  pmTaskAcceptanceSchema,
  pmTaskPlanSchema,
  projectUnderstandingSchema,
  topologicalSort,
  visualProductionPlanSchema,
  type CampaignProposal,
  type ContextPackage,
  type VisualProductionPlan,
  type WorkflowNodeDefinition
} from "@agenthub/agent-os";
import {
  CapabilityRegistry,
  FileReadCapability,
  GPT_CAPABILITY_KEYS,
  GptFastApiClient,
  GptFileReadCapability,
  GptImageGenerationCapability,
  GptKnowledgeRetrievalCapability,
  GptStructuredOutputCapability,
  GptWebSearchCapability,
  ImageGenerationCapability,
  MetaSoWebSearchCapability,
  StructuredOutputCapability,
  type CapabilityResult,
  type GptCapabilityKey,
  type GptFastApiRoute,
  type MetaSoSearchRoute
} from "@agenthub/capabilities";
import {
  appendRunEvent,
  acceptProjectTask,
  applyPmTaskPlan,
  claimQueuedRun,
  closeDb,
  createArtifact,
  createNodeRun,
  completeProjectTaskLedger,
  dispatchProjectTask,
  ensureProjectTaskLedger,
  getCapabilityBindings,
  getApiChannelRuntime,
  getEmployeeVersionRuntimeConfig,
  getGptCapabilitySession,
  heartbeatWorker,
  getRun,
  getRunDefinition,
  listArtifacts,
  listEmployees,
  listProjectTasks,
  pauseRunAtCheckpoint,
  recordModelUsage,
  resolveApiChannel,
  rejectProjectTask,
  setProjectTaskWaitingHuman,
  saveGptCapabilitySession,
  submitProjectTask,
  addManagerMessage,
  updateNodeRun,
  updateRun
} from "@agenthub/db";
import { createModelAdapter, StructuredOutputError, type LogicalModelPolicy, type ModelProvider, type ModelRoute, type ModelStreamEvent, type StructuredInput } from "@agenthub/model-router";
import { isEmployeeSoloWorkflow, runtimeMode, sanitizeArtifactContentForPresentation } from "@agenthub/shared";
import { LocalObjectStorageAdapter } from "@agenthub/storage";
import { buildVisualAssetPrompt, resolveVisualPromptAdapter, type VisualPromptTarget } from "./visual-prompt";
import { createCampaignDeck, type CampaignDeckImage } from "./campaign-deck";
import { finalizePmAcceptance } from "./task-acceptance";
import {
  LangGraphRuntimeAdapter,
  RuntimePauseSignal,
  type RunHandle,
  type RuntimeHumanDecisionInput,
  type RuntimeHumanInterruptInput,
  type RuntimeNodeExecutionInput
} from "@agenthub/workflow-runtime";

const workerId = `agenthub-${process.pid}-${randomUUID().slice(0, 6)}`;
const storage = new LocalObjectStorageAdapter();
const uploadStorage = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
const models = createModelAdapter(runtimeMode());
const capabilityRegistry = new CapabilityRegistry([
  new ImageGenerationCapability(storage),
  new MetaSoWebSearchCapability(),
  new StructuredOutputCapability(),
  new FileReadCapability(uploadStorage),
  new GptWebSearchCapability(),
  new GptImageGenerationCapability(storage),
  new GptFileReadCapability(),
  new GptKnowledgeRetrievalCapability(),
  new GptStructuredOutputCapability()
]);
const gptCapabilityKeys = new Set<string>(GPT_CAPABILITY_KEYS);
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
const imagePromptSchema = z.object({
  imagePrompt: z.string().min(20),
  visualRationale: z.string().min(1)
});

const humanReadableOutputProtocol = "成果表达与信息设计规范：先给读者结论和关键信息，再展开依据与细节。长文本字段使用结构化 Markdown，采用清晰的二、三级标题和短段落；比较、清单、预算、KPI、风险矩阵、受众或物料映射优先使用 Markdown 表格；时间线、用户旅程、审批链和执行路径优先使用编号步骤，必要时在字符串字段中加入 Mermaid flowchart 代码块。适合表格的数据应输出为字段稳定的 JSON 对象数组，便于前端转为真正表格。不要把所有内容写成同一种卡片式段落，不要用密集长句堆满页面。根输出仍必须严格符合目标 JSON Schema，不得在整个 JSON 外再包 Markdown 代码围栏。";

const campaignProposalSupplementSchema = campaignProposalSchema.pick({ documentTitle: true, visualProductionBrief: true, pptOutline: true });
const campaignSectionGroups: Array<{ label: string; schema: z.ZodType<Record<string, string>>; minimumCharacters: Record<string, number>; requirements: string[] }> = [
  { label: "执行摘要", schema: z.object({ executiveSummary: z.string().min(1) }), minimumCharacters: { executiveSummary: 500 }, requirements: ["明确项目命题、核心策略、创意抓手与交付价值"] },
  { label: "项目理解", schema: z.object({ projectUnderstanding: z.string().min(1) }), minimumCharacters: { projectUnderstanding: 700 }, requirements: ["区分事实、合理假设、目标、受众、场景、约束和成功标准"] },
  { label: "策略洞察", schema: z.object({ strategicInsight: z.string().min(1) }), minimumCharacters: { strategicInsight: 1_000 }, requirements: ["从信息推导到策略选择，不能只罗列现象"] },
  { label: "创意概念", schema: z.object({ creativeConcept: z.string().min(1) }), minimumCharacters: { creativeConcept: 800 }, requirements: ["包含 Big Idea、主题口号、叙事逻辑、参与机制和品牌关联"] },
  { label: "活动架构", schema: z.object({ activityArchitecture: z.string().min(1) }), minimumCharacters: { activityArchitecture: 1_200 }, requirements: ["包含模块、内容、机制、参与角色和产出"] },
  { label: "体验与空间", schema: z.object({ experienceAndSpace: z.string().min(1) }), minimumCharacters: { experienceAndSpace: 1_200 }, requirements: ["覆盖用户旅程、空间分区、舞台或核心场景、签到、互动、打卡、功能区与物料触点"] },
  { label: "流程与执行", schema: z.object({ agendaAndExecution: z.string().min(1) }), minimumCharacters: { agendaAndExecution: 1_200 }, requirements: ["包含时间线、人员、供应商、设备、协作、验收和应急切换"] },
  { label: "传播计划", schema: z.object({ communicationPlan: z.string().min(1) }), minimumCharacters: { communicationPlan: 800 }, requirements: ["覆盖预热、现场、扩散、内容资产、渠道节奏和传播衡量"] },
  { label: "运营与风险", schema: z.object({ operationsAndRisk: z.string().min(1) }), minimumCharacters: { operationsAndRisk: 900 }, requirements: ["覆盖预算逻辑、场地、审批、安全、天气、人员、设备、舆情和备选方案"] },
  { label: "衡量与 KPI", schema: z.object({ measurementAndKpi: z.string().min(1) }), minimumCharacters: { measurementAndKpi: 500 }, requirements: ["建立目标、指标、数据来源、统计口径与复盘方法的对应关系；所有未经客户确认的目标数值必须标记为待确认"] }
];

async function main() {
  console.info(`[worker] ${workerId} started in ${runtimeMode()} mode`);
  await heartbeatWorker(workerId, "online", { runtimeMode: runtimeMode(), pid: process.pid });
  const heartbeat = setInterval(() => {
    void heartbeatWorker(workerId, "online", { runtimeMode: runtimeMode(), pid: process.pid })
      .catch((error) => console.error("[worker] heartbeat failed", safeError(error)));
  }, 10_000);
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
  clearInterval(heartbeat);
  await heartbeatWorker(workerId, "stopping", { runtimeMode: runtimeMode(), pid: process.pid }).catch(() => undefined);
  await workflowRuntime.close();
  await closeDb();
}

async function executeRun(runId: string) {
  const bundle = await getRunDefinition(runId);
  const snapshot = await getRun(runId);
  if (!bundle || !snapshot) return;
  try {
    await stopAtRequestedCheckpoint(runId);
    await ensureRunTaskLedger(runId, bundle);
    if (!isEmployeeSoloWorkflow(bundle.definition)) await initializePmTaskPlan(runId, bundle);
    await stopAtRequestedCheckpoint(runId);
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
    await finalizeRun(
      bundle.project.id,
      bundle.definition.nodes.length,
      handle,
      isEmployeeSoloWorkflow(bundle.definition) ? String(bundle.definition.metadata.soloEmployeeName ?? "AI 员工") : undefined
    );
  } catch (error) {
    if (error instanceof RuntimePauseSignal || (error instanceof Error && error.name === "RuntimePauseSignal")) {
      console.info(`[worker] run ${runId} paused at a durable checkpoint`);
      return;
    }
    const paused = await getRun(runId);
    if (paused?.status === "paused" || paused?.status === "pausing") {
      await stopAtRequestedCheckpoint(runId).catch((signal) => {
        if (!(signal instanceof RuntimePauseSignal)) throw signal;
      });
      return;
    }
    const message = safeError(error);
    await updateRun(runId, { status: "failed", error: message, lockedAt: null, lockedBy: null });
    await appendRunEvent({ runId, type: "RUN_FAILED", payload: { error: message } });
    console.error(`[worker] run ${runId} failed`, message);
  }
}

async function stopAtRequestedCheckpoint(runId: string) {
  const current = await getRun(runId);
  if (!current || (current.status !== "pausing" && current.status !== "paused")) return;
  const checkpoint = await pauseRunAtCheckpoint(runId);
  if (checkpoint.changed) {
    await addManagerMessage({
      projectId: checkpoint.run.projectId,
      runId,
      role: "manager",
      messageType: "run_paused",
      content: "执行已停在安全检查点。当前环节的成果、PM Task、模型用量和流转位置均已保存，点击“继续执行”即可从这里恢复。",
      metadata: { cursor: checkpoint.run.cursor, currentNodeId: checkpoint.run.currentNodeKey, checkpoint: "postgres" }
    });
  }
  throw new RuntimePauseSignal(runId);
}

async function ensureRunTaskLedger(runId: string, bundle: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>) {
  const [employees, existing] = await Promise.all([listEmployees(), listProjectTasks(runId)]);
  if (existing.length) return existing;
  const order = topologicalSort(bundle.definition);
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const enabledNodes = order.flatMap((nodeId) => {
    const node = bundle.definition.nodes.find((item) => item.id === nodeId && item.enabled);
    return node ? [node] : [];
  });
  const solo = isEmployeeSoloWorkflow(bundle.definition);
  return ensureProjectTaskLedger({
    runId,
    projectId: bundle.project.id,
    projectTitle: solo ? `${bundle.project.name} · 单员工 Task` : `${bundle.project.name} · 完整项目 Task`,
    projectObjective: bundle.project.brief,
    projectAcceptanceCriteria: solo
      ? ["员工必须产生非 Mock 的真实成果", "最终交付物可追溯到员工版本、能力与模型调用"]
      : ["所有启用的工作环节均有真实成果或明确的人类决策记录", "所有子 Task 均通过 PM 或人类验收", "最终交付物可追溯到上游成果、执行员工与模型调用"],
    tasks: enabledNodes.map((node, index) => {
      const employee = node.assigneeEmployeeId ? employeeById.get(node.assigneeEmployeeId) : undefined;
      return {
        taskKey: `node:${node.id}`,
        nodeKey: node.id,
        sequence: index + 1,
        title: node.name,
        objective: node.customInstruction ?? node.defaultInstruction ?? node.description ?? `完成“${node.name}”并递交可验收成果。`,
        assigneeEmployeeId: node.assigneeEmployeeId ?? null,
        assigneeEmployeeVersionId: node.assigneeEmployeeVersionId ?? null,
        assigneeNameSnapshot: employee?.name ?? (node.nodeType === "human_confirmation" ? "项目负责人" : "待指派"),
        acceptanceCriteria: defaultAcceptanceCriteria(node)
      };
    })
  });
}

async function initializePmTaskPlan(runId: string, bundle: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>) {
  const existingArtifacts = await listArtifacts(bundle.project.id, runId);
  if (existingArtifacts.some((artifact) => artifact.artifactType === "project_task_plan")) return;
  const pmNode = bundle.definition.nodes.find((node) => node.enabled && node.nodeType === "manager");
  if (!pmNode?.assigneeEmployeeVersionId) throw new Error("工作流必须配置一位项目 PM，才能建立全局 Task 并下放工作");
  const [pmRuntime, team, taskLedger, runSnapshot] = await Promise.all([
    getEmployeeVersionRuntimeConfig(pmNode.assigneeEmployeeVersionId),
    listEmployees(),
    listProjectTasks(runId),
    getRun(runId)
  ]);
  if (!pmRuntime) throw new Error("项目 PM 的模型和提示词配置不存在");
  if (!runSnapshot) throw new Error("PM 全局任务规划缺少运行快照");
  const attempt = Math.max(0, ...runSnapshot.nodeRuns
    .filter((item) => item.nodeKey === "__pm_plan__")
    .map((item) => item.attempt)) + 1;
  const route = toModelRoute(pmRuntime.policy.provider, pmRuntime.policy.modelId, pmRuntime.policy.config, pmRuntime.channel);
  const nodeRun = await createNodeRun({
    runId,
    nodeKey: "__pm_plan__",
    attempt,
    status: "running",
    employeeId: pmNode.assigneeEmployeeId ?? null,
    employeeVersionId: pmNode.assigneeEmployeeVersionId,
    modelPolicySnapshot: { provider: pmRuntime.policy.provider, modelId: pmRuntime.policy.modelId, policyKey: pmRuntime.policy.key, phase: "pm_task_planning", runtime: "langgraph" },
    capabilitiesSnapshot: [],
    promptSnapshot: pmRuntime.version.rolePrompt,
    inputSnapshot: { project: bundle.project.name, brief: bundle.project.brief, taskCount: taskLedger.length - 1 },
    startedAt: new Date()
  });
  await appendRunEvent({ runId, type: "NODE_STARTED", nodeKey: "__pm_plan__", nodeRunId: nodeRun.id, payload: { nodeName: "PM 全局任务规划", phase: "pm_task_planning" } });
  try {
    const participants = team.filter((employee) => bundle.definition.nodes.some((node) => node.enabled && node.assigneeEmployeeId === employee.id));
    let generated: Awaited<ReturnType<typeof generatePmTaskPlan>> | undefined;
    let normalizedPlan: z.infer<typeof pmTaskPlanSchema>;
    let structuredFallbackApplied = false;
    try {
      generated = await generatePmTaskPlan({ runId, nodeRunId: nodeRun.id, node: pmNode, bundle, team: participants, route, rolePrompt: pmRuntime.version.rolePrompt });
      normalizedPlan = normalizePmTaskPlan(generated.data, bundle.definition, participants);
    } catch (error) {
      if (!(error instanceof StructuredOutputError)) throw error;
      structuredFallbackApplied = true;
      normalizedPlan = buildDeterministicPmTaskPlan(bundle, participants);
      await recordModelUsage({
        runId,
        nodeRunId: nodeRun.id,
        provider: error.provider,
        modelId: error.modelId,
        promptTokens: error.usage.inputTokens,
        completionTokens: error.usage.outputTokens,
        imagesGenerated: 0,
        latencyMs: error.latencyMs
      });
      await appendRunEvent({
        runId,
        type: "MODEL_STATUS",
        nodeKey: "__pm_plan__",
        nodeRunId: nodeRun.id,
        payload: {
          status: "structured_fallback_applied",
          provider: error.provider,
          modelId: error.modelId,
          nodeName: "PM 全局任务规划",
          role: "pm",
          reason: error.message
        }
      });
    }
    await applyPmTaskPlan(runId, normalizedPlan);
    const provider = generated?.provider ?? route.provider;
    const modelId = generated?.modelId ?? route.modelId;
    const artifact = await createJsonArtifact({ projectId: bundle.project.id, runId, nodeRunId: nodeRun.id, title: `${bundle.project.name} · PM 项目 Task 计划`, artifactType: "project_task_plan", content: { ...normalizedPlan, provider, modelId, isMock: false, structuredFallbackApplied }, inputArtifactIds: [], createdByEmployeeId: pmNode.assigneeEmployeeId, createdByEmployeeVersionId: pmNode.assigneeEmployeeVersionId });
    if (generated) await recordModelUsage({ runId, nodeRunId: nodeRun.id, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    await updateNodeRun(nodeRun.id, { status: "completed", outputSnapshot: { ...normalizedPlan, structuredFallbackApplied }, completedAt: new Date() });
    await appendRunEvent({ runId, type: "NODE_COMPLETED", nodeKey: "__pm_plan__", nodeRunId: nodeRun.id, payload: { nodeName: "PM 全局任务规划", artifactId: artifact.id, taskCount: normalizedPlan.tasks.length, structuredFallbackApplied } });
    await addManagerMessage({ projectId: bundle.project.id, runId, role: "manager", messageType: "task_plan", content: `我已读取完整流程、${participants.length} 位参与员工及用户要求，并建立 ${normalizedPlan.tasks.length} 个子 Task。接下来会按依赖顺序逐项下放，每项交付都必须通过 PM 或人类验收。`, metadata: { artifactId: artifact.id, taskCount: normalizedPlan.tasks.length, structuredFallbackApplied } });
  } catch (error) {
    const message = safeError(error);
    await updateNodeRun(nodeRun.id, { status: "failed", error: message, completedAt: new Date() });
    await appendRunEvent({ runId, type: "NODE_FAILED", nodeKey: "__pm_plan__", nodeRunId: nodeRun.id, payload: { nodeName: "PM 全局任务规划", error: message } });
    throw error;
  }
}

async function generatePmTaskPlan(input: {
  runId: string;
  nodeRunId: string;
  node: WorkflowNodeDefinition;
  bundle: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>;
  team: Awaited<ReturnType<typeof listEmployees>>;
  route: ModelRoute;
  rolePrompt: string;
}) {
  const pending: Record<"thinking" | "output", string> = { thinking: "", output: "" };
  let route: Pick<ModelStreamEvent, "provider" | "modelId"> | null = null;
  const flush = async (streamType: "thinking" | "output") => {
    const delta = pending[streamType];
    if (!delta || !route) return;
    pending[streamType] = "";
    await appendRunEvent({ runId: input.runId, type: "MODEL_STREAM", nodeKey: "__pm_plan__", nodeRunId: input.nodeRunId, payload: { streamType, delta, provider: route.provider, modelId: route.modelId, nodeName: "PM 全局任务规划", role: "pm" } });
  };
  try {
    return await models.generateStructured({
      policyKey: "manager_frontier",
      route: input.route,
      schema: pmTaskPlanSchema,
      systemPrompt: `${input.rolePrompt}\n\n${humanReadableOutputProtocol}\n\n执行协议：启动前先建立一个全局项目 Task，再按画布拓扑为每个启用的工作环节建立子 Task。每个子 Task 必须写明负责人、依赖、可验证的验收标准与是否需要人类确认。其他 Agent 只能接收你下放的当前 Task；其成果必须递交给你验收后才能推进下一项。不要替其他员工执行专业工作。`,
      taskPrompt: JSON.stringify({
        project: { name: input.bundle.project.name, brief: input.bundle.project.brief, existingUnderstanding: input.bundle.project.understanding },
        userSpecialRequirements: readStringArray(input.bundle.project.understanding.constraints),
        workflow: input.bundle.definition.nodes.filter((node) => node.enabled).map((node) => ({ id: node.id, name: node.name, type: node.nodeType, instruction: node.customInstruction ?? node.defaultInstruction ?? "", assigneeEmployeeId: node.assigneeEmployeeId, dependencies: input.bundle.definition.edges.filter((edge) => edge.targetNodeId === node.id).map((edge) => edge.sourceNodeId), requiresHumanApproval: node.nodeType === "human_confirmation" || node.requiresHumanConfirmation })),
        team: input.team.map((employee) => ({ id: employee.id, name: employee.name, role: employee.role, responsibility: employee.version?.defaultTask ?? "", outputRequirements: employee.version?.outputRequirements ?? "", capabilities: employee.version?.capabilityKeys ?? [] })),
        requirement: "tasks 必须覆盖每个启用的工作环节，nodeId 必须使用 workflow 中的真实 id，并严格按依赖顺序下放。"
      }),
      onStream: async (event) => {
        route = event;
        if (event.type === "status") {
          await flush("thinking");
          await flush("output");
          await appendRunEvent({ runId: input.runId, type: "MODEL_STATUS", nodeKey: "__pm_plan__", nodeRunId: input.nodeRunId, payload: { status: event.status, provider: event.provider, modelId: event.modelId, nodeName: "PM 全局任务规划", role: "pm" } });
          return;
        }
        if (!event.delta) return;
        pending[event.type] += event.delta;
        if (pending[event.type].length >= 96 || pending[event.type].includes("\n")) await flush(event.type);
      }
    });
  } finally {
    await flush("thinking");
    await flush("output");
  }
}

function defaultAcceptanceCriteria(node: WorkflowNodeDefinition) {
  const criteria = [
    `成果必须直接回应“${node.name}”的工作目标`,
    "成果必须基于项目 Brief 与真实上游产出，不得杜撰未执行的工作"
  ];
  if (node.outputSchema) criteria.push("输出必须符合该工作环节约定的数据结构");
  if (node.requiredCapabilities.includes("image_generation")) criteria.push("必须产生可预览的真实图片产出，并保留模型与来源记录");
  if (node.metadata.campaignProposal === true) criteria.push("十个核心策划章节合计不少于 8,800 个中文字符，并包含至少 8 项视觉 Brief 与 18 页 PPT 大纲");
  if (node.metadata.visualProductionPlanning === true) criteria.push("必须形成至少 8 项命名清楚的视觉生产任务，并覆盖 KV、核心空间、签到、互动、身份/导视与传播触点");
  if (node.metadata.visualSetProduction === true) criteria.push("必须实际生成至少 6 张相互独立且命名清楚的视觉图片，不得用 Prompt 或单张图代替整组交付");
  if (node.metadata.officeProduction === true) criteria.push("必须生成可下载的 16:9 PPTX，完整收录策略正文并引用本次运行产生的主要视觉图片");
  if (node.nodeType === "human_confirmation" || node.requiresHumanConfirmation) criteria.push("必须保存明确的人类通过、修改或终止决策");
  if (node.nodeType === "deliverable") criteria.push("正式交付必须包含全部已验收成果的可追溯引用");
  return criteria;
}

async function executeRuntimeNode(input: RuntimeNodeExecutionInput) {
  await stopAtRequestedCheckpoint(input.runId);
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
  const dispatchedTask = await dispatchProjectTask(input.runId, input.node.id);
  await updateRun(input.runId, { status: "running", currentNodeKey: input.node.id, cursor: Math.max(0, index) });
  const nodeRun = await createNodeRun({
    runId: input.runId,
    nodeKey: input.node.id,
    attempt,
    status: "running",
    employeeId: input.node.assigneeEmployeeId ?? null,
    employeeVersionId: input.node.assigneeEmployeeVersionId ?? null,
    modelPolicySnapshot: employeeRuntime ? { policyId: employeeRuntime.policy.id, policyKey: employeeRuntime.policy.key, policyName: employeeRuntime.policy.name, provider: employeeRuntime.policy.provider, modelId: employeeRuntime.policy.modelId, config: employeeRuntime.policy.config, channelId: employeeRuntime.channel?.id, channelKey: employeeRuntime.channel?.key, employeeVersion: employeeRuntime.version.version, requestedProvider: employeeRuntime.requestedPolicy.provider, requestedModelId: employeeRuntime.requestedPolicy.modelId, fallbackReason: employeeRuntime.fallbackReason, runtime: "langgraph" } : { logicalPolicy: modelPolicyFor(input.node), runtime: "langgraph" },
    capabilitiesSnapshot: capabilityBindings,
    promptSnapshot: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
    inputSnapshot: { brief: bundle.project.brief, humanFeedback: input.humanFeedback },
    startedAt: new Date()
  });
  await appendRunEvent({ runId: input.runId, type: "NODE_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, attempt, runtime: "langgraph" } });
  if (employeeRuntime?.fallbackReason) await appendRunEvent({ runId: input.runId, type: "MODEL_STATUS", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { status: "fallback", provider: employeeRuntime.policy.provider, modelId: employeeRuntime.policy.modelId, requestedProvider: employeeRuntime.requestedPolicy.provider, requestedModelId: employeeRuntime.requestedPolicy.modelId, reason: employeeRuntime.fallbackReason, nodeName: input.node.name } });

  try {
    const unavailable = capabilityBindings.filter((item) => !item.exists || !item.enabled || !item.assigned);
    if (unavailable.length > 0) {
      throw new Error(`能力不可用：${unavailable.map((item) => item.key).join("、")}`);
    }
    if (input.node.assigneeEmployeeId) await appendRunEvent({ runId: input.runId, type: "AGENT_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { employeeId: input.node.assigneeEmployeeId, nodeName: input.node.name } });
    await delay(20);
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
    const team = await listEmployees();
    const result = await executeNode({ node: input.node, runId: input.runId, nodeRunId: nodeRun.id, project: bundle.project, definition: bundle.definition, team, artifacts, context, pmRevisionFeedback: dispatchedTask?.acceptanceNote ?? "", ...(modelRoute ? { modelRoute } : {}), ...(employeeRuntime ? { employeeRolePrompt: employeeRuntime.version.rolePrompt } : {}) });
    const task = await submitProjectTask(input.runId, input.node.id, { artifactId: result.artifactId, nodeRunId: nodeRun.id });
    if (isEmployeeSoloWorkflow(bundle.definition)) {
      await acceptProjectTask(input.runId, input.node.id, "单员工试运行成果已真实生成并保存，直接进入交付归档。", { artifactId: result.artifactId, nodeRunId: nodeRun.id, solo: true });
      if (input.node.nodeType !== "deliverable") {
        await addManagerMessage({ projectId: bundle.project.id, runId: input.runId, role: "manager", messageType: "solo_task_completed", content: `“${input.node.name}”已经完成，真实成果已保存并正在整理交付结果。`, metadata: { nodeId: input.node.id, artifactId: result.artifactId, acceptance: true, solo: true } });
      }
    } else if (input.node.nodeType === "manager") {
      await acceptProjectTask(input.runId, input.node.id, "PM 已完成项目规划或阶段统筹，并将结果写入任务台账。", { artifactId: result.artifactId, nodeRunId: nodeRun.id });
    } else {
      const acceptance = await evaluateTaskAcceptance({ ...input, nodeRunId: nodeRun.id, bundle, task, result });
      if (!acceptance.accepted) {
        await rejectProjectTask(input.runId, input.node.id, acceptance.summary, { artifactId: result.artifactId, issues: acceptance.issues, evidence: acceptance.evidence });
        throw new Error(`PM 验收未通过：${acceptance.summary}${acceptance.issues.length ? `；${acceptance.issues.join("；")}` : ""}`);
      }
      await acceptProjectTask(input.runId, input.node.id, acceptance.summary, { artifactId: result.artifactId, evidence: acceptance.evidence, nextTaskInstruction: acceptance.nextTaskInstruction });
      const improvementNote = acceptance.issues.length ? `\n\n非阻断改进项：\n${acceptance.issues.map((issue) => `- ${issue}`).join("\n")}` : "";
      await addManagerMessage({ projectId: bundle.project.id, runId: input.runId, role: "manager", messageType: "task_accepted", content: `PM 已验收“${input.node.name}”：${acceptance.summary}${improvementNote}`, metadata: { nodeId: input.node.id, artifactId: result.artifactId, acceptance: true } });
    }
    await updateNodeRun(nodeRun.id, { status: "completed", outputSnapshot: result.output, completedAt: new Date() });
    if (input.node.assigneeEmployeeId) await appendRunEvent({ runId: input.runId, type: "AGENT_COMPLETED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { employeeId: input.node.assigneeEmployeeId, nodeName: input.node.name } });
    await appendRunEvent({ runId: input.runId, type: "NODE_COMPLETED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { nodeName: input.node.name, artifactId: result.artifactId } });
    if (input.nextNodeId) {
      await appendRunEvent({ runId: input.runId, type: "HANDOFF_STARTED", nodeKey: input.node.id, nodeRunId: nodeRun.id, payload: { fromNodeId: input.node.id, toNodeId: input.nextNodeId, artifactId: result.artifactId } });
      await delay(20);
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

async function evaluateTaskAcceptance(input: {
  runId: string;
  node: WorkflowNodeDefinition;
  nodeRunId: string;
  bundle: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>;
  task: Awaited<ReturnType<typeof submitProjectTask>>;
  result: { output: Record<string, unknown>; artifactId: string; title: string; artifactType: string; storageKey?: string | null; mimeType?: string | null };
}) {
  const pmNode = input.bundle.definition.nodes.find((node) => node.enabled && node.nodeType === "manager");
  if (!pmNode?.assigneeEmployeeVersionId) throw new Error("工作流没有配置可执行的项目 PM，无法进行任务验收");
  const [pmRuntime, taskLedger] = await Promise.all([
    getEmployeeVersionRuntimeConfig(pmNode.assigneeEmployeeVersionId),
    listProjectTasks(input.runId)
  ]);
  if (!pmRuntime) throw new Error("项目 PM 的运行配置不存在");
  const route = toModelRoute(pmRuntime.policy.provider, pmRuntime.policy.modelId, pmRuntime.policy.config, pmRuntime.channel);
  const started = Date.now();
  const generated = await models.generateStructured({
    policyKey: "manager_frontier",
    route,
    schema: pmTaskAcceptanceSchema,
    systemPrompt: `${pmRuntime.version.rolePrompt}\n\n你现在只做 PM 验收，不重做员工任务。验收目标是保证主流程顺利推进，同时保留质量意见。只要核心交付物真实存在、与当前任务方向一致、内容足以供下游继续工作，accepted 就必须为 true；来源标注、版本日期、表格字段、表达完整度、待客户确认的指标值等质量缺口一律写入 issues 和 nextTaskInstruction，作为非阻断改进项，不得因此退回。只有交付为空、不可解析、明显是 Mock、图片没有真实文件，或内容与任务完全无关时，accepted 才能为 false。`,
    taskPrompt: JSON.stringify({
      project: { name: input.bundle.project.name, brief: input.bundle.project.brief, specialRequirements: input.bundle.project.understanding },
      currentTask: input.task ? { title: input.task.title, objective: input.task.objective, assignee: input.task.assigneeNameSnapshot, acceptanceCriteria: input.task.acceptanceCriteria } : { title: input.node.name },
      priorAcceptedTasks: taskLedger.filter((task) => task.acceptanceStatus === "accepted").map((task) => ({ title: task.title, note: task.acceptanceNote })),
      employeeSubmission: { artifactId: input.result.artifactId, title: input.result.title, artifactType: input.result.artifactType, storageKey: input.result.storageKey, mimeType: input.result.mimeType, content: input.result.output }
    })
  });
  await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: Date.now() - started });
  return finalizePmAcceptance(generated.data, input.result);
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
  await dispatchProjectTask(input.runId, input.node.id);
  await setProjectTaskWaitingHuman(input.runId, input.node.id);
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
  await addManagerMessage({ projectId: bundle.project.id, runId: input.runId, role: "manager", messageType: "human_confirmation", content: `“${input.node.name}”已经开始。PM 已暂停工作流，请查看上游成果与 PM 建议，并决定通过、补充意见、退回修改、重新生成或终止。`, metadata: { nodeRunId: nodeRun.id } });
}

async function recordHumanDecision(input: RuntimeHumanDecisionInput) {
  const latest = await getRun(input.runId);
  const waiting = latest?.nodeRuns.find((item) => item.id === input.decision.nodeRunId);
  if (!waiting || waiting.status !== "waiting_human") return;
  await updateNodeRun(waiting.id, { status: "completed", completedAt: new Date(), outputSnapshot: { decision: input.decision.action, feedback: input.decision.feedback } });
  if (input.decision.action === "approve") await acceptProjectTask(input.runId, input.node.id, "人类已确认通过。", { nodeRunId: waiting.id, decision: input.decision.action, feedback: input.decision.feedback });
  else await rejectProjectTask(input.runId, input.node.id, input.decision.feedback || `人类决策：${input.decision.action}`, { nodeRunId: waiting.id, decision: input.decision.action });
  await appendRunEvent({ runId: input.runId, type: "NODE_COMPLETED", nodeKey: input.node.id, nodeRunId: waiting.id, payload: { nodeName: input.node.name, action: input.decision.action } });
}

async function finalizeRun(projectId: string, nodeCount: number, handle: RunHandle, soloEmployeeName?: string) {
  await stopAtRequestedCheckpoint(handle.runId);
  if (handle.status === "completed") {
    await completeProjectTaskLedger(handle.runId, soloEmployeeName ? "员工任务与正式交付均已完成，单员工试运行闭环。" : "所有子 Task 均已通过 PM 或人类验收，项目闭环完成。");
    await updateRun(handle.runId, { status: "completed", context: {}, currentNodeKey: null, cursor: nodeCount, completedAt: new Date(), lockedAt: null, lockedBy: null });
    await appendRunEvent({ runId: handle.runId, type: "RUN_COMPLETED", payload: { artifactCount: (await listArtifacts(projectId, handle.runId)).length, runtime: "langgraph" } });
    await addManagerMessage({ projectId, runId: handle.runId, role: "manager", messageType: "run_completed", content: soloEmployeeName ? `${soloEmployeeName}已完成本次任务。成果、模型调用和能力执行记录均已归档，可以直接打开交付结果查看。` : "本次工作流已经完成。所有成果都已归档，并保留了员工版本、输入、流转来源和运行时检查点。", metadata: { runtime: "langgraph", solo: Boolean(soloEmployeeName) } });
  }
  if (handle.status === "canceled") {
    await updateRun(handle.runId, { status: "canceled", context: {}, currentNodeKey: null, completedAt: new Date(), lockedAt: null, lockedBy: null });
    await addManagerMessage({ projectId, runId: handle.runId, role: "manager", messageType: "run_canceled", content: "你已终止本次工作流。已有成果和执行记录仍然保留。", metadata: { runtime: "langgraph" } });
  }
}

type ExecuteNodeInput = {
  node: WorkflowNodeDefinition;
  runId: string;
  nodeRunId: string;
  project: { id: string; brief: string; briefStorageKey?: string | null; understanding: Record<string, unknown>; name: string };
  definition: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>["definition"];
  team: Awaited<ReturnType<typeof listEmployees>>;
  artifacts: Awaited<ReturnType<typeof listArtifacts>>;
  context: ContextPackage;
  modelRoute?: ModelRoute;
  employeeRolePrompt?: string;
  pmRevisionFeedback: string;
};

async function executeNode(input: ExecuteNodeInput): Promise<{ output: Record<string, unknown>; artifactId: string; title: string; artifactType: string; storageKey?: string | null; mimeType?: string | null }> {
  const common = { projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, runtimeMode: runtimeMode() } as const;
  const fileRead = await executeFileReadIfRequested(input, common);
  const webSearch = await executeWebSearchIfRequested(input, common);
  const previousIds = [...new Set([...input.context.artifactIds, ...(fileRead ? [fileRead.artifactId] : []), ...(webSearch ? [webSearch.artifactId] : [])])];
  let artifact: Awaited<ReturnType<typeof createArtifact>>;
  const gptArtifact = await executeGptCapabilitiesIfRequested(input, common, previousIds);

  if (gptArtifact) {
    artifact = gptArtifact;
  } else if (input.node.id === "brief" || input.node.name.includes("Brief")) {
    const generated = await generateForNode(input, {
      policyKey: "manager_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: projectUnderstandingSchema,
      systemPrompt: `${input.employeeRolePrompt ?? "你是 AI 执行经理，负责准确理解项目 Brief，并形成可供下游员工直接使用的结构化项目理解。"}\n\n${humanReadableOutputProtocol}`,
      taskPrompt: JSON.stringify({ projectName: input.project.name, brief: input.project.brief, attachedFile: fileRead?.result.content, existingUnderstanding: input.project.understanding, instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "", pmRevisionFeedback: input.pmRevisionFeedback || undefined })
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createJsonArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · 项目理解`, artifactType: "project_understanding", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: false }, inputArtifactIds: [], createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.metadata.campaignProposal === true) {
    const systemPrompt = `${input.employeeRolePrompt ?? "你是资深活动整合营销策划总监。"}\n\n${humanReadableOutputProtocol}\n\n你必须交付一份可直接进入客户提案 PPT 的完整活动策划正文。策略是整个项目的核心，视觉仅是其后置表达。不得用摘要、目录或占位句代替正文。每个章节都要有推导、方案和执行细节。信息不足时标注合理假设，不得编造已确认事实。不同批次章节必须沿用同一核心命题、Big Idea、受众和品牌口径。每章开头先给结论；能用表格、时间线、流程图、矩阵表达的内容，不要退化成长段堆叠。`;
    const baseTask = {
      project: { name: input.project.name, brief: input.project.brief, understanding: input.project.understanding },
      upstreamContext: input.context,
      attachedFile: fileRead?.result.content,
      research: webSearch?.result.content,
      instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
      pmRevisionFeedback: input.pmRevisionFeedback || undefined
    };
    const sections: Record<string, string> = {};
    let lastRoute = { provider: "unknown", modelId: "unknown" };
    const campaignBatchTotal = campaignSectionGroups.length + 1;
    for (const [batchIndex, group] of campaignSectionGroups.entries()) {
      await appendRunEvent({
        runId: input.runId,
        type: "MODEL_STATUS",
        nodeKey: input.node.id,
        nodeRunId: input.nodeRunId,
        payload: { status: "batch_started", batchIndex: batchIndex + 1, batchTotal: campaignBatchTotal, batchLabel: group.label, nodeName: input.node.name, role: "employee" }
      });
      const generated = await generateForNode(input, {
        policyKey: "planner_frontier",
        ...(input.modelRoute ? { route: input.modelRoute } : {}),
        schema: group.schema,
        maxOutputTokens: 5_000,
        systemPrompt,
        taskPrompt: JSON.stringify({ ...baseTask, currentBatch: group.label, detailedRequirements: group.requirements, minimumChineseCharacters: group.minimumCharacters, writingRule: "本批次只写 Schema 指定的一个章节。正文应达到最低值的 1.25 至 1.6 倍，不得无限扩写；必须用具体推导、场景、机制、流程和例子充实内容，不得用重复句或占位内容凑字数。务必预留输出空间并闭合 JSON 字符串与根对象。", establishedStrategyAnchor: [sections.executiveSummary, sections.strategicInsight, sections.creativeConcept].filter(Boolean).join("\n").slice(0, 2_400) || undefined })
      });
      Object.assign(sections, generated.data);
      lastRoute = { provider: generated.provider, modelId: generated.modelId };
      await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
      for (const [field, minimumCharacters] of Object.entries(group.minimumCharacters)) {
        let expansionAttempt = 0;
        while (campaignTextLength(sections[field] ?? "") < minimumCharacters && expansionAttempt < 3) {
          expansionAttempt += 1;
          const currentContent = sections[field] ?? "";
          const currentCharacters = campaignTextLength(currentContent);
          const missingCharacters = minimumCharacters - currentCharacters;
          const expansionLabel = `${group.label} · 补充 ${campaignFieldLabel(field)}`;
          await appendRunEvent({
            runId: input.runId,
            type: "MODEL_STATUS",
            nodeKey: input.node.id,
            nodeRunId: input.nodeRunId,
            payload: { status: "batch_expanding", batchIndex: batchIndex + 1, batchTotal: campaignBatchTotal, batchLabel: expansionLabel, field, minimumCharacters, currentCharacters, expansionAttempt, nodeName: input.node.name, role: "employee" }
          });
          const expansion = await generateForNode(input, {
            policyKey: "planner_frontier",
            ...(input.modelRoute ? { route: input.modelRoute } : {}),
            schema: z.object({ addendum: z.string().min(1) }),
            maxOutputTokens: 4_000,
            systemPrompt,
            taskPrompt: JSON.stringify({
              ...baseTask,
              section: campaignFieldLabel(field),
              existingContent: currentContent,
              establishedStrategyAnchor: [sections.executiveSummary, sections.strategicInsight, sections.creativeConcept].filter(Boolean).join("\n").slice(0, 2_400) || undefined,
              task: `当前章节还差至少 ${missingCharacters} 个中文字符。请只输出可直接接在原文后的新增正文，建议不少于 ${missingCharacters + 250} 个中文字符。必须补充新的推导、场景、机制、执行细节或例子，不得复述原文，不得写“待补充”等占位内容。`
            })
          });
          sections[field] = `${currentContent}\n\n${expansion.data.addendum}`;
          lastRoute = { provider: expansion.provider, modelId: expansion.modelId };
          await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: expansion.provider, modelId: expansion.modelId, promptTokens: expansion.usage.inputTokens, completionTokens: expansion.usage.outputTokens, imagesGenerated: 0, latencyMs: expansion.latencyMs });
        }
        if (campaignTextLength(sections[field] ?? "") < minimumCharacters) throw new Error(`${campaignFieldLabel(field)}正文不足 ${minimumCharacters} 字，当前为 ${campaignTextLength(sections[field] ?? "")} 字`);
      }
      await appendRunEvent({
        runId: input.runId,
        type: "MODEL_STATUS",
        nodeKey: input.node.id,
        nodeRunId: input.nodeRunId,
        payload: { status: "batch_completed", batchIndex: batchIndex + 1, batchTotal: campaignBatchTotal, batchLabel: group.label, nodeName: input.node.name, role: "employee" }
      });
    }
    await appendRunEvent({
      runId: input.runId,
      type: "MODEL_STATUS",
      nodeKey: input.node.id,
      nodeRunId: input.nodeRunId,
      payload: { status: "batch_started", batchIndex: campaignBatchTotal, batchTotal: campaignBatchTotal, batchLabel: "视觉 Brief 与 PPT 大纲", nodeName: input.node.name, role: "employee" }
    });
    const supplement = await generateForNode(input, {
      policyKey: "planner_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: campaignProposalSupplementSchema,
      maxOutputTokens: 7_000,
      systemPrompt,
      taskPrompt: JSON.stringify({
        ...baseTask,
        establishedProposal: sections,
        task: "为已经完成的十章方案给出正式文档标题、至少 8 项命名明确的视觉生产 Brief 和至少 18 页 PPT 大纲。视觉生产必须覆盖 KV、主舞台或同等级核心空间、入口/门头、签到区、互动/打卡点、胸卡/工作证与导视、传播海报、PPT 信息图；PPT 大纲须为每页标记引用的视觉资产名称。"
      })
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: supplement.provider, modelId: supplement.modelId, promptTokens: supplement.usage.inputTokens, completionTokens: supplement.usage.outputTokens, imagesGenerated: 0, latencyMs: supplement.latencyMs });
    await appendRunEvent({
      runId: input.runId,
      type: "MODEL_STATUS",
      nodeKey: input.node.id,
      nodeRunId: input.nodeRunId,
      payload: { status: "batch_completed", batchIndex: campaignBatchTotal, batchTotal: campaignBatchTotal, batchLabel: "视觉 Brief 与 PPT 大纲", nodeName: input.node.name, role: "employee" }
    });
    const proposal = campaignProposalSchema.parse({ ...sections, ...supplement.data });
    const coreCopyCharacters = campaignCoreCharacterCount(proposal);
    if (coreCopyCharacters < 8_800) throw new Error(`策略策划正文不足 8,800 字，当前为 ${coreCopyCharacters} 字`);
    const title = `${input.project.name} · 完整活动策划方案`;
    artifact = await createJsonArtifact({
      projectId: input.project.id,
      runId: input.runId,
      nodeRunId: input.nodeRunId,
      title,
      artifactType: "campaign_proposal",
      content: { ...proposal, coreCopyCharacters, provider: supplement.provider ?? lastRoute.provider, modelId: supplement.modelId ?? lastRoute.modelId, generationBatches: campaignSectionGroups.length + 1, isMock: false },
      inputArtifactIds: previousIds,
      ...nextArtifactRevision(input.artifacts, title, "campaign_proposal"),
      createdByEmployeeId: input.node.assigneeEmployeeId,
      createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
    });
  } else if (input.node.metadata.visualProductionPlanning === true) {
    const proposal = findLatestParsedArtifact(input.artifacts, "campaign_proposal", campaignProposalSchema);
    if (!proposal) throw new Error("未找到已通过审稿的完整活动策划方案，无法拆解视觉生产清单");
    const targetImageRoute = await resolveWorkflowImageRoute(input);
    const promptTarget: VisualPromptTarget = {
      provider: targetImageRoute?.provider ?? "openai",
      modelId: targetImageRoute?.modelId ?? process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2"
    };
    const promptAdapter = resolveVisualPromptAdapter(promptTarget);
    const generated = await generateForNode(input, {
      policyKey: "planner_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: visualProductionPlanSchema,
      maxOutputTokens: 8_000,
      systemPrompt: `${input.employeeRolePrompt ?? "你是活动视觉总监。"}\n\n${humanReadableOutputProtocol}\n\n你的工作是把已确认的策略方案翻译为可生产的整组视觉资产，不得重写或削弱策略。你不是自由发挥的画师：必须针对指定图片模型，为每项资产填写完整的 14 字段 Prompt Schema，包括 Visual DNA、Output Type、Subject、Environment、Composition、Camera、Spatial Structure、Material、Lighting、Color、Action、Emotion、Style、Constraints。所有资产共享同一 Visual Guideline，并用明确中文资产名和安全英文文件名管理。实景类画面必须克制、真实、可搭建；默认仅允许 0–3 人、中远景或广角、单一连贯场景、低密度排布和真实人体尺度，禁止特写、拥挤人群、拼贴、多分屏、超现实悬浮结构、夸张尺度和装饰元素堆叠。`,
      taskPrompt: JSON.stringify({
        projectName: input.project.name,
        proposal,
        instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
        pmRevisionFeedback: input.pmRevisionFeedback || undefined,
        targetImageModel: { ...promptTarget, promptAdapter: promptAdapter.id },
        mandatoryAssets: ["活动 KV", "主舞台主视觉或同等级核心空间", "入口或门头", "签到区", "核心互动或打卡点", "胸卡/工作证或导视物料", "传播海报", "PPT 信息图"],
        promptSchema: ["visualDna", "outputType", "subject", "environment", "composition", "camera", "spatialStructure", "material", "lighting", "color", "action", "emotion", "style", "constraints"],
        fixedProductionRules: ["2K-ready 高精度目标", "单一连贯场景", "人物 0–3 人", "非人物特写", "低密度、不堆叠", "真实人体尺度与可搭建结构", "不生成小字、乱码或虚构 Logo"],
        promptRule: "prompt 字段只提交不少于 120 字的语义草稿；系统会根据 14 字段和目标模型重新编译最终 Prompt，固定真实性约束不得省略。"
      })
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    const plan: VisualProductionPlan = {
      ...generated.data,
      promptTarget: { ...promptTarget, adapterId: promptAdapter.id, contractVersion: 1 },
      productionItems: generated.data.productionItems.map((item) => {
        const compiled = buildVisualAssetPrompt({ projectName: input.project.name, directionName: generated.data.directionName, guideline: generated.data.visualGuideline, item, target: promptTarget });
        return { ...item, promptSpec: compiled.promptSpec, prompt: compiled.prompt };
      })
    };
    const title = `${input.project.name} · 视觉生产清单`;
    artifact = await createJsonArtifact({
      projectId: input.project.id,
      runId: input.runId,
      nodeRunId: input.nodeRunId,
      title,
      artifactType: "visual_production_plan",
      content: { ...plan, provider: generated.provider, modelId: generated.modelId, isMock: false },
      inputArtifactIds: previousIds,
      ...nextArtifactRevision(input.artifacts, title, "visual_production_plan"),
      createdByEmployeeId: input.node.assigneeEmployeeId,
      createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
    });
  } else if (input.node.id === "visual" || input.node.name.includes("视觉需求")) {
    const generated = await generateForNode(input, { policyKey: "planner_frontier", ...(input.modelRoute ? { route: input.modelRoute } : {}), schema: visualRequirementSchema, systemPrompt: `${input.employeeRolePrompt ?? "你是策划师，只整理可供设计师直接执行的视觉需求。不得杜撰没有出现在 Brief 或上游成果里的项目事实。"}\n\n${humanReadableOutputProtocol}`, taskPrompt: JSON.stringify({ context: input.context, attachedFile: fileRead?.result.content, instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "", pmRevisionFeedback: input.pmRevisionFeedback || undefined }) });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createJsonArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · 视觉需求`, artifactType: "visual_requirement", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: false }, inputArtifactIds: previousIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.metadata.visualSetProduction === true) {
    artifact = await executeVisualSetProduction(input, common, previousIds);
  } else if (input.node.id === "image" || input.node.requiredCapabilities.includes("image_generation")) {
    const previous = isRecord(input.context.inputs.previous) ? input.context.inputs.previous : {};
    const upstream = isRecord(previous.content) ? previous.content : previous;
    let basePrompt = findImagePrompt(upstream);
    if (!basePrompt) {
      const promptResult = await generateForNode(input, {
        policyKey: "planner_frontier",
        ...(input.modelRoute ? { route: input.modelRoute } : {}),
        schema: imagePromptSchema,
        systemPrompt: `${input.employeeRolePrompt ?? "你是视觉设计师。请把项目 Brief、策划成果与人工审批意见转化为一条可直接交给图片生成模型的具体视觉提示词。不得杜撰品牌、人物或数据；提示词必须明确主体、环境、构图、光线、风格和需要避开的内容。"}\n\n${humanReadableOutputProtocol}`,
        taskPrompt: JSON.stringify({
          projectName: input.project.name,
          brief: input.project.brief,
          attachedFile: fileRead?.result.content,
          instruction: input.node.customInstruction ?? input.node.defaultInstruction ?? "",
          approval: input.context.inputs.previous,
          upstreamArtifacts: input.artifacts.map((item) => ({ title: item.title, artifactType: item.artifactType, content: item.content }))
        })
      });
      await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: promptResult.provider, modelId: promptResult.modelId, promptTokens: promptResult.usage.inputTokens, completionTokens: promptResult.usage.outputTokens, imagesGenerated: 0, latencyMs: promptResult.latencyMs });
      basePrompt = promptResult.data.imagePrompt;
      await appendRunEvent({ runId: input.runId, type: "CAPABILITY_COMPLETED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "visual_prompt_generation", provider: promptResult.provider, modelId: promptResult.modelId, rationale: promptResult.data.visualRationale } });
    }
    const prompt = input.context.humanFeedback ? `${basePrompt}\n本轮必须落实的人工修改要求：${input.context.humanFeedback}` : basePrompt;
    const priorImage = [...input.artifacts].reverse().find((item) => item.artifactType === "image");
    const lineageIds = [...new Set([...previousIds, ...(priorImage ? [priorImage.id] : [])])];
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_STARTED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation" } });
    const imageRoute = await resolveImageModelRoute(input.modelRoute);
    const generated = await capabilityRegistry.execute("image_generation", { ...common, ...(imageRoute ? { imageRoute } : {}) }, { prompt, title: `${input.project.name} · ${input.node.name} V${input.artifacts.filter((item) => item.artifactType === "image").length + 1}` });
    if (generated.usage) await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.usage.provider, modelId: generated.usage.modelId, promptTokens: generated.usage.promptTokens, completionTokens: generated.usage.completionTokens, imagesGenerated: generated.usage.imagesGenerated, latencyMs: generated.usage.latencyMs });
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_COMPLETED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation", isMock: false, provider: generated.usage?.provider, modelId: generated.usage?.modelId } });
    artifact = await createArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: String(generated.content.title ?? `${input.project.name} · 视觉图片`), artifactType: "image", content: { ...generated.content, summary: "真实图片模型已完成生成。", storageKey: generated.storageKey, mimeType: generated.mimeType, isMock: false }, storageKey: generated.storageKey, mimeType: generated.mimeType, inputArtifactIds: lineageIds, version: input.artifacts.filter((item) => item.artifactType === "image").length + 1, ...(priorImage ? { supersedesArtifactId: priorImage.id } : {}), createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else if (input.node.id === "report" || input.node.name.includes("汇报")) {
    const images = input.artifacts.filter((item) => item.artifactType === "image");
    const generated = await generateForNode(input, { policyKey: "manager_frontier", ...(input.modelRoute ? { route: input.modelRoute } : {}), schema: managerReportSchema, systemPrompt: `${input.employeeRolePrompt ?? "你是项目 PM，只基于已产生的员工成果做汇总、识别风险并向人请求明确判断，不得声称不存在的交付已完成。"}\n\n${humanReadableOutputProtocol}`, taskPrompt: JSON.stringify({ context: input.context, attachedFile: fileRead?.result.content, imageVersions: images.length }) });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    artifact = await createJsonArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: "PM 阶段汇报", artifactType: "manager_report", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: false }, inputArtifactIds: previousIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
    await addManagerMessage({ projectId: input.project.id, runId: input.runId, role: "manager", messageType: "report", content: `${generated.data.summary}\n\n${generated.data.decisionNeeded}`, metadata: { artifactId: artifact.id } });
  } else if (input.node.metadata.officeProduction === true) {
    artifact = await executeOfficeProduction(input, previousIds);
  } else if (input.node.nodeType !== "deliverable") {
    const instruction = input.node.customInstruction ?? input.node.defaultInstruction ?? input.node.description ?? "请基于已接收的项目上下文完成本环节工作。";
    const generated = await generateForNode(input, {
      policyKey: input.node.nodeType === "manager" ? "manager_frontier" : "planner_frontier",
      ...(input.modelRoute ? { route: input.modelRoute } : {}),
      schema: agentTaskResultSchema,
      systemPrompt: `${input.employeeRolePrompt ?? `你是负责“${input.node.name}”的 AI 员工。必须基于项目 Brief 和上游真实成果工作，不得声称执行了未实际提供的外部工具。`}\n\n${humanReadableOutputProtocol}`,
      taskPrompt: JSON.stringify({ node: { id: input.node.id, name: input.node.name, type: input.node.nodeType, instruction }, context: input.context, attachedFile: fileRead?.result.content, externalResearch: webSearch?.result.content, pmRevisionFeedback: input.pmRevisionFeedback || undefined })
    });
    await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.provider, modelId: generated.modelId, promptTokens: generated.usage.inputTokens, completionTokens: generated.usage.outputTokens, imagesGenerated: 0, latencyMs: generated.latencyMs });
    const title = `${input.project.name} · ${input.node.name}`;
    artifact = await createJsonArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title, artifactType: "agent_output", content: { ...generated.data, provider: generated.provider, modelId: generated.modelId, isMock: false }, inputArtifactIds: previousIds, ...nextArtifactRevision(input.artifacts, title, "agent_output"), createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  } else {
    const run = await getRun(input.runId);
    const nodeIdByRunId = new Map(run?.nodeRuns.map((nodeRun) => [nodeRun.id, nodeRun.nodeKey]) ?? []);
    const stageOrder = new Map(topologicalSort(input.definition).map((nodeId, index) => [nodeId, index]));
    const manifest = buildDeliveryManifest({
      projectName: input.project.name,
      artifacts: input.artifacts.map((item) => {
        const sourceNodeId = item.nodeRunId ? nodeIdByRunId.get(item.nodeRunId) ?? null : null;
        const sourceNode = sourceNodeId ? input.definition.nodes.find((node) => node.id === sourceNodeId) : undefined;
        const sourceEmployee = sourceNode?.assigneeEmployeeId ? input.team.find((employee) => employee.id === sourceNode.assigneeEmployeeId) : undefined;
        return {
          id: item.id,
          title: item.title,
          artifactType: item.artifactType,
          version: item.version,
          mimeType: item.mimeType,
          sourceNodeId,
          sourceNodeName: sourceNode?.name ?? null,
          sourceEmployeeName: sourceEmployee?.name ?? null,
          stageOrder: sourceNodeId ? stageOrder.get(sourceNodeId) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER,
          createdAt: item.createdAt,
          supersedesArtifactId: item.supersedesArtifactId
        };
      })
    });
    artifact = await createJsonArtifact({ projectId: input.project.id, runId: input.runId, nodeRunId: input.nodeRunId, title: `${input.project.name} · 正式交付`, artifactType: "deliverable", content: { ...manifest, approval: input.context.inputs.previous, isMock: false }, inputArtifactIds: manifest.artifactIds, createdByEmployeeId: input.node.assigneeEmployeeId, createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId });
  }
  if (input.node.metadata.reportsToPm === true) {
    await addManagerMessage({
      projectId: input.project.id,
      runId: input.runId,
      role: "manager",
      messageType: "employee_report",
      content: `【任务状态】已完成\n\n【工作环节】${input.node.name}\n\n【交付物】${artifact.title}\n\n【建议下一步】PM 检查本次成果，并按画布中的汇报关系推动下一工作环节。`,
      metadata: { artifactId: artifact.id, nodeId: input.node.id, reportProtocol: true }
    });
  }
  return { output: artifact.content, artifactId: artifact.id, title: artifact.title, artifactType: artifact.artifactType, storageKey: artifact.storageKey, mimeType: artifact.mimeType };
}

async function executeVisualSetProduction(
  input: ExecuteNodeInput,
  common: { projectId: string; runId: string; nodeRunId: string; runtimeMode: "real" },
  previousIds: string[]
) {
  const plan = findLatestParsedArtifact(input.artifacts, "visual_production_plan", visualProductionPlanSchema);
  if (!plan) throw new Error("未找到视觉生产清单，无法开始整组视觉生产");
  const items = selectVisualProductionItems(plan);
  if (items.length < 6) throw new Error("视觉生产清单中可执行的 P0/P1 资产不足 6 项");
  const imageRoute = await resolveImageModelRoute(input.modelRoute);
  const promptTarget: VisualPromptTarget = { provider: imageRoute?.provider ?? "openai", modelId: imageRoute?.modelId ?? process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-2" };
  const imageArtifacts: Awaited<ReturnType<typeof createArtifact>>[] = [];

  for (const [index, item] of items.entries()) {
    const compiled = buildVisualAssetPrompt({ projectName: input.project.name, directionName: plan.directionName, guideline: plan.visualGuideline, item, target: promptTarget, ...(input.context.humanFeedback ? { humanFeedback: input.context.humanFeedback } : {}) });
    const prompt = compiled.prompt;
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_STARTED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation", assetName: item.assetName, assetIndex: index + 1, assetTotal: items.length } });
    const generated = await capabilityRegistry.execute("image_generation", { ...common, ...(imageRoute ? { imageRoute } : {}) }, { prompt, title: `${input.project.name} · ${item.assetName}`, size: imageSizeForAspectRatio(item.aspectRatio), storageSuffix: `${String(index + 1).padStart(2, "0")}-${safeStorageSuffix(item.fileName)}` });
    if (!generated.storageKey || !generated.mimeType) throw new Error(`“${item.assetName}”未返回真实图片文件`);
    if (generated.usage) await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: generated.usage.provider, modelId: generated.usage.modelId, promptTokens: generated.usage.promptTokens, completionTokens: generated.usage.completionTokens, imagesGenerated: generated.usage.imagesGenerated, latencyMs: generated.usage.latencyMs });
    const title = `${input.project.name} · ${item.assetName}`;
    const imageArtifact = await createArtifact({
      projectId: input.project.id,
      runId: input.runId,
      nodeRunId: input.nodeRunId,
      title,
      artifactType: "image",
      content: { assetName: item.assetName, category: item.category, priority: item.priority, purpose: item.purpose, aspectRatio: item.aspectRatio, fileName: item.fileName, mustShow: item.mustShow, promptSpec: compiled.promptSpec, prompt, promptAdapterId: compiled.adapterId, promptTarget, visualDirection: plan.directionName, storageKey: generated.storageKey, mimeType: generated.mimeType, provider: generated.usage?.provider, modelId: generated.usage?.modelId, isMock: false },
      storageKey: generated.storageKey,
      mimeType: generated.mimeType,
      inputArtifactIds: previousIds,
      ...nextArtifactRevision(input.artifacts, title, "image"),
      createdByEmployeeId: input.node.assigneeEmployeeId,
      createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
    });
    imageArtifacts.push(imageArtifact);
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_COMPLETED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: "image_generation", assetName: item.assetName, artifactId: imageArtifact.id, storageKey: generated.storageKey, mimeType: generated.mimeType, isMock: false } });
  }

  const title = `${input.project.name} · 整组视觉资产`;
  return createJsonArtifact({
    projectId: input.project.id,
    runId: input.runId,
    nodeRunId: input.nodeRunId,
    title,
    artifactType: "visual_asset_collection",
    content: {
      summary: `已依据完整策略和统一视觉规范生成 ${imageArtifacts.length} 张主要视觉资产。`,
      directionName: plan.directionName,
      visualGuideline: plan.visualGuideline,
      imageCount: imageArtifacts.length,
      imageAssets: imageArtifacts.map((item) => ({ artifactId: item.id, title: item.title, artifactType: item.artifactType, storageKey: item.storageKey, mimeType: item.mimeType })),
      isMock: false
    },
    inputArtifactIds: [...new Set([...previousIds, ...imageArtifacts.map((item) => item.id)])],
    ...nextArtifactRevision(input.artifacts, title, "visual_asset_collection"),
    createdByEmployeeId: input.node.assigneeEmployeeId,
    createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
  });
}

async function executeOfficeProduction(input: ExecuteNodeInput, previousIds: string[]) {
  const proposalArtifact = [...input.artifacts].reverse().find((item) => item.artifactType === "campaign_proposal");
  if (!proposalArtifact) throw new Error("未找到完整活动策划方案，Office 节点不能生成 PPTX");
  const proposal = campaignProposalSchema.parse(proposalArtifact.content);
  const superseded = new Set(input.artifacts.map((item) => item.supersedesArtifactId).filter((value): value is string => Boolean(value)));
  const imageArtifacts = input.artifacts.filter((item) => item.artifactType === "image" && item.storageKey && !superseded.has(item.id));
  if (imageArtifacts.length < 6) throw new Error(`Office 节点至少需要 6 张有效视觉图片，当前只有 ${imageArtifacts.length} 张`);
  const images: CampaignDeckImage[] = [];
  for (const item of imageArtifacts.slice(0, 10)) {
    const stored = await storage.get(item.storageKey!);
    images.push({ title: item.title, purpose: typeof item.content.purpose === "string" ? item.content.purpose : "用于活动策划提案的视觉表达", mimeType: item.mimeType ?? stored.contentType, bytes: stored.bytes });
  }
  const deck = await createCampaignDeck({ projectName: input.project.name, proposal, images });
  if (deck.bytes.byteLength < 20_000 || String.fromCharCode(...deck.bytes.slice(0, 2)) !== "PK") throw new Error("PPTX 文件生成失败或文件结构不完整");
  const key = `${input.project.id}/${input.runId}/${input.nodeRunId}-campaign-proposal.pptx`;
  const mimeType = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  await storage.put({ key, bytes: deck.bytes, contentType: mimeType });
  const title = `${input.project.name} · 活动策划全案 PPTX`;
  const coreCopyCharacters = campaignCoreCharacterCount(proposal);
  return createArtifact({
    projectId: input.project.id,
    runId: input.runId,
    nodeRunId: input.nodeRunId,
    title,
    artifactType: "campaign_proposal_pptx",
    content: {
      summary: `已将 ${coreCopyCharacters} 字完整策略正文与 ${images.length} 张主要视觉资产组装为 ${deck.slideCount} 页 16:9 活动策划 PPTX。`,
      slideCount: deck.slideCount,
      coreCopyCharacters,
      strategyArtifactId: proposalArtifact.id,
      visualArtifactIds: imageArtifacts.slice(0, 10).map((item) => item.id),
      sectionSlides: deck.sectionSlides,
      outputFormat: "pptx",
      storageKey: key,
      mimeType,
      isMock: false
    },
    storageKey: key,
    mimeType,
    inputArtifactIds: [...new Set([...previousIds, proposalArtifact.id, ...imageArtifacts.map((item) => item.id)])],
    ...nextArtifactRevision(input.artifacts, title, "campaign_proposal_pptx"),
    createdByEmployeeId: input.node.assigneeEmployeeId,
    createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
  });
}

function campaignCoreCharacterCount(proposal: CampaignProposal) {
  return [proposal.executiveSummary, proposal.projectUnderstanding, proposal.strategicInsight, proposal.creativeConcept, proposal.activityArchitecture, proposal.experienceAndSpace, proposal.agendaAndExecution, proposal.communicationPlan, proposal.operationsAndRisk, proposal.measurementAndKpi].reduce((total, value) => total + campaignTextLength(value), 0);
}

function campaignTextLength(value: string) { return value.replace(/\s/g, "").length; }
function campaignFieldLabel(field: string) { return ({ executiveSummary: "执行摘要", projectUnderstanding: "项目理解", strategicInsight: "策略洞察", creativeConcept: "创意概念", activityArchitecture: "活动架构", experienceAndSpace: "体验与空间", agendaAndExecution: "流程与执行", communicationPlan: "传播计划", operationsAndRisk: "运营与风险", measurementAndKpi: "衡量与 KPI" } as Record<string, string>)[field] ?? field; }

function findLatestParsedArtifact<T>(artifacts: ExecuteNodeInput["artifacts"], artifactType: string, schema: z.ZodType<T>): T | null {
  for (const artifact of [...artifacts].reverse()) {
    if (artifact.artifactType !== artifactType) continue;
    const parsed = schema.safeParse(artifact.content);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function selectVisualProductionItems(plan: VisualProductionPlan) {
  const priority = plan.productionItems.filter((item) => item.priority === "P0" || item.priority === "P1");
  const selected = [...priority];
  for (const item of plan.productionItems) {
    if (selected.length >= 8) break;
    if (!selected.includes(item)) selected.push(item);
  }
  return selected.slice(0, 8);
}

function safeStorageSuffix(fileName: string) {
  return fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || randomUUID().slice(0, 8);
}

function imageSizeForAspectRatio(aspectRatio: VisualProductionPlan["productionItems"][number]["aspectRatio"]) {
  if (aspectRatio === "1:1") return "1024x1024" as const;
  if (aspectRatio === "9:16") return "1024x1536" as const;
  return "1536x1024" as const;
}

function nextArtifactRevision(artifacts: ExecuteNodeInput["artifacts"], title: string, artifactType: string) {
  const prior = [...artifacts].reverse().find((item) => item.title === title && item.artifactType === artifactType);
  return prior ? { version: prior.version + 1, supersedesArtifactId: prior.id } : { version: 1 };
}

async function generateForNode<T>(nodeInput: ExecuteNodeInput, request: StructuredInput<T>) {
  const pending: Record<"thinking" | "output", string> = { thinking: "", output: "" };
  let route: Pick<ModelStreamEvent, "provider" | "modelId"> | null = null;
  const flush = async (streamType: "thinking" | "output") => {
    const delta = pending[streamType];
    if (!delta || !route) return;
    pending[streamType] = "";
    await appendRunEvent({
      runId: nodeInput.runId,
      type: "MODEL_STREAM",
      nodeKey: nodeInput.node.id,
      nodeRunId: nodeInput.nodeRunId,
      payload: {
        streamType,
        delta,
        provider: route.provider,
        modelId: route.modelId,
        nodeName: nodeInput.node.name,
        role: nodeInput.node.nodeType === "manager" ? "pm" : "employee"
      }
    });
  };
  try {
    return await models.generateStructured({
      ...request,
      onStream: async (event) => {
        route = event;
        if (event.type === "status") {
          await flush("thinking");
          await flush("output");
          await appendRunEvent({
            runId: nodeInput.runId,
            type: "MODEL_STATUS",
            nodeKey: nodeInput.node.id,
            nodeRunId: nodeInput.nodeRunId,
            payload: { status: event.status, provider: event.provider, modelId: event.modelId, nodeName: nodeInput.node.name, role: nodeInput.node.nodeType === "manager" ? "pm" : "employee" }
          });
          return;
        }
        if (!event.delta) return;
        pending[event.type] += event.delta;
        if (pending[event.type].length >= 96 || pending[event.type].includes("\n")) await flush(event.type);
      }
    });
  } finally {
    await flush("thinking");
    await flush("output");
  }
}

async function createJsonArtifact(input: Parameters<typeof createArtifact>[0]) {
  const key = `${input.projectId}/${input.runId ?? "project"}/${input.nodeRunId ?? randomUUID()}-${input.artifactType}-v${input.version ?? 1}.json`;
  const bytes = new TextEncoder().encode(JSON.stringify(input.content, null, 2));
  await storage.put({ key, bytes, contentType: "application/json; charset=utf-8" });
  return createArtifact({ ...input, storageKey: key, mimeType: "application/json" });
}

async function executeFileReadIfRequested(
  input: ExecuteNodeInput,
  common: { projectId: string; runId: string; nodeRunId: string; runtimeMode: "real" }
) {
  if (!input.node.requiredCapabilities.includes("file_read") || !input.project.briefStorageKey) return undefined;
  await appendRunEvent({
    runId: input.runId,
    type: "CAPABILITY_STARTED",
    nodeKey: input.node.id,
    nodeRunId: input.nodeRunId,
    payload: { capability: "file_read", provider: "internal", storageKey: input.project.briefStorageKey }
  });
  const result = await capabilityRegistry.execute("file_read", common, { storageKey: input.project.briefStorageKey, text: input.project.brief });
  const artifact = await createJsonArtifact({
    projectId: input.project.id,
    runId: input.runId,
    nodeRunId: input.nodeRunId,
    title: `${input.project.name} · 项目文件读取结果`,
    artifactType: "file_read_evidence",
    content: { ...result.content, isMock: false },
    inputArtifactIds: input.context.artifactIds,
    createdByEmployeeId: input.node.assigneeEmployeeId,
    createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
  });
  await appendRunEvent({
    runId: input.runId,
    type: "CAPABILITY_COMPLETED",
    nodeKey: input.node.id,
    nodeRunId: input.nodeRunId,
    payload: { capability: "file_read", provider: "internal", artifactId: artifact.id, storageKey: input.project.briefStorageKey }
  });
  return { result, artifactId: artifact.id };
}

async function executeWebSearchIfRequested(
  input: ExecuteNodeInput,
  common: { projectId: string; runId: string; nodeRunId: string; runtimeMode: "real" }
) {
  if (!input.node.requiredCapabilities.includes("web_search")) return undefined;
  const channel = await resolveApiChannel("metaso", "web_search");
  if (!channel?.apiKey) throw new Error("联网搜索没有已启用且配置了 API Key 的秘塔渠道");
  const route: MetaSoSearchRoute = {
    channelId: channel.id,
    baseUrl: channel.baseUrl,
    apiKey: channel.apiKey,
    timeoutMs: numericConfig(channel.config.timeoutMs, 120_000)
  };
  const question = buildWebSearchQuestion(input);
  await appendRunEvent({
    runId: input.runId,
    type: "CAPABILITY_STARTED",
    nodeKey: input.node.id,
    nodeRunId: input.nodeRunId,
    payload: { capability: "web_search", provider: "metaso", channelId: channel.id }
  });
  const result = await capabilityRegistry.execute("web_search", { ...common, webSearchRoute: route }, { question, lang: "zh" });
  if (result.usage) {
    await recordModelUsage({
      runId: input.runId,
      nodeRunId: input.nodeRunId,
      provider: result.usage.provider,
      modelId: result.usage.modelId,
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      imagesGenerated: result.usage.imagesGenerated,
      latencyMs: result.usage.latencyMs
    });
  }
  const artifact = await createJsonArtifact({
    projectId: input.project.id,
    runId: input.runId,
    nodeRunId: input.nodeRunId,
    title: `${input.project.name} · 秘塔联网搜索证据`,
    artifactType: "web_search_evidence",
    content: sanitizeArtifactContentForPresentation({
      researchScope: input.node.customInstruction ?? input.node.defaultInstruction ?? input.node.description ?? input.node.name,
      ...result.content,
      isMock: false
    }, "web_search_evidence"),
    inputArtifactIds: input.context.artifactIds,
    createdByEmployeeId: input.node.assigneeEmployeeId,
    createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
  });
  await appendRunEvent({
    runId: input.runId,
    type: "CAPABILITY_COMPLETED",
    nodeKey: input.node.id,
    nodeRunId: input.nodeRunId,
    payload: {
      capability: "web_search",
      provider: "metaso",
      channelId: channel.id,
      artifactId: artifact.id,
      referenceCount: result.content.referenceCount
    }
  });
  return { result, artifactId: artifact.id };
}

function buildWebSearchQuestion(input: ExecuteNodeInput) {
  const instruction = input.node.customInstruction ?? input.node.defaultInstruction ?? input.node.description ?? input.node.name;
  const upstream = input.artifacts.slice(-5).map((artifact) => summarizeArtifactForResearch(artifact)).filter(Boolean).join("\n");
  return [
    `工作任务：${instruction}`,
    `项目：${input.project.name}`,
    `项目背景：${input.project.brief.slice(0, 12_000)}`,
    upstream ? `已确认的上游成果摘要：\n${upstream}` : "",
    "请检索公开网络信息，优先使用权威和近期来源；明确区分已核验事实与推断，并保留可追溯来源。"
  ].filter(Boolean).join("\n\n").slice(0, 30_000);
}

function summarizeArtifactForResearch(artifact: ExecuteNodeInput["artifacts"][number]) {
  const content = sanitizeArtifactContentForPresentation(artifact.content, artifact.artifactType);
  const summary = ["summary", "answer", "executiveSummary", "background", "objective", "decisionNeeded"]
    .map((key) => content[key])
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return summary ? `- ${artifact.title}：${summary.trim().slice(0, 1_200)}` : `- ${artifact.title}（${artifact.artifactType}）`;
}

async function executeGptCapabilitiesIfRequested(input: ExecuteNodeInput, common: { projectId: string; runId: string; nodeRunId: string; runtimeMode: "real" }, previousIds: string[]) {
  const keys = input.node.requiredCapabilities.filter(isGptCapabilityKey);
  if (!keys.length) return undefined;
  const files = await collectGptFiles(input);
  const prompt = buildGptPrompt(input);
  const results: Array<{ key: GptCapabilityKey; result: CapabilityResult }> = [];

  for (const key of keys) {
    const channel = await resolveApiChannel("gpt_fastapi", key);
    if (!channel?.apiKey) throw new Error(`${key} 没有已启用且配置了 Project Token 的 GPT-FastAPI 渠道`);
    const remoteAgentId = stringConfig(channel.config.agentId);
    const route: GptFastApiRoute = {
      channelId: channel.id,
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
      ...(remoteAgentId ? { agentId: remoteAgentId } : {}),
      taskMachine: workerId,
      taskName: key,
      timeoutMs: numericConfig(channel.config.timeoutMs, 240_000),
      imageTimeoutMs: numericConfig(channel.config.imageTimeoutMs, 720_000)
    };
    const agentKey = input.node.assigneeEmployeeVersionId ?? `node-${input.node.id}`;
    const scope = { channelId: channel.id, projectId: input.project.id, employeeVersionId: input.node.assigneeEmployeeVersionId ?? null, agentKey, capabilityKey: key };
    let session = await getGptCapabilitySession(scope);
    if (!session) {
      const created = await new GptFastApiClient(route).createSession({ title: `${input.project.name} · ${input.node.name} · ${key}` });
      session = await saveGptCapabilitySession({ ...scope, remoteSessionId: created.id });
    }

    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_STARTED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: key, provider: "gpt-fastapi", channelId: channel.id, sessionId: session.remoteSessionId } });
    const capabilityInput = key === "gpt_file_read"
      ? { prompt, title: `${input.project.name} · ${input.node.name}`, files }
      : key === "gpt_knowledge_retrieval"
        ? { prompt, title: `${input.project.name} · ${input.node.name}`, files }
        : key === "gpt_structured_output"
          ? { prompt, title: `${input.project.name} · ${input.node.name}`, instructions: input.employeeRolePrompt }
          : { prompt, title: `${input.project.name} · ${input.node.name}` };
    const result = await capabilityRegistry.execute(key, { ...common, gptRoute: route, gptSessionId: session.remoteSessionId }, capabilityInput);
    const providerThreadId = typeof result.content.providerThreadId === "string" ? result.content.providerThreadId : undefined;
    await saveGptCapabilitySession({ ...scope, remoteSessionId: session.remoteSessionId, ...(providerThreadId ? { providerThreadId } : {}) });
    if (result.usage) await recordModelUsage({ runId: input.runId, nodeRunId: input.nodeRunId, provider: result.usage.provider, modelId: result.usage.modelId, promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens, imagesGenerated: result.usage.imagesGenerated, latencyMs: result.usage.latencyMs });
    await appendRunEvent({ runId: input.runId, type: "CAPABILITY_COMPLETED", nodeKey: input.node.id, nodeRunId: input.nodeRunId, payload: { capability: key, provider: "gpt-fastapi", channelId: channel.id, sessionId: session.remoteSessionId, modelId: result.usage?.modelId, attachments: Array.isArray(result.content.attachments) ? result.content.attachments.length : 0 } });
    results.push({ key, result });
  }

  const last = results.at(-1)!;
  const image = [...results].reverse().find((item) => item.key === "gpt_image_generation" && item.result.storageKey);
  const combinedContent = results.length === 1
    ? last.result.content
    : { title: `${input.project.name} · ${input.node.name}`, summary: summaryFromResult(last.result), capabilityResults: Object.fromEntries(results.map((item) => [item.key, item.result.content])), mode: "gpt_fastapi" };
  if (image?.result.storageKey) {
    return createArtifact({
      projectId: input.project.id,
      runId: input.runId,
      nodeRunId: input.nodeRunId,
      title: String(image.result.content.title ?? `${input.project.name} · GPT 图像`),
      artifactType: "gpt_image",
      content: { ...combinedContent, storageKey: image.result.storageKey, isMock: false },
      storageKey: image.result.storageKey,
      mimeType: image.result.mimeType ?? "image/png",
      inputArtifactIds: previousIds,
      createdByEmployeeId: input.node.assigneeEmployeeId,
      createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
    });
  }
  return createJsonArtifact({
    projectId: input.project.id,
    runId: input.runId,
    nodeRunId: input.nodeRunId,
    title: String(combinedContent.title ?? `${input.project.name} · ${input.node.name}`),
    artifactType: results.length === 1 ? last.key : "gpt_capability_output",
    content: { ...combinedContent, isMock: false },
    inputArtifactIds: previousIds,
    createdByEmployeeId: input.node.assigneeEmployeeId,
    createdByEmployeeVersionId: input.node.assigneeEmployeeVersionId
  });
}

async function collectGptFiles(input: ExecuteNodeInput) {
  const files: Array<{ filename: string; mimeType: string; bytes: Uint8Array }> = [];
  let totalBytes = 0;
  const add = async (source: LocalObjectStorageAdapter, storageKey: string, filename: string, mimeType?: string | null) => {
    if (files.length >= 10 || files.some((item) => item.filename === filename)) return;
    const metadata = await source.metadata(storageKey);
    if (metadata.size > 25 * 1024 * 1024 || totalBytes + metadata.size > 80 * 1024 * 1024) return;
    const value = await source.get(storageKey);
    files.push({ filename: safeFilename(filename), mimeType: mimeType ?? value.contentType ?? "application/octet-stream", bytes: value.bytes });
    totalBytes += value.bytes.byteLength;
  };
  if (input.project.briefStorageKey) {
    try { await add(uploadStorage, input.project.briefStorageKey, `project-brief-${input.project.briefStorageKey.split("/").at(-1) ?? "file"}`); }
    catch { /* The text brief is still included in the prompt. */ }
  }
  for (const artifact of [...input.artifacts].reverse()) {
    if (!artifact.storageKey) continue;
    try { await add(storage, artifact.storageKey, `${artifact.title}.${extensionForMime(artifact.mimeType)}`, artifact.mimeType); }
    catch { /* Missing historical objects do not block other usable files. */ }
  }
  return files;
}

function buildGptPrompt(input: ExecuteNodeInput) {
  const instruction = input.node.customInstruction ?? input.node.defaultInstruction ?? input.node.description ?? `完成“${input.node.name}”任务。`;
  const payload = {
    instruction,
    project: { name: input.project.name, brief: input.project.brief, understanding: input.project.understanding },
    humanFeedback: input.context.humanFeedback || undefined,
    upstreamArtifacts: input.artifacts.slice(-10).map((item) => ({ title: item.title, artifactType: item.artifactType, content: item.content }))
  };
  const serialized = JSON.stringify(payload);
  return serialized.length <= 95_000 ? serialized : `${serialized.slice(0, 94_000)}\n[上下文因接口长度限制已截断]`;
}

function isGptCapabilityKey(value: string): value is GptCapabilityKey {
  return gptCapabilityKeys.has(value);
}

function summaryFromResult(result: CapabilityResult) {
  for (const key of ["summary", "answer", "extractedText"] as const) {
    if (typeof result.content[key] === "string" && result.content[key].trim()) return result.content[key];
  }
  return "GPT 能力执行完成。";
}

function safeFilename(value: string) {
  return [...value]
    .map((character) => character.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(character) ? "-" : character)
    .join("")
    .slice(0, 220) || "file";
}

function extensionForMime(value?: string | null) {
  if (value?.includes("pdf")) return "pdf";
  if (value?.includes("json")) return "json";
  if (value?.includes("png")) return "png";
  if (value?.includes("jpeg")) return "jpg";
  if (value?.includes("webp")) return "webp";
  return "bin";
}

function numericConfig(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringConfig(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizePmTaskPlan(plan: z.infer<typeof pmTaskPlanSchema>, definition: ExecuteNodeInput["definition"], team: ExecuteNodeInput["team"]) {
  const enabledNodes = definition.nodes.filter((node) => node.enabled);
  const generatedByNode = new Map(plan.tasks.map((task) => [task.nodeId, task]));
  return {
    ...plan,
    tasks: enabledNodes.map((node) => {
      const generated = generatedByNode.get(node.id);
      const employee = node.assigneeEmployeeId ? team.find((item) => item.id === node.assigneeEmployeeId) : undefined;
      return {
        nodeId: node.id,
        title: generated?.title || node.name,
        objective: generated?.objective || node.customInstruction || node.defaultInstruction || node.description || `完成“${node.name}”。`,
        assignee: employee?.name || (node.nodeType === "human_confirmation" ? "项目负责人" : generated?.assignee || "待指派"),
        dependencies: definition.edges.filter((edge) => edge.targetNodeId === node.id).map((edge) => edge.sourceNodeId),
        acceptanceCriteria: generated?.acceptanceCriteria?.length ? generated.acceptanceCriteria : defaultAcceptanceCriteria(node),
        requiresHumanApproval: node.nodeType === "human_confirmation" || node.requiresHumanConfirmation
      };
    })
  };
}

function buildDeterministicPmTaskPlan(
  bundle: NonNullable<Awaited<ReturnType<typeof getRunDefinition>>>,
  team: Awaited<ReturnType<typeof listEmployees>>
): z.infer<typeof pmTaskPlanSchema> {
  const understanding = projectUnderstandingSchema.parse(bundle.project.understanding);
  const employeeById = new Map(team.map((employee) => [employee.id, employee]));
  const enabledNodes = topologicalSort(bundle.definition).flatMap((nodeId) => {
    const node = bundle.definition.nodes.find((candidate) => candidate.id === nodeId && candidate.enabled);
    return node ? [node] : [];
  });
  return pmTaskPlanSchema.parse({
    projectUnderstanding: understanding,
    projectTask: {
      title: `${bundle.project.name} · 完整项目 Task`,
      objective: bundle.project.brief,
      acceptanceCriteria: [
        "所有启用的工作环节均有真实成果或明确的人类决策记录",
        "所有子 Task 均通过 PM 或人类验收",
        "最终交付物可追溯到上游成果、执行员工与模型调用"
      ]
    },
    specialRequirements: readStringArray(understanding.constraints),
    tasks: enabledNodes.map((node) => ({
      nodeId: node.id,
      title: node.name,
      objective: node.customInstruction ?? node.defaultInstruction ?? node.description ?? `完成“${node.name}”。`,
      assignee: node.assigneeEmployeeId
        ? employeeById.get(node.assigneeEmployeeId)?.name ?? "待指派"
        : node.nodeType === "human_confirmation" ? "项目负责人" : "待指派",
      dependencies: bundle.definition.edges.filter((edge) => edge.targetNodeId === node.id).map((edge) => edge.sourceNodeId),
      acceptanceCriteria: defaultAcceptanceCriteria(node),
      requiresHumanApproval: node.nodeType === "human_confirmation" || node.requiresHumanConfirmation
    }))
  });
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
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

function findImagePrompt(value: unknown): string {
  if (!isRecord(value)) return "";
  if (typeof value.imagePrompt === "string" && value.imagePrompt.trim().length >= 20) return value.imagePrompt.trim();
  for (const child of Object.values(value)) {
    const nested = findImagePrompt(child);
    if (nested) return nested;
  }
  return "";
}

function modelPolicyFor(node: WorkflowNodeDefinition): LogicalModelPolicy {
  if (node.requiredCapabilities.includes("image_generation")) return "image_default";
  if (node.nodeType === "manager") return "manager_frontier";
  return "planner_frontier";
}

async function resolveWorkflowImageRoute(input: ExecuteNodeInput): Promise<ModelRoute | undefined> {
  const imageNode = input.definition.nodes.find((node) => node.enabled && node.metadata.visualSetProduction === true)
    ?? input.definition.nodes.find((node) => node.enabled && node.requiredCapabilities.includes("image_generation"));
  if (!imageNode?.assigneeEmployeeVersionId) return resolveImageModelRoute();
  const runtime = await getEmployeeVersionRuntimeConfig(imageNode.assigneeEmployeeVersionId);
  if (!runtime) return resolveImageModelRoute();
  return resolveImageModelRoute(toModelRoute(runtime.policy.provider, runtime.policy.modelId, runtime.policy.config, runtime.channel));
}

async function resolveImageModelRoute(employeeRoute?: ModelRoute) : Promise<ModelRoute | undefined> {
  const configuredChannelId = typeof employeeRoute?.config?.imageChannelId === "string" ? employeeRoute.config.imageChannelId : "";
  const configuredModelId = typeof employeeRoute?.config?.imageModelId === "string" ? employeeRoute.config.imageModelId.trim() : "";
  const configuredChannel = configuredChannelId ? await getApiChannelRuntime(configuredChannelId) : undefined;
  const imageChannel = configuredChannel?.enabled && configuredChannel.platform === "openai" && configuredChannel.capabilities.includes("image")
    ? configuredChannel
    : await resolveApiChannel("openai", "image");
  if (!imageChannel) return undefined;
  const imageModels = isRecord(imageChannel.config.models) ? imageChannel.config.models : {};
  const imageModelId = configuredChannel?.id === imageChannel.id && configuredModelId
    ? configuredModelId
    : typeof imageModels.image === "string" && imageModels.image.trim() ? imageModels.image.trim() : imageChannel.defaultModel ?? process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini";
  return { provider: "openai", modelId: imageModelId, config: { ...imageChannel.config, baseUrl: imageChannel.baseUrl, apiKey: imageChannel.apiKey, channelId: imageChannel.id } };
}
function toModelRoute(provider: string, modelId: string, config: Record<string, unknown>, channel?: { id: string; baseUrl: string; apiKey: string | null; config: Record<string, unknown> }) : ModelRoute {
  if (!["openai", "anthropic", "ollama"].includes(provider)) throw new Error(`不支持的模型渠道：${provider}`);
  return { provider: provider as ModelProvider, modelId, config: { ...(channel?.config ?? {}), ...config, ...(channel ? { channelId: channel.id, baseUrl: channel.baseUrl, apiKey: channel.apiKey } : {}) } };
}
function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Error && error.name === "TimeoutError" || /aborted due to timeout|timed?\s*out/i.test(message)) {
    return "模型在当前请求时限内未完成本批次，系统已保留上游成果和检查点，可从失败位置继续。";
  }
  return message;
}
function delay(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)); }
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { stopping = true; });
void main();
