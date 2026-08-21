import type { RunEvent } from "@/lib/types";

export type PmCommunication = {
  nodeId: string;
  direction: "employee-to-pm" | "pm-to-employee";
};

const communicationMarkers = new Set([
  "TASK_DISPATCHED",
  "TASK_SUBMITTED",
  "TASK_ACCEPTED",
  "TASK_REJECTED",
  "NODE_STARTED",
  "AGENT_STARTED",
  "AGENT_COMPLETED",
  "NODE_COMPLETED",
  "NODE_FAILED"
]);

export function resolvePmCommunication(input: {
  events: RunEvent[];
  currentNodeId?: string | null;
  reportNodeIds: Iterable<string>;
}): PmCommunication | null {
  if (!input.currentNodeId || !new Set(input.reportNodeIds).has(input.currentNodeId)) return null;
  const latest = [...input.events].reverse().find((event) => event.nodeId === input.currentNodeId && communicationMarkers.has(event.eventType));
  if (latest?.eventType === "TASK_SUBMITTED") return { nodeId: input.currentNodeId, direction: "employee-to-pm" };
  if (latest?.eventType === "TASK_DISPATCHED") return { nodeId: input.currentNodeId, direction: "pm-to-employee" };
  return null;
}
