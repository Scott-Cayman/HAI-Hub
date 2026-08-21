import { describe, expect, it } from "vitest";
import { finalizePmAcceptance } from "./task-acceptance";

const qualityRejection = {
  accepted: false,
  summary: "来源标注不足",
  evidence: ["已覆盖核心目标"],
  issues: ["缺少版本日期", "KPI 待确认"],
  nextTaskInstruction: "补全来源"
};

describe("finalizePmAcceptance", () => {
  it("turns quality-only rejection into a non-blocking conditional pass", () => {
    const result = finalizePmAcceptance(qualityRejection, { artifactId: "artifact-1", title: "客户分析", artifactType: "agent_output", output: { summary: "已覆盖客户目标、受众、风险与约束，可供下游策略使用。" } });
    expect(result.accepted).toBe(true);
    expect(result.summary).toContain("有条件通过");
    expect(result.issues).toHaveLength(2);
  });

  it("still rejects empty or mock production artifacts", () => {
    const result = finalizePmAcceptance({ ...qualityRejection, issues: [] }, { artifactId: "artifact-1", title: "客户分析", artifactType: "agent_output", output: { isMock: true } });
    expect(result.accepted).toBe(false);
    expect(result.issues.join(" ")).toContain("Mock");
  });

  it("requires a real file for image artifacts", () => {
    const result = finalizePmAcceptance({ ...qualityRejection, accepted: true }, { artifactId: "artifact-1", title: "主视觉", artifactType: "image", output: { summary: "图片生成完成，等待归档。" } });
    expect(result.accepted).toBe(false);
    expect(result.issues.join(" ")).toContain("真实文件");
  });
});
