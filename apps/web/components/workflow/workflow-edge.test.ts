import { describe, expect, it } from "vitest";
import { Position } from "@xyflow/react";
import { createWorkflowEdgePath } from "./workflow-edge-path";

describe("workflow edge routing", () => {
  it("uses a straight orthogonal trunk for forward connections", () => {
    const path = createWorkflowEdgePath(134, 255, 300, 255);
    expect(path).toContain("L300 255");
    expect(path).not.toContain("C");
  });

  it("routes backward connections through a stepped free lane", () => {
    const path = createWorkflowEdgePath(734, 525, 300, 525);
    expect(path).toContain("L");
    expect(path).toContain("Q");
  });

  it("uses the PM bottom gateway for control-layer connections", () => {
    const path = createWorkflowEdgePath(734, 255, 600, 525, Position.Bottom, Position.Bottom);
    expect(path).toContain("M734 255");
    expect(path).toContain("L600 525");
    expect(path).not.toContain("C");
  });
});
