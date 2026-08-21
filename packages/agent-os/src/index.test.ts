import { describe, expect, it } from "vitest";
import { applyGraphPatch, artifactLineage, buildContextPackage, buildDeliveryManifest, campaignProposalSchema, canonicalWorkflowHash, mapEdgeOutput, preflightWorkflow, readPointer, topologicalSort, validateWorkflow, visualProductionPlanSchema, type Artifact, type WorkflowDefinition } from "./index";

const workflow: WorkflowDefinition = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  name: "测试流程",
  version: 1,
  settings: { executionMode: "sequential", maxNodeAttempts: 2 },
  metadata: {},
  nodes: [
    { id: "brief", nodeType: "manager", name: "Brief", inputBindings: [], requiredCapabilities: [], requiresHumanConfirmation: false, optional: false, enabled: true, position: { x: 0, y: 0 }, retryPolicy: { maxAttempts: 2, backoffMs: 1 }, metadata: {} },
    { id: "plan", nodeType: "agent_task", name: "策划", inputBindings: [], requiredCapabilities: ["structured_output"], requiresHumanConfirmation: false, optional: false, enabled: true, position: { x: 250, y: 0 }, retryPolicy: { maxAttempts: 2, backoffMs: 1 }, metadata: {} },
    { id: "human", nodeType: "human_confirmation", name: "确认", reviewNodeId: "plan", inputBindings: [], requiredCapabilities: [], requiresHumanConfirmation: true, optional: false, enabled: true, position: { x: 500, y: 0 }, retryPolicy: { maxAttempts: 1, backoffMs: 0 }, metadata: {} }
  ],
  edges: [
    { id: "e1", sourceNodeId: "brief", targetNodeId: "plan", mappings: [{ sourcePath: "/content/brief", targetPath: "/brief", required: true }], metadata: {} },
    { id: "e2", sourceNodeId: "plan", targetNodeId: "human", mappings: [{ sourcePath: "/content", targetPath: "/review", required: true }], metadata: {} }
  ]
};

const closedWorkflow: WorkflowDefinition = {
  ...workflow,
  nodes: [
    ...workflow.nodes,
    { id: "deliverable", nodeType: "deliverable", name: "正式交付", inputBindings: [], requiredCapabilities: [], requiresHumanConfirmation: false, optional: false, enabled: true, position: { x: 750, y: 0 }, retryPolicy: { maxAttempts: 1, backoffMs: 0 }, metadata: {} }
  ],
  edges: [
    ...workflow.edges,
    { id: "e3", sourceNodeId: "human", targetNodeId: "deliverable", mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} }
  ]
};

describe("workflow domain", () => {
  it("passes preflight for a connected workflow with a final deliverable", () => {
    const result = preflightWorkflow(closedWorkflow);
    expect(result.executable).toBe(true);
    expect(result.summary.errors).toBe(0);
    expect(result.order).toEqual(["brief", "plan", "human", "deliverable"]);
  });

  it("blocks a workflow without a final deliverable", () => {
    const result = preflightWorkflow(workflow);
    expect(result.executable).toBe(false);
    expect(result.issues.some((issue) => issue.code === "NO_DELIVERABLE")).toBe(true);
  });

  it("blocks cycles and identifies their nodes and edges", () => {
    const cyclic = { ...closedWorkflow, edges: [...closedWorkflow.edges, { id: "cycle", sourceNodeId: "deliverable", targetNodeId: "brief", mappings: [{ sourcePath: "/content", targetPath: "/again", required: true }], metadata: {} }] };
    const result = preflightWorkflow(cyclic);
    const issue = result.issues.find((item) => item.code === "CYCLE");
    expect(result.executable).toBe(false);
    expect(issue?.nodeIds).toContain("brief");
    expect(issue?.edgeIds).toContain("cycle");
  });

  it("blocks dead-end branches that cannot reach the deliverable", () => {
    const deadEnd: WorkflowDefinition = {
      ...closedWorkflow,
      nodes: [...closedWorkflow.nodes, { ...closedWorkflow.nodes[1]!, id: "orphan-output", name: "断头成果", position: { x: 500, y: 200 } }],
      edges: [...closedWorkflow.edges, { id: "dead", sourceNodeId: "brief", targetNodeId: "orphan-output", mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} }]
    };
    const result = preflightWorkflow(deadEnd);
    expect(result.issues.some((issue) => issue.code === "DEAD_END" && issue.nodeIds.includes("orphan-output"))).toBe(true);
  });

  it("blocks explicit upstream and downstream artifact contract mismatches", () => {
    const incompatible: WorkflowDefinition = {
      ...closedWorkflow,
      nodes: closedWorkflow.nodes.map((node) => node.id === "plan" ? { ...node, metadata: { outputArtifactType: "image" } } : node.id === "human" ? { ...node, metadata: { inputArtifactType: "text" } } : node)
    };
    const result = preflightWorkflow(incompatible);
    expect(result.issues.some((issue) => issue.code === "DATA_CONTRACT_MISMATCH" && issue.edgeIds.includes("e2"))).toBe(true);
  });

  it("blocks employees that do not provide the required capabilities", () => {
    const assigned: WorkflowDefinition = {
      ...closedWorkflow,
      nodes: closedWorkflow.nodes.map((node) => node.id === "plan" ? { ...node, assigneeEmployeeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", assigneeEmployeeVersionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" } : node)
    };
    const result = preflightWorkflow(assigned, { employees: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", versionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "active", capabilityKeys: [] }] });
    expect(result.issues.some((issue) => issue.code === "CAPABILITY_MISSING" && issue.nodeIds.includes("plan"))).toBe(true);
  });

  it("validates and sorts the same definition used by the canvas", () => {
    expect(validateWorkflow(workflow)).toEqual({ valid: true, order: ["brief", "plan", "human"] });
    expect(topologicalSort(workflow)).toEqual(["brief", "plan", "human"]);
  });

  it("rejects cycles", () => {
    const cyclic = { ...workflow, edges: [...workflow.edges, { id: "e3", sourceNodeId: "human", targetNodeId: "brief", mappings: [{ sourcePath: "/content", targetPath: "/again", required: true }], metadata: {} }] };
    expect(validateWorkflow(cyclic).valid).toBe(false);
  });

  it("rejects downstream human-review targets", () => {
    const invalid: WorkflowDefinition = {
      ...workflow,
      nodes: workflow.nodes.map((node) => node.id === "human" ? { ...node, reviewNodeId: "human" } : node)
    };
    const result = validateWorkflow(invalid);
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.errors.join("；")).toContain("不能复核自身");
  });

  it("maps explicit artifact paths", () => {
    expect(mapEdgeOutput({ content: { brief: "hello" } }, workflow.edges[0]!.mappings)).toEqual({ brief: "hello" });
  });

  it("supports escaped JSON pointer segments", () => {
    expect(readPointer({ "a/b": { "~key": 7 } }, "/a~1b/~0key")).toBe(7);
  });

  it("builds an explicit context package from incoming edge mappings", () => {
    const context = buildContextPackage({
      definition: workflow,
      projectId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      nodeId: "plan",
      brief: "测试项目 Brief",
      outputs: [{
        nodeId: "brief",
        value: { content: { brief: "结构化 Brief", ignored: "不应进入下游" } },
        artifactIds: ["cccccccc-cccc-4ccc-8ccc-cccccccccccc"]
      }],
      humanFeedback: "更年轻"
    });
    expect(context.inputs).toEqual({ brief: "结构化 Brief" });
    expect(context.artifactIds).toEqual(["cccccccc-cccc-4ccc-8ccc-cccccccccccc"]);
    expect(context.humanFeedback).toBe("更年轻");
  });

  it("fails context construction when a required upstream mapping is absent", () => {
    expect(() => buildContextPackage({
      definition: workflow,
      projectId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      runId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      nodeId: "plan",
      brief: "测试项目 Brief",
      outputs: []
    })).toThrow("连线 e1映射失败");
  });

  it("fails required mappings", () => {
    expect(() => mapEdgeOutput({}, workflow.edges[0]!.mappings)).toThrow("必需映射缺失");
  });

  it("applies graph patches through domain validation", () => {
    const next = applyGraphPatch(workflow, { operation: "UPDATE_NODE", nodeId: "plan", changes: { customInstruction: "更重视舞台感" } });
    expect(next.nodes.find((node) => node.id === "plan")?.customInstruction).toBe("更重视舞台感");
  });

  it("removes a node together with connected edges", () => {
    const next = applyGraphPatch(workflow, { operation: "REMOVE_NODE", nodeId: "brief" });
    expect(next.nodes.map((node) => node.id)).toEqual(["plan", "human"]);
    expect(next.edges.map((edge) => edge.id)).toEqual(["e2"]);
  });

  it("produces stable hashes regardless of object key insertion order", () => {
    const reordered = {
      ...workflow,
      metadata: Object.fromEntries(Object.entries({ z: 1, a: 2 }).reverse())
    };
    const canonical = { ...workflow, metadata: { a: 2, z: 1 } };
    expect(canonicalWorkflowHash(reordered)).toBe(canonicalWorkflowHash(canonical));
  });

  it("traces artifact lineage", () => {
    const base = { projectId: "11111111-1111-4111-8111-111111111111", runId: null, nodeRunId: null, content: {}, storageKey: null, createdByEmployeeId: null, createdByEmployeeVersionId: null, version: 1, createdAt: new Date(0).toISOString() };
    const artifacts = [
      { ...base, id: "22222222-2222-4222-8222-222222222222", title: "Brief", artifactType: "document", inputArtifactIds: [] },
      { ...base, id: "33333333-3333-4333-8333-333333333333", title: "视觉", artifactType: "visual_requirement", inputArtifactIds: ["22222222-2222-4222-8222-222222222222"] }
    ] as Artifact[];
    expect(artifactLineage(artifacts, artifacts[1]!.id).map((artifact) => artifact.title)).toEqual(["Brief", "视觉"]);
  });

  it("builds an adaptive delivery manifest from every effective upstream artifact", () => {
    const manifest = buildDeliveryManifest({
      projectName: "发布会",
      generatedAt: "2026-08-17T08:00:00.000Z",
      artifacts: [
        { id: "11111111-1111-4111-8111-111111111111", title: "策略分析", artifactType: "agent_output", version: 1, sourceNodeId: "strategy", sourceNodeName: "策略策划", sourceEmployeeName: "策划员工", stageOrder: 1, createdAt: "2026-08-17T07:00:00.000Z" },
        { id: "22222222-2222-4222-8222-222222222222", title: "主视觉 V1", artifactType: "image", version: 1, sourceNodeId: "visual", sourceNodeName: "视觉设计", sourceEmployeeName: "设计员工", stageOrder: 2, createdAt: "2026-08-17T07:10:00.000Z" },
        { id: "33333333-3333-4333-8333-333333333333", title: "主视觉 V2", artifactType: "image", version: 2, sourceNodeId: "visual", sourceNodeName: "视觉设计", sourceEmployeeName: "设计员工", stageOrder: 2, createdAt: "2026-08-17T07:20:00.000Z", supersedesArtifactId: "22222222-2222-4222-8222-222222222222" },
        { id: "44444444-4444-4444-8444-444444444444", title: "交互提案.docx", artifactType: "document", version: 1, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", sourceNodeId: "office", sourceNodeName: "Office 制作", sourceEmployeeName: "文档员工", stageOrder: 3, createdAt: "2026-08-17T07:30:00.000Z" },
        { id: "55555555-5555-4555-8555-555555555555", title: "旧交付", artifactType: "deliverable", version: 1, stageOrder: 4, createdAt: "2026-08-17T07:40:00.000Z" }
      ]
    });

    expect(manifest.artifactIds).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444"
    ]);
    expect(manifest.items.map((item) => item.sourceNodeName)).toEqual(["策略策划", "视觉设计", "Office 制作"]);
    expect(manifest.summary).toContain("3 项有效成果");
  });

  it("requires an event campaign proposal with at least 8,800 characters of core copy", () => {
    const section = (length: number) => "策".repeat(length);
    const proposal = campaignProposalSchema.parse({
      documentTitle: "品牌年度活动整合营销全案",
      executiveSummary: section(500),
      projectUnderstanding: section(700),
      strategicInsight: section(1_000),
      creativeConcept: section(800),
      activityArchitecture: section(1_200),
      experienceAndSpace: section(1_200),
      agendaAndExecution: section(1_200),
      communicationPlan: section(800),
      operationsAndRisk: section(900),
      measurementAndKpi: section(500),
      visualProductionBrief: Array.from({ length: 8 }, (_, index) => ({ assetName: `视觉${index + 1}`, category: "核心视觉", purpose: section(20), mustShow: ["品牌", "参与者"], suggestedFormat: "16:9" })),
      pptOutline: Array.from({ length: 18 }, (_, index) => ({ slideTitle: `页面${index + 1}`, keyMessage: section(20), supportingArtifactNames: [] }))
    });
    const copyLength = Object.entries(proposal).filter(([, value]) => typeof value === "string").reduce((total, [, value]) => total + String(value).length, 0);
    expect(copyLength).toBeGreaterThanOrEqual(8_800);
    expect(() => campaignProposalSchema.parse({ ...proposal, strategicInsight: "太短" })).toThrow();
  });

  it("requires a named multi-asset visual production plan", () => {
    const item = (index: number) => ({ assetName: `主视觉资产${index + 1}`, category: index === 0 ? "空间设计" : "平面物料", priority: index < 5 ? "P0" : "P1", purpose: "用于完整活动策划案的视觉表达与客户提案展示", aspectRatio: "16:9", mustShow: ["品牌识别", "活动参与者", "空间功能"], promptSpec: { visualDna: "统一的深蓝暖金品牌视觉母体与克制的实景表达，贯穿空间、物料和传播触点", outputType: "商业活动空间效果图", subject: "真实可搭建的活动主空间、品牌识别焦点和观看关系", environment: "符合正常场地层高、消防动线和设备条件的酒店宴会厅", composition: "单一视觉焦点、低密度排布并保留后期文字空间", camera: "正常人眼高度的中远景广角建立镜头", spatialStructure: "遵循真实人体尺度和工程可搭建逻辑的空间关系", material: "拉丝金属、哑光织物与低反射地面", lighting: "真实舞台灯具形成自然明暗与轮廓层次", color: "深蓝为主、暖白平衡、少量暖金点缀", action: "少量人物自然交流并提供尺度参照", emotion: "专业、可信、克制且具有期待感", style: "高端商业摄影和建筑可视化的真实结合", constraints: ["禁止拥挤人群", "禁止人物特写", "禁止拼贴", "禁止浮夸结构", "禁止错误文字"] }, prompt: "真实活动现场提案效果图，统一品牌视觉语言、材质、灯光、镜头与人物状态，构图完整且适合用于客户提案版面。".repeat(3), fileName: `asset-${index + 1}.png` });
    const result = visualProductionPlanSchema.parse({ directionName: "统一活动视觉方向", visualGuideline: { concept: "统一活动核心策略与视觉记忆，形成适合现场体验和提案表达的完整视觉系统。".repeat(3), palette: ["深蓝", "暖金", "象牙白"], materials: ["拉丝金属", "透光亚克力"], lighting: "以有层次的舞台灯光、环境光和自然人物肤色建立高级但亲和的完整现场氛围", cameraLanguage: "空间使用二十四毫米广角，物料使用正视构图，保持人物与品牌标识清晰", typography: "标题醒目克制，正文高可读，避免图片模型生成不可控小字", consistencyRules: ["所有场景沿用同一主色", "品牌标识位置保持统一", "人物年龄与着装保持统一", "材质和光线体系保持统一"], avoid: ["廉价赛博朋克", "错误文字", "空无一人的场景"] }, productionItems: Array.from({ length: 8 }, (_, index) => item(index)) });
    expect(result.productionItems).toHaveLength(8);
    expect(() => visualProductionPlanSchema.parse({ ...result, productionItems: result.productionItems.map((entry) => ({ ...entry, promptSpec: undefined })) })).toThrow();
    expect(() => visualProductionPlanSchema.parse({ ...result, productionItems: result.productionItems.slice(0, 3) })).toThrow();
  });
});
