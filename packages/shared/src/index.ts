import type { ProjectUnderstanding, WorkflowDefinition } from "@agenthub/agent-os";

const privateArtifactKeys = new Set([
  "apikey", "approval", "artifactids", "attachedfile", "balance", "channelid", "context", "externalresearch", "generationbatches", "inputartifactids", "inputs", "inputsnapshot",
  "ismock", "mode", "modelid", "outputsnapshot", "promptsnapshot", "provider", "providerthreadid",
  "parseddocumenttext", "previous", "rawresponse", "resultid", "sessionid", "storagekey", "systemprompt", "taskprompt", "upstreamartifacts", "upstreamcontext", "usage"
]);

/** Removes runtime transport details before an Artifact crosses the human-facing API boundary. */
export function sanitizeArtifactContentForPresentation(content: Record<string, unknown>, artifactType = "") {
  const cleaned = sanitizeArtifactValue(content, { artifactType, root: true });
  return isPlainRecord(cleaned) ? cleaned : {};
}

function sanitizeArtifactValue(value: unknown, context: { artifactType: string; root: boolean }): unknown {
  if (typeof value === "string") return cleanPresentationText(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeArtifactValue(item, { ...context, root: false })).filter((item) => item !== "");
  if (!isPlainRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const normalizedKey = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
    if (privateArtifactKeys.has(normalizedKey)) return [];
    if (context.root && context.artifactType === "web_search_evidence" && normalizedKey === "query") return [];
    const cleaned = sanitizeArtifactValue(item, { ...context, root: false });
    return cleaned === "" || cleaned === undefined || cleaned === null ? [] : [[key, cleaned]];
  }));
}

function cleanPresentationText(value: string) {
  const upstreamMarker = value.search(/(?:^|\n)\s*上游上下文\s*[:：]\s*[\[{]/u);
  const withoutUpstream = upstreamMarker >= 0 ? value.slice(0, upstreamMarker) : value;
  if (/^\s*[\[{][\s\S]*"(?:isMock|modelId|provider)"\s*:/u.test(withoutUpstream)) return "";
  return withoutUpstream
    .replace(/\n+\s*(?:如果你需要|如需我(?:继续|进一步)?)[\s\S]{0,260}$/u, "")
    .replace(/\n?\[上下文因接口长度限制已截断\]\s*$/u, "")
    .trim();
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const IDS = {
  user: "10000000-0000-4000-8000-000000000001",
  manager: "20000000-0000-4000-8000-000000000001",
  pmOrchestrator: "20000000-0000-4000-8000-000000000001",
  pmCreative: "20000000-0000-4000-8000-000000000007",
  pmDelivery: "20000000-0000-4000-8000-000000000008",
  researcher: "20000000-0000-4000-8000-000000000002",
  analyst: "20000000-0000-4000-8000-000000000003",
  planner: "20000000-0000-4000-8000-000000000004",
  designer: "20000000-0000-4000-8000-000000000005",
  purchaser: "20000000-0000-4000-8000-000000000006",
  projectAnalyst: "20000000-0000-4000-8000-000000000013",
  visualDirector: "20000000-0000-4000-8000-000000000020",
  officeProducer: "20000000-0000-4000-8000-000000000022",
  managerVersion: "21000000-0000-4000-8000-000000000001",
  pmOrchestratorVersion: "21000000-0000-4000-8000-000000000001",
  pmCreativeVersion: "21000000-0000-4000-8000-000000000007",
  pmDeliveryVersion: "21000000-0000-4000-8000-000000000008",
  researcherVersion: "21000000-0000-4000-8000-000000000002",
  analystVersion: "21000000-0000-4000-8000-000000000003",
  plannerVersion: "21000000-0000-4000-8000-000000000004",
  designerVersion: "21000000-0000-4000-8000-000000000005",
  purchaserVersion: "21000000-0000-4000-8000-000000000006",
  projectAnalystVersion: "21000000-0000-4000-8000-000000000013",
  visualDirectorVersion: "21000000-0000-4000-8000-000000000020",
  officeProducerVersion: "21000000-0000-4000-8000-000000000022",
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

export type ProjectManagerAssignment = {
  id: string;
  versionId: string;
  name: string;
  role?: string;
};

export type EmployeeSoloAssignment = {
  id: string;
  versionId: string;
  name: string;
  role: string;
  defaultTask: string;
  outputRequirements?: string;
  capabilityKeys: string[];
};

export function isEmployeeSoloWorkflow(definition: Pick<WorkflowDefinition, "metadata">) {
  return definition.metadata?.mode === "employee_solo";
}

export function createEmployeeSoloWorkflow(
  id: string,
  employee: EmployeeSoloAssignment,
  instruction: string,
  capabilityKeys: string[]
): WorkflowDefinition {
  const outputArtifactType = capabilityKeys.some((key) => key === "image_generation" || key === "gpt_image_generation") ? "image" : "structured_data";
  return {
    schemaVersion: 1,
    id,
    name: `${employee.name} · 单员工试运行`,
    version: 1,
    settings: { executionMode: "sequential", maxNodeAttempts: 2 },
    nodes: [
      {
        id: "solo-task",
        nodeType: "agent_task",
        name: employee.defaultTask || `${employee.name}任务`,
        description: `由${employee.name}独立完成本次任务并沉淀真实成果。`,
        assigneeEmployeeId: employee.id,
        assigneeEmployeeVersionId: employee.versionId,
        defaultInstruction: instruction,
        customInstruction: instruction,
        inputBindings: [],
        requiredCapabilities: capabilityKeys,
        requiresHumanConfirmation: false,
        optional: false,
        enabled: true,
        position: { x: 260, y: 230 },
        retryPolicy: { maxAttempts: 2, backoffMs: 1_000 },
        metadata: {
          soloEmployee: true,
          inputArtifactType: "any",
          outputArtifactType,
          outputRequirements: employee.outputRequirements ?? ""
        }
      },
      {
        id: "deliverable",
        nodeType: "deliverable",
        name: "交付结果",
        description: "归档本次单员工任务的真实产出与调用记录。",
        assigneeEmployeeId: employee.id,
        assigneeEmployeeVersionId: employee.versionId,
        defaultInstruction: "汇总并归档上游员工的真实成果。",
        inputBindings: [],
        requiredCapabilities: [],
        requiresHumanConfirmation: false,
        optional: false,
        enabled: true,
        position: { x: 720, y: 230 },
        retryPolicy: { maxAttempts: 1, backoffMs: 0 },
        metadata: { inputArtifactType: outputArtifactType, outputArtifactType: "deliverable", soloDelivery: true }
      }
    ],
    edges: [{
      id: "edge-solo-task-deliverable",
      sourceNodeId: "solo-task",
      targetNodeId: "deliverable",
      mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }],
      metadata: { handoff: true }
    }],
    metadata: {
      mode: "employee_solo",
      soloEmployeeId: employee.id,
      soloEmployeeVersionId: employee.versionId,
      soloEmployeeName: employee.name,
      organizationModel: "single_employee"
    }
  };
}

export function recommendedUnderstanding(brief: string, pmName = "统筹型 PM"): ProjectUnderstanding {
  return {
    projectType: "活动整合营销全案",
    background: brief.trim().slice(0, 600),
    objectives: ["形成不少于 8,800 字的完整活动策略与执行全案", "生产支撑提案所需的主要视觉资产", "将策划文案与视觉成果组装为可在线查看和下载的 PPTX"],
    targetAudience: ["客户决策者", "活动目标参与者", "项目执行与供应商团队", "传播受众"],
    deliverables: ["完整方案文案包", "视觉生产清单与 Visual Guideline", "主要场景和物料视觉图", "最终活动策划 PPTX"],
    constraints: ["策略是核心，视觉必须由已确认策略推导", "主要视觉资产必须命名并可追溯", "关键策略节点由人确认", "Office 节点不得擅自改变策略结论"],
    recommendedEmployees: [pmName, "客户分析师", "项目分析师", "策划师 A", "视觉监制", "平面设计师", "Office 制作员"],
    recommendedWorkflow: ["PM 理解 Brief", "客户分析", "项目分析", "完整策略策划", "策略审稿会", "视觉需求拆解与统筹", "整组视觉生产", "Office PPT 制作", "正式交付"]
  };
}

export function createRecommendedWorkflow(id: string, projectManager: ProjectManagerAssignment = {
  id: IDS.pmOrchestrator,
  versionId: IDS.pmOrchestratorVersion,
  name: "统筹型 PM",
  role: "Project Manager"
}): WorkflowDefinition {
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
    description: `完成${name}并把结构化成果交给下一工作环节`,
    ...(employee ? { assigneeEmployeeId: employee.id, assigneeEmployeeVersionId: employee.versionId } : {}),
    defaultInstruction: `请基于显式输入完成“${name}”，输出清晰、可执行、可追溯的成果。`,
    inputBindings: [],
    requiredCapabilities: nodeType === "agent_task" || nodeType === "manager" ? ["structured_output"] : [],
    requiresHumanConfirmation: nodeType === "human_confirmation",
    optional: false,
    enabled: true,
    position,
    retryPolicy: { maxAttempts: 2, backoffMs: 1_000 },
    metadata: {},
    ...extras
  });
  const nodes: WorkflowDefinition["nodes"] = [
    node("brief", "manager", "项目 PM", { x: 680, y: 10 }, { id: projectManager.id, versionId: projectManager.versionId }, {
      description: `${projectManager.name}负责理解 Brief、组建项目组、接收汇报并推动关键决策。`,
      metadata: {
        systemLayer: "project_manager",
        projectManagerName: projectManager.name,
        projectManagerRole: projectManager.role ?? "Project Manager",
        pmStatus: "waiting",
        pmStatusText: "等待策划师 A 递送「完整活动方案文案包」"
      }
    }),
    node("client-intelligence", "agent_task", "客户分析", { x: 0, y: 270 }, { id: IDS.analyst, versionId: IDS.analystVersion }, {
      description: "建立可复用的客户情报包，区分已验证事实、合理推断与信息缺失。",
      requiredCapabilities: ["web_search", "file_read", "structured_output"],
      metadata: { outputArtifactType: "structured_data", assignmentKind: "client_intelligence" }
    }),
    node("project-insight", "agent_task", "项目分析", { x: 280, y: 270 }, { id: IDS.projectAnalyst, versionId: IDS.projectAnalystVersion }, {
      description: "把 Brief、客户资料与约束转化为策划团队可以直接使用的项目洞察。",
      requiredCapabilities: ["file_read", "structured_output"],
      metadata: { inputArtifactType: "structured_data", outputArtifactType: "structured_data", assignmentKind: "project_insight" }
    }),
    node("planning", "agent_task", "策略策划", { x: 560, y: 270 }, { id: IDS.planner, versionId: IDS.plannerVersion }, {
      description: "产出不少于 8,800 字的完整活动方案文案包，策略是后续视觉与 PPT 的唯一核心依据。",
      defaultInstruction: "基于客户分析和项目分析撰写完整活动整合营销策划案。正文必须覆盖项目理解、洞察与策略推导、Big Idea 与主题口号、活动架构、内容与流程、用户旅程、空间与互动设计、传播、执行、预算逻辑、风险与 KPI；十个核心章节合计不少于 8,800 个中文字符。另附至少 8 项视觉生产 Brief 和至少 18 页 PPT 大纲。不得用短摘要代替正文。",
      requiredCapabilities: ["file_read", "structured_output"],
      metadata: { reportsToPm: true, pmDecisionTargetNodeId: "review-meeting", reportProtocol: true, inputArtifactType: "structured_data", outputArtifactType: "structured_data", campaignProposal: true, minimumCoreCopyCharacters: 8800 }
    }),
    node("review-meeting", "human_confirmation", "审稿会", { x: 840, y: 270 }, undefined, {
      description: "由人类与 PM 查看策划成果，选择通过、补充意见、退回修改或由 PM 决定。",
      reviewNodeId: "planning",
      retryPolicy: { maxAttempts: 1, backoffMs: 0 },
      metadata: { reviewMeeting: true, inputArtifactType: "structured_data", outputArtifactType: "decision" }
    }),
    node("visual-brief", "agent_task", "视觉需求拆解与统筹", { x: 1120, y: 270 }, { id: IDS.visualDirector, versionId: IDS.visualDirectorVersion }, {
      description: "把已确认的完整策划案翻译成视觉生产清单，并统一色彩、材质、灯光、镜头、人物与品牌表达。",
      defaultInstruction: "只根据已确认的策略策划案生成《视觉生产清单》和 Visual Guideline，不重写策略。至少拆分 8 项命名明确的设计任务，必须包含：活动 KV、主舞台主视觉/舞台效果、入口或门头、签到区、核心互动或打卡点、胸卡/工作证与导视物料、传播海报、PPT 信息图。若方案不含舞台，可用同等级核心空间替代。每项必须针对下游实际图片模型填写 Visual DNA、Output Type、Subject、Environment、Composition、Camera、Spatial Structure、Material、Lighting、Color、Action、Emotion、Style、Constraints 十四个字段，并包含用途、优先级、比例、必须表现内容和英文安全文件名。实景画面固定少人物、非特写、低密度、真实尺度、可搭建，不得浮夸堆叠。",
      requiredCapabilities: ["file_read", "structured_output"],
      metadata: { reportsToPm: true, pmDecisionTargetNodeId: "visual-production", reportProtocol: true, inputArtifactType: "decision", outputArtifactType: "structured_data", visualProductionPlanning: true }
    }),
    node("visual-production", "agent_task", "整组视觉生产", { x: 1400, y: 270 }, { id: IDS.designer, versionId: IDS.designerVersion }, {
      description: "严格依据视觉生产清单和统一 Visual Guideline 生成一组命名清楚、可供 PPT 使用的主要视觉资产。",
      defaultInstruction: "执行上游视觉生产清单，优先完成全部 P0 和 P1 资产。至少生成 6 张主要视觉图，必须覆盖 KV、核心空间（含舞台时必须有主舞台）、入口/签到、互动/打卡、胸卡或导视物料与传播/PPT 配图；所有图片沿用同一视觉规范，不得只交付 Prompt。",
      requiredCapabilities: ["image_generation", "file_read"],
      metadata: { reportsToPm: true, pmDecisionTargetNodeId: "office-production", reportProtocol: true, inputArtifactType: "structured_data", outputArtifactType: "image", visualSetProduction: true, minimumVisualAssets: 6 }
    }),
    node("office-production", "agent_task", "Office PPT 制作", { x: 1680, y: 270 }, { id: IDS.officeProducer, versionId: IDS.officeProducerVersion }, {
      description: "把完整策略方案、视觉清单和全部图片组装为客户可阅读的活动策划 PPTX，不删减策略结论。",
      defaultInstruction: "读取全部上游成果，以完整策略策划案为叙事主体，以视觉资产为配图，制作可下载的 16:9 PPTX。必须包含封面、项目理解、策略推导、Big Idea、活动架构、体验与空间、流程、传播、执行与风险、KPI、视觉方案和收尾页；来源和版本必须可追溯。",
      requiredCapabilities: ["file_read", "structured_output"],
      metadata: { reportsToPm: true, pmDecisionTargetNodeId: "deliverable", reportProtocol: true, inputArtifactType: "image", outputArtifactType: "document", officeProduction: true, outputFormat: "pptx" }
    }),
    node("deliverable", "deliverable", "正式交付", { x: 1960, y: 270 }, { id: projectManager.id, versionId: projectManager.versionId }, {
      metadata: { inputArtifactType: "document", outputArtifactType: "deliverable", primaryDeliverable: "campaign_proposal_pptx" }
    })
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
    name: "活动全案策划与视觉提案工作流",
    version: 1,
    settings: { executionMode: "sequential", maxNodeAttempts: 2 },
    nodes,
    edges,
    metadata: {
      template: "ai-project-team",
      recommendedBy: "PM",
      projectManagerEmployeeId: projectManager.id,
      projectManagerEmployeeVersionId: projectManager.versionId,
      projectManagerName: projectManager.name,
      organizationModel: "pm_orchestrated"
    }
  };
}

export function upgradeWorkflowToProjectManager(definition: WorkflowDefinition, projectManager?: ProjectManagerAssignment): { definition: WorkflowDefinition; changed: boolean } {
  const managerNodes = definition.nodes.filter((node) => node.nodeType === "manager");
  const primary = managerNodes[0];
  if (!primary) return { definition, changed: false };
  const removedIds = new Set(managerNodes.slice(1).map((node) => node.id));
  const reportSources = new Map<string, string | undefined>();
  const bridgedEdges: WorkflowDefinition["edges"] = [];
  for (const removed of managerNodes.slice(1)) {
    const incoming = definition.edges.filter((edge) => edge.targetNodeId === removed.id && !removedIds.has(edge.sourceNodeId));
    const outgoing = definition.edges.filter((edge) => edge.sourceNodeId === removed.id && !removedIds.has(edge.targetNodeId));
    for (const source of incoming) {
      reportSources.set(source.sourceNodeId, outgoing[0]?.targetNodeId);
      for (const target of outgoing) {
        if (source.sourceNodeId === target.targetNodeId) continue;
        bridgedEdges.push({
          id: `edge-${source.sourceNodeId}-${target.targetNodeId}`,
          sourceNodeId: source.sourceNodeId,
          targetNodeId: target.targetNodeId,
          mappings: source.mappings.length ? source.mappings : target.mappings,
          metadata: { handoff: true, bridgedByPmUpgrade: removed.id }
        });
      }
    }
  }
  const keptEdges = definition.edges.filter((edge) => !removedIds.has(edge.sourceNodeId) && !removedIds.has(edge.targetNodeId));
  const edgePairs = new Set(keptEdges.map((edge) => `${edge.sourceNodeId}->${edge.targetNodeId}`));
  const uniqueBridges = bridgedEdges.filter((edge) => {
    const key = `${edge.sourceNodeId}->${edge.targetNodeId}`;
    if (edgePairs.has(key)) return false;
    edgePairs.add(key);
    return true;
  });
  const workers = definition.nodes.filter((node) => node.id !== primary.id && !removedIds.has(node.id));
  const pmName = projectManager?.name ?? stringValue(primary.metadata?.projectManagerName) ?? "统筹型 PM";
  const nextNodes: WorkflowDefinition["nodes"] = [
    {
      ...primary,
      name: "项目 PM",
      description: `${pmName}负责理解 Brief、组建项目组、接收汇报并推动关键决策。`,
      ...(projectManager ? { assigneeEmployeeId: projectManager.id, assigneeEmployeeVersionId: projectManager.versionId } : {}),
      position: { x: Math.max(280, ((workers.length - 1) * 280) / 2), y: 10 },
      metadata: {
        ...(primary.metadata ?? {}),
        systemLayer: "project_manager",
        projectManagerName: pmName,
        projectManagerRole: projectManager?.role ?? stringValue(primary.metadata?.projectManagerRole) ?? "Project Manager",
        pmStatus: stringValue(primary.metadata?.pmStatus) ?? "waiting",
        pmStatusText: stringValue(primary.metadata?.pmStatusText) ?? "等待项目团队递交下一项阶段成果"
      }
    },
    ...workers.map((node, index) => {
      const reportTarget = reportSources.get(node.id);
      const legacyReview = node.nodeType === "human_confirmation" && /人工确认|人工审核/.test(node.name);
      return {
        ...node,
        name: legacyReview ? "审稿会" : replaceManagerLanguage(node.name),
        description: legacyReview ? "由 PM 与项目负责人共同审阅阶段成果，确认修改、通过或继续执行。" : node.description ? replaceManagerLanguage(node.description) : node.description,
        defaultInstruction: node.defaultInstruction ? replaceManagerLanguage(node.defaultInstruction) : node.defaultInstruction,
        customInstruction: node.customInstruction ? replaceManagerLanguage(node.customInstruction) : node.customInstruction,
        position: { x: index * 280, y: 270 },
        metadata: reportSources.has(node.id) ? { ...(node.metadata ?? {}), reportsToPm: true, pmDecisionTargetNodeId: reportTarget, reportProtocol: true } : node.metadata
      };
    })
  ];
  const next = {
    ...definition,
    name: replaceManagerLanguage(definition.name),
    nodes: nextNodes,
    edges: [...keptEdges, ...uniqueBridges],
    metadata: {
      ...(definition.metadata ?? {}),
      recommendedBy: "PM",
      organizationModel: "pm_orchestrated",
      projectManagerEmployeeId: projectManager?.id ?? primary.assigneeEmployeeId,
      projectManagerEmployeeVersionId: projectManager?.versionId ?? primary.assigneeEmployeeVersionId,
      projectManagerName: pmName,
      pmStructureVersion: 1
    }
  } satisfies WorkflowDefinition;
  const pmAssignmentChanged = Boolean(projectManager && (primary.assigneeEmployeeId !== projectManager.id || primary.assigneeEmployeeVersionId !== projectManager.versionId || stringValue(definition.metadata?.projectManagerName) !== projectManager.name));
  const hasLegacyManagerLanguage = definition.nodes.some((node) => /Manager 中枢|Manager 汇报/i.test(`${node.name} ${node.description ?? ""}`)) || definition.metadata?.recommendedBy === "Manager";
  const hasLegacyReviewLanguage = definition.nodes.some((node) => node.nodeType === "human_confirmation" && /人工确认|人工审核/.test(node.name));
  return { definition: next, changed: managerNodes.length > 1 || primary.metadata?.systemLayer !== "project_manager" || hasLegacyManagerLanguage || hasLegacyReviewLanguage || pmAssignmentChanged };
}

function replaceManagerLanguage(value: string) {
  return value.replace(/Manager 中枢/gi, "PM").replace(/Manager/gi, "PM");
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export const runtimeMode = (): "real" => "real";
