import { describe, expect, it } from "vitest";
import type { HumanDecision, WorkflowDefinition } from "@agenthub/agent-os";
import { LangGraphRuntimeAdapter, RuntimeExternalRequestPendingError, RuntimePauseSignal } from "./index";

const runId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const nodeRunId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const workflow: WorkflowDefinition = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  name: "LangGraph 闭环测试",
  version: 1,
  settings: { executionMode: "sequential", maxNodeAttempts: 2 },
  metadata: {},
  nodes: [
    {
      id: "brief",
      nodeType: "manager",
      name: "Brief",
      inputBindings: [],
      requiredCapabilities: [],
      requiresHumanConfirmation: false,
      optional: false,
      enabled: true,
      position: { x: 0, y: 0 },
      retryPolicy: { maxAttempts: 2, backoffMs: 0 },
      metadata: {}
    },
    {
      id: "review",
      nodeType: "agent_task",
      name: "视觉复核",
      inputBindings: [],
      requiredCapabilities: [],
      requiresHumanConfirmation: false,
      optional: false,
      enabled: true,
      position: { x: 200, y: 0 },
      retryPolicy: { maxAttempts: 2, backoffMs: 0 },
      metadata: {}
    },
    {
      id: "human",
      nodeType: "human_confirmation",
      name: "人工确认",
      reviewNodeId: "review",
      inputBindings: [],
      requiredCapabilities: [],
      requiresHumanConfirmation: true,
      optional: false,
      enabled: true,
      position: { x: 400, y: 0 },
      retryPolicy: { maxAttempts: 1, backoffMs: 0 },
      metadata: {}
    },
    {
      id: "deliverable",
      nodeType: "deliverable",
      name: "交付",
      inputBindings: [],
      requiredCapabilities: [],
      requiresHumanConfirmation: false,
      optional: false,
      enabled: true,
      position: { x: 600, y: 0 },
      retryPolicy: { maxAttempts: 1, backoffMs: 0 },
      metadata: {}
    }
  ],
  edges: [
    {
      id: "e1",
      sourceNodeId: "brief",
      targetNodeId: "review",
      mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }],
      metadata: {}
    },
    {
      id: "e2",
      sourceNodeId: "review",
      targetNodeId: "human",
      mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }],
      metadata: {}
    },
    {
      id: "e3",
      sourceNodeId: "human",
      targetNodeId: "deliverable",
      mappings: [{ sourcePath: "/content", targetPath: "/previous", required: true }],
      metadata: {}
    }
  ]
};

function decision(action: HumanDecision["action"], feedback = ""): HumanDecision {
  return { runId, nodeRunId, action, feedback };
}

describe("LangGraphRuntimeAdapter", () => {
  it("compiles AgentOS definitions without exposing graph types", async () => {
    const runtime = new LangGraphRuntimeAdapter();
    const compiled = await runtime.compile(workflow);
    expect(compiled.order).toEqual(["brief", "review", "human", "deliverable"]);
    expect(compiled.runtime).toBe("langgraph");
    expect(compiled.durable).toBe(false);
    await runtime.close();
  });

  it("interrupts, routes revision feedback, and resumes to completion", async () => {
    const visits: Array<{ nodeId: string; feedback: string }> = [];
    const interruptions: string[] = [];
    const decisions: string[] = [];
    const runtime = new LangGraphRuntimeAdapter({
      hooks: {
        executeNode: async (input) => {
          visits.push({ nodeId: input.node.id, feedback: input.humanFeedback });
          return { output: { nodeId: input.node.id } };
        },
        onHumanInterrupt: async (input) => {
          interruptions.push(input.node.id);
        },
        onHumanDecision: async (input) => {
          decisions.push(input.decision.action);
        }
      }
    });

    const first = await runtime.start({ runId, definition: workflow });
    expect(first.status).toBe("waiting_human");
    expect(first.waitingNodeId).toBe("human");
    expect(visits.map((item) => item.nodeId)).toEqual(["brief", "review"]);

    const revised = await runtime.resume({
      runId,
      definition: workflow,
      decision: decision("request_changes", "灯光更温暖")
    });
    expect(revised.status).toBe("waiting_human");
    expect(visits.at(-1)).toEqual({ nodeId: "review", feedback: "灯光更温暖" });
    expect(interruptions).toEqual(["human", "human"]);

    const completed = await runtime.resume({
      runId,
      definition: workflow,
      decision: decision("approve")
    });
    expect(completed.status).toBe("completed");
    expect(completed.visitedNodeIds).toEqual([
      "brief",
      "review",
      "human",
      "review",
      "human",
      "deliverable"
    ]);
    expect(decisions).toEqual(["request_changes", "approve"]);
    await runtime.close();
  });

  it("uses node retry policies before surfacing failure", async () => {
    let briefAttempts = 0;
    const runtime = new LangGraphRuntimeAdapter({
      hooks: {
        executeNode: async ({ node }) => {
          if (node.id === "brief" && briefAttempts++ === 0) throw new Error("transient");
          return {};
        }
      }
    });
    const handle = await runtime.start({ runId, definition: workflow });
    expect(handle.status).toBe("waiting_human");
    expect(briefAttempts).toBe(2);
    await runtime.close();
  });

  it("never retries an external request whose remote state is still pending", async () => {
    let attempts = 0;
    const runtime = new LangGraphRuntimeAdapter({
      hooks: {
        executeNode: async () => {
          attempts += 1;
          throw new RuntimeExternalRequestPendingError("remote still running", "req-1");
        }
      }
    });
    await expect(runtime.start({ runId, definition: workflow })).rejects.toBeInstanceOf(RuntimeExternalRequestPendingError);
    expect(attempts).toBe(1);
    await runtime.close();
  });

  it("preserves the graph checkpoint and does not retry a cooperative pause", async () => {
    const visits: string[] = [];
    let shouldPause = true;
    const runtime = new LangGraphRuntimeAdapter({
      hooks: {
        executeNode: async ({ runId: activeRunId, node }) => {
          visits.push(node.id);
          if (node.id === "review" && shouldPause) throw new RuntimePauseSignal(activeRunId);
          return { output: { nodeId: node.id } };
        }
      }
    });

    await expect(runtime.start({ runId, definition: workflow })).rejects.toBeInstanceOf(RuntimePauseSignal);
    expect(visits).toEqual(["brief", "review"]);
    shouldPause = false;
    const resumed = await runtime.start({ runId, definition: workflow });
    expect(resumed.status).toBe("waiting_human");
    expect(visits).toEqual(["brief", "review", "review"]);
    await runtime.close();
  });

  it("routes reject decisions to a canceled terminal state", async () => {
    const runtime = new LangGraphRuntimeAdapter();
    await runtime.start({ runId, definition: workflow });
    const handle = await runtime.resume({
      runId,
      definition: workflow,
      decision: decision("reject", "方向不成立")
    });
    expect(handle.status).toBe("canceled");
    expect((await runtime.getStatus(runId)).status).toBe("canceled");
    await runtime.close();
  });

  it("rejects cyclic definitions during compilation", async () => {
    const runtime = new LangGraphRuntimeAdapter();
    const cyclic: WorkflowDefinition = {
      ...workflow,
      edges: [
        ...workflow.edges,
        {
          id: "e4",
          sourceNodeId: "deliverable",
          targetNodeId: "brief",
          mappings: [{ sourcePath: "/content", targetPath: "/again", required: true }],
          metadata: {}
        }
      ]
    };
    await expect(runtime.compile(cyclic)).rejects.toThrow("无环图");
    await runtime.close();
  });
});
