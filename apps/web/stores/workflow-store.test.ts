import { beforeEach, describe, expect, it } from "vitest";
import type { WorkflowDefinition, WorkflowNode } from "@/lib/types";
import { useWorkflowStore } from "./workflow-store";

const baseNode = (id: string, x: number): WorkflowNode => ({
  id,
  nodeType: "agent_task",
  name: id,
  inputBindings: [],
  requiredCapabilities: [],
  requiresHumanConfirmation: false,
  optional: false,
  enabled: true,
  position: { x, y: 46 }
});

const baseDefinition: WorkflowDefinition = {
  schemaVersion: 1,
  id: "workflow-test",
  name: "Workflow",
  nodes: [baseNode("before", 0), baseNode("after", 166)],
  edges: [{ id: "edge-original", sourceNodeId: "before", targetNodeId: "after", mappings: [{ sourcePath: "/content", targetPath: "/inputs", required: true }] }],
  settings: { executionMode: "sequential", maxNodeAttempts: 2 }
};

describe("workflow node insertion", () => {
  beforeEach(() => useWorkflowStore.getState().setDefinition(baseDefinition));

  it("inserts a hired employee node and reconnects the sequential flow", () => {
    const hired = { ...baseNode("hired", 999), assigneeEmployeeId: "employee-1", assigneeEmployeeVersionId: "version-1" };
    useWorkflowStore.getState().insertNodeAt(hired, 1);

    const state = useWorkflowStore.getState();
    expect(state.definition?.nodes.map((node) => node.id)).toEqual(["before", "hired", "after"]);
    expect(state.definition?.nodes.map((node) => node.position.x)).toEqual([0, 166, 332]);
    expect(state.definition?.edges.some((edge) => edge.sourceNodeId === "before" && edge.targetNodeId === "after")).toBe(false);
    expect(state.definition?.edges.some((edge) => edge.sourceNodeId === "before" && edge.targetNodeId === "hired")).toBe(true);
    expect(state.definition?.edges.some((edge) => edge.sourceNodeId === "hired" && edge.targetNodeId === "after")).toBe(true);
    expect(state.selectedNodeId).toBe("hired");
    expect(state.dirty).toBe(true);
  });

  it("undoes an inserted work stage and restores both nodes and edges", () => {
    useWorkflowStore.getState().insertNodeAt(baseNode("temporary-stage", 166), 1);
    expect(useWorkflowStore.getState().history).toHaveLength(1);

    useWorkflowStore.getState().undo();

    const state = useWorkflowStore.getState();
    expect(state.definition?.nodes.map((node) => node.id)).toEqual(["before", "after"]);
    expect(state.definition?.edges).toEqual(baseDefinition.edges);
    expect(state.history).toHaveLength(0);
  });

  it("preserves two-dimensional placement for a stage dropped on the canvas", () => {
    const dropped = { ...baseNode("dropped", 410), position: { x: 410, y: 185 } };
    useWorkflowStore.getState().insertNodeAt(dropped, 1, { preserveLayout: true });

    const state = useWorkflowStore.getState();
    expect(state.definition?.nodes.find((node) => node.id === "dropped")?.position).toEqual({ x: 410, y: 185 });
    expect(state.definition?.nodes.find((node) => node.id === "after")?.position).toEqual({ x: 166, y: 46 });
  });

  it("reconnects an edge by replacing its old endpoint", () => {
    const third = baseNode("third", 332);
    useWorkflowStore.getState().addNode(third);
    useWorkflowStore.getState().reconnectEdge("edge-original", { sourceNodeId: "before", targetNodeId: "third" });

    const edges = useWorkflowStore.getState().definition?.edges ?? [];
    expect(edges.some((edge) => edge.sourceNodeId === "before" && edge.targetNodeId === "after")).toBe(false);
    expect(edges.some((edge) => edge.id === "edge-original" && edge.sourceNodeId === "before" && edge.targetNodeId === "third")).toBe(true);
  });

  it("creates one undo checkpoint for a node drag", () => {
    const before = useWorkflowStore.getState().definition?.nodes[0];
    expect(before).toBeDefined();

    useWorkflowStore.getState().checkpoint();
    useWorkflowStore.getState().updatePosition("before", { x: 520, y: 180 });

    expect(useWorkflowStore.getState().definition?.nodes[0]?.position).toEqual({ x: 520, y: 180 });
    useWorkflowStore.getState().undo();
    expect(useWorkflowStore.getState().definition?.nodes[0]?.position).toEqual(before?.position);
  });
});
