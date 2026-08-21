import { afterEach, describe, expect, it, vi } from "vitest";
import { MetaSoWebSearchCapability, type CapabilityContext } from "./index";

const context: CapabilityContext = {
  projectId: "11111111-1111-4111-8111-111111111111",
  runId: "22222222-2222-4222-8222-222222222222",
  nodeRunId: "33333333-3333-4333-8333-333333333333",
  runtimeMode: "real",
  webSearchRoute: {
    channelId: "44444444-4444-4444-8444-444444444444",
    baseUrl: "https://metaso.cn",
    apiKey: "mk-test-secret"
  }
};

afterEach(() => vi.unstubAllGlobals());

describe("MetaSoWebSearchCapability", () => {
  it("calls the v2 search endpoint and normalizes answer sources", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      errCode: 0,
      data: {
        resultId: "result-1",
        text: "核验后的回答",
        references: [{ index: 1, title: "官方来源", url: "https://example.com/source" }]
      }
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await new MetaSoWebSearchCapability().execute(context, { question: "核验 AgentHub 的联网搜索" });

    expect(result.content.answer).toBe("核验后的回答");
    expect(result.content.sources).toEqual([{ index: 1, title: "官方来源", url: "https://example.com/source" }]);
    expect(result.content).not.toHaveProperty("query");
    expect(result.content).not.toHaveProperty("provider");
    expect(result.content).not.toHaveProperty("resultId");
    expect(fetchMock).toHaveBeenCalledWith("https://metaso.cn/api/open/search/v2", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ authorization: "Bearer mk-test-secret" })
    }));
  });

  it("redacts the API key from provider errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("mk-test-secret invalid", { status: 401 })));
    await expect(new MetaSoWebSearchCapability().execute(context, { question: "测试搜索" }))
      .rejects.toThrow("[REDACTED]");
  });
});
