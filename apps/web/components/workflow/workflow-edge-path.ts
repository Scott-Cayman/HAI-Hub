import { getSmoothStepPath, Position } from "@xyflow/react";

export function createWorkflowEdgePath(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position = Position.Right,
  targetPosition: Position = Position.Left
) {
  const deltaX = targetX - sourceX;
  const deltaY = targetY - sourceY;
  if (sourcePosition === Position.Right && targetPosition === Position.Left && deltaX < 0 && Math.abs(deltaY) < 64) {
    const radius = 9;
    const exitX = sourceX + 22;
    const entryX = targetX - 22;
    const laneDirection = sourceY > 220 ? -1 : 1;
    const laneY = sourceY + laneDirection * 92;
    return [
      `M${sourceX} ${sourceY}`,
      `L${exitX - radius} ${sourceY}`,
      `Q${exitX} ${sourceY} ${exitX} ${sourceY + laneDirection * radius}`,
      `L${exitX} ${laneY - laneDirection * radius}`,
      `Q${exitX} ${laneY} ${exitX - radius} ${laneY}`,
      `L${entryX + radius} ${laneY}`,
      `Q${entryX} ${laneY} ${entryX} ${laneY - laneDirection * radius}`,
      `L${entryX} ${targetY + laneDirection * radius}`,
      `Q${entryX} ${targetY} ${entryX + radius} ${targetY}`,
      `L${targetX} ${targetY}`
    ].join("");
  }
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 9,
    offset: 22,
    stepPosition: .5
  });
  return path;
}
