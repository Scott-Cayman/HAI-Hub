import { describe, expect, it } from "vitest";
import { campaignProposalSchema } from "@agenthub/agent-os";
import { createCampaignDeck } from "./campaign-deck";

describe("campaign deck", () => {
  it("creates a real widescreen pptx containing the complete proposal sections", async () => {
    const section = (minimum: number) => "这是面向客户提案的完整活动策略正文，包含推导、方案、体验细节、执行动作、责任边界与验收依据。".repeat(Math.ceil(minimum / 43));
    const proposal = campaignProposalSchema.parse({
      documentTitle: "年度品牌体验活动整合营销策划全案",
      executiveSummary: section(500), projectUnderstanding: section(700), strategicInsight: section(1_000), creativeConcept: section(800), activityArchitecture: section(1_200),
      experienceAndSpace: section(1_200), agendaAndExecution: section(1_200), communicationPlan: section(800), operationsAndRisk: section(900), measurementAndKpi: section(500),
      visualProductionBrief: Array.from({ length: 8 }, (_, index) => ({ assetName: `视觉资产${index + 1}`, category: "核心视觉", purpose: section(20), mustShow: ["品牌", "参与者"], suggestedFormat: "16:9" })),
      pptOutline: Array.from({ length: 18 }, (_, index) => ({ slideTitle: `页面${index + 1}`, keyMessage: section(20), supportingArtifactNames: [] }))
    });
    const result = await createCampaignDeck({ projectName: "测试活动项目", proposal, images: [] });
    expect(String.fromCharCode(...result.bytes.slice(0, 2))).toBe("PK");
    expect(result.bytes.byteLength).toBeGreaterThan(20_000);
    expect(result.slideCount).toBeGreaterThanOrEqual(20);
    expect(result.sectionSlides).toHaveLength(10);
  });
});
