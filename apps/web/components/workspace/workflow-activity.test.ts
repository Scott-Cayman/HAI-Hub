import { describe, expect, it } from "vitest";
import type { RunEvent } from "@/lib/types";
import { resolvePmCommunication } from "./workflow-activity";

const event = (id: number, eventType: string, nodeId = "strategy"): RunEvent => ({ id, runId: "run", eventType, nodeId, payload: {}, createdAt: new Date(id * 1000).toISOString() });

describe("resolvePmCommunication", () => {
  it("focuses the employee-to-PM connection while PM evaluates a submission", () => {
    expect(resolvePmCommunication({
      events: [event(1, "TASK_DISPATCHED"), event(2, "NODE_STARTED"), event(3, "TASK_SUBMITTED")],
      currentNodeId: "strategy",
      reportNodeIds: ["strategy"]
    })).toEqual({ nodeId: "strategy", direction: "employee-to-pm" });
  });

  it("focuses PM-to-employee dispatch until the employee starts", () => {
    expect(resolvePmCommunication({ events: [event(1, "TASK_DISPATCHED")], currentNodeId: "strategy", reportNodeIds: ["strategy"] }))
      .toEqual({ nodeId: "strategy", direction: "pm-to-employee" });
    expect(resolvePmCommunication({ events: [event(1, "TASK_DISPATCHED"), event(2, "NODE_STARTED")], currentNodeId: "strategy", reportNodeIds: ["strategy"] }))
      .toBeNull();
  });

  it("stops focusing after PM accepts and ignores nodes without a report relationship", () => {
    const events = [event(1, "TASK_SUBMITTED"), event(2, "TASK_ACCEPTED")];
    expect(resolvePmCommunication({ events, currentNodeId: "strategy", reportNodeIds: ["strategy"] })).toBeNull();
    expect(resolvePmCommunication({ events: [event(1, "TASK_SUBMITTED")], currentNodeId: "strategy", reportNodeIds: ["visual"] })).toBeNull();
  });
});
