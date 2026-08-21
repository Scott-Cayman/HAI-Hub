import { describe, expect, it } from "vitest";
import { sanitizeArtifactContentForPresentation } from "./index";

describe("sanitizeArtifactContentForPresentation", () => {
  it("removes web-search transport input and runtime metadata recursively", () => {
    const content = sanitizeArtifactContentForPresentation({
      provider: "metaso",
      query: "工作任务：客户分析\n\n上游上下文：{\"previous\":{\"isMock\":false,\"modelId\":\"internal\"}}",
      answer: "核验后的研究结论",
      nested: { modelId: "internal", useful: "保留的内容" },
      sources: [{ title: "官方来源", providerThreadId: "hidden" }]
    }, "web_search_evidence");

    expect(content).toEqual({
      answer: "核验后的研究结论",
      nested: { useful: "保留的内容" },
      sources: [{ title: "官方来源" }]
    });
  });

  it("truncates an accidentally embedded upstream payload and removes chatty tails", () => {
    expect(sanitizeArtifactContentForPresentation({
      answer: "## 研究结论\n正文。\n\n如果你需要，我可以继续输出一份文案。\n\n上游上下文：{\"provider\":\"openai\"}"
    })).toEqual({ answer: "## 研究结论\n正文。" });
  });
});
