import { describe, expect, it } from "vitest";
import { applyGraphPatch, artifactLineage, buildContextPackage, canonicalWorkflowHash, mapEdgeOutput, readPointer, topologicalSort, validateWorkflow, type Artifact, type WorkflowDefinition } from "./index";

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

describe("workflow domain", () => {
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
});
