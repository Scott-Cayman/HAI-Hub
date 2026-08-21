"use client";

import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/react";
import { createWorkflowEdgePath } from "./workflow-edge-path";

type WorkflowEdgeVisualData = {
  color?: string;
  flowDuration?: number;
  kind?: "handoff" | "pm-report" | "pm-dispatch";
};

export type WorkflowFlowEdge = Edge<WorkflowEdgeVisualData, "workflowEdge">;

export function WorkflowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style,
  interactionWidth,
  data,
  selected
}: EdgeProps<WorkflowFlowEdge>) {
  const path = createWorkflowEdgePath(sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition);
  const color = data?.color ?? "#6674ff";
  const duration = data?.flowDuration ?? (data?.kind === "handoff" ? 2.2 : 2.8);

  return (
    <>
      <path className="sequence-edge-halo" d={path} />
      <BaseEdge
        id={id}
        path={path}
        {...(markerEnd ? { markerEnd } : {})}
        {...(style ? { style } : {})}
        {...(interactionWidth !== undefined ? { interactionWidth } : {})}
      />
      <path className="sequence-edge-flow" d={path} style={{ stroke: color, animationDuration: `${duration / 2}s` }} aria-hidden="true" />
      {selected && (
        <g className="sequence-reconnect-indicators" aria-hidden="true">
          <circle cx={sourceX} cy={sourceY} r={4} />
          <circle cx={targetX} cy={targetY} r={4} />
        </g>
      )}
    </>
  );
}
