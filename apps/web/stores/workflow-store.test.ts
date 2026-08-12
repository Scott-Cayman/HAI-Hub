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
});
