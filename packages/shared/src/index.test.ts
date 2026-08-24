import { describe, expect, it } from "vitest";
import type { WorkflowDefinition } from "@agenthub/agent-os";
import { createEmployeeSoloWorkflow, createRecommendedWorkflow, IDS, isEmployeeSoloWorkflow, upgradeWorkflowToProjectManager } from "./index";

describe("single employee workflow", () => {
  it("creates a focused employee-to-delivery workflow without a PM node", () => {
    const workflow = createEmployeeSoloWorkflow("11111111-1111-4111-8111-111111111111", {
      id: IDS.designer,
      versionId: IDS.designerVersion,
      name: "平面设计师",
      role: "视觉设计",
      defaultTask: "图片生成",
      capabilityKeys: ["gpt_image_generation", "structured_output"]
    }, "为新品发布会生成一张克制、真实的主视觉。", ["gpt_image_generation"]);
    expect(isEmployeeSoloWorkflow(workflow)).toBe(true);
    expect(workflow.nodes.map((node) => node.nodeType)).toEqual(["agent_task", "deliverable"]);
    expect(workflow.nodes[0]?.requiredCapabilities).toEqual(["gpt_image_generation"]);
    expect(workflow.nodes[1]?.metadata.inputArtifactType).toBe("image");
    expect(workflow.edges).toHaveLength(1);
  });
});

describe("PM-first project workflow", () => {
  it("creates one PM control layer above employee assignments", () => {
    const workflow = createRecommendedWorkflow("workflow-1", { id: IDS.pmCreative, versionId: IDS.pmCreativeVersion, name: "创意推进型 PM", role: "Project Manager · 创意推进" });
    const managers = workflow.nodes.filter((node) => node.nodeType === "manager");
    expect(managers).toHaveLength(1);
    expect(managers[0]?.metadata.systemLayer).toBe("project_manager");
    expect(managers[0]?.position.y).toBeLessThan(Math.min(...workflow.nodes.filter((node) => node.nodeType !== "manager").map((node) => node.position.y)));
    expect(workflow.metadata.projectManagerEmployeeId).toBe(IDS.pmCreative);
    expect(workflow.nodes.find((node) => node.id === "planning")?.metadata.reportsToPm).toBe(true);
    expect(workflow.nodes.find((node) => node.id === "planning")?.metadata.campaignProposal).toBe(true);
    expect(workflow.nodes.find((node) => node.id === "visual-brief")?.metadata.visualProductionPlanning).toBe(true);
    expect(workflow.nodes.find((node) => node.id === "visual-production")?.metadata.minimumVisualAssets).toBe(6);
    expect(workflow.nodes.find((node) => node.id === "office-production")?.metadata.outputFormat).toBe("pptx");
    expect(workflow.nodes.find((node) => node.id === "deliverable")?.metadata.primaryDeliverable).toBe("campaign_proposal_pptx");
    expect(workflow.name).toContain("活动全案");
    expect(workflow.nodes.some((node) => node.name === "审稿会" && node.nodeType === "human_confirmation")).toBe(true);
  });

  it("collapses legacy Manager report nodes and preserves the executable handoff", () => {
    const baseNode = (id: string, nodeType: WorkflowDefinition["nodes"][number]["nodeType"], name: string, x: number): WorkflowDefinition["nodes"][number] => ({ id, nodeType, name, inputBindings: [], requiredCapabilities: nodeType === "manager" || nodeType === "agent_task" ? ["structured_output"] : [], requiresHumanConfirmation: false, optional: false, enabled: true, position: { x, y: 100 }, retryPolicy: { maxAttempts: 2, backoffMs: 1000 }, metadata: {} });
    const legacy: WorkflowDefinition = {
      schemaVersion: 1,
      id: "legacy",
      name: "Legacy Manager flow",
      version: 1,
      settings: { executionMode: "sequential", maxNodeAttempts: 2 },
      nodes: [
        { ...baseNode("brief", "manager", "Brief 分析", 0), assigneeEmployeeId: IDS.manager, assigneeEmployeeVersionId: IDS.managerVersion },
        { ...baseNode("plan", "agent_task", "策划撰写", 200), assigneeEmployeeId: IDS.planner, assigneeEmployeeVersionId: IDS.plannerVersion },
        { ...baseNode("report", "manager", "Manager 汇报", 400), assigneeEmployeeId: IDS.manager, assigneeEmployeeVersionId: IDS.managerVersion },
        baseNode("review", "human_confirmation", "人工确认", 500),
        baseNode("delivery", "deliverable", "正式交付", 600)
      ],
      edges: [
        { id: "e1", sourceNodeId: "brief", targetNodeId: "plan", mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} },
        { id: "e2", sourceNodeId: "plan", targetNodeId: "report", mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} },
        { id: "e3", sourceNodeId: "report", targetNodeId: "delivery", mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }], metadata: {} }
      ],
      metadata: { recommendedBy: "Manager" }
    };
    const result = upgradeWorkflowToProjectManager(legacy, { id: IDS.pmOrchestrator, versionId: IDS.pmOrchestratorVersion, name: "统筹型 PM" });
    expect(result.changed).toBe(true);
    expect(result.definition.nodes.filter((node) => node.nodeType === "manager")).toHaveLength(1);
    expect(result.definition.nodes.some((node) => node.id === "report")).toBe(false);
    expect(result.definition.edges.some((edge) => edge.sourceNodeId === "plan" && edge.targetNodeId === "delivery")).toBe(true);
    expect(result.definition.nodes.find((node) => node.id === "plan")?.metadata.reportsToPm).toBe(true);
    expect(result.definition.nodes.find((node) => node.id === "review")?.name).toBe("审稿会");
  });
});
