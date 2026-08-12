import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { parseJsonPayload, RealModelAdapter } from "./index";

afterEach(() => vi.unstubAllGlobals());

describe("Ollama model routing", () => {
  it("parses JSON returned inside a Markdown fence", () => {
    expect(parseJsonPayload("```json\n{\"ok\":true}\n```")) .toEqual({ ok: true });
  });

  it("extracts the first complete object from duplicated model output", () => {
    expect(parseJsonPayload('{"ok":true}\n{"explanation":"duplicate"}')).toEqual({ ok: true });
  });

  it("calls the selected Ollama model with structured output", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: { content: "{\"ok\":true}" }, prompt_eval_count: 12, eval_count: 4 }), { status: 200 })));
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test", thinking: false } },
      schema: z.object({ ok: z.boolean() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Confirm",
      mockValue: { ok: false }
    });
    expect(result).toMatchObject({ data: { ok: true }, provider: "ollama", modelId: "gemma4:e4b", usage: { inputTokens: 12, outputTokens: 4 }, isMock: false, structuredFallbackApplied: false });
    expect(fetch).toHaveBeenCalledWith("http://ollama.test/api/chat", expect.objectContaining({ method: "POST" }));
  });

  it("repairs an Ollama response that violates the JSON schema", async () => {
    const mockedFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{\"actions\":\"move\"}" }, prompt_eval_count: 10, eval_count: 3 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{\"actions\":[\"move\"]}" }, prompt_eval_count: 14, eval_count: 5 }), { status: 200 }));
    vi.stubGlobal("fetch", mockedFetch);
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ actions: z.array(z.string()) }),
      systemPrompt: "Return JSON",
      taskPrompt: "List actions",
      mockValue: { actions: [] }
    });
    expect(result.data.actions).toEqual(["move"]);
    expect(result.usage).toEqual({ inputTokens: 24, outputTokens: 8 });
    expect(mockedFetch).toHaveBeenCalledTimes(2);
  });

  it("fills only invalid structured fields from the validated fallback", async () => {
    const mockedFetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{\"subject\":\"Gemma subject\",\"actions\":\"move\"}" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{\"actions\":[\"move\"]}" } }), { status: 200 }));
    vi.stubGlobal("fetch", mockedFetch);
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ subject: z.string(), scene: z.string(), actions: z.array(z.string()) }),
      systemPrompt: "Return JSON",
      taskPrompt: "Create a scene",
      mockValue: { subject: "Fallback subject", scene: "Fallback scene", actions: [] }
    });
    expect(result.data).toEqual({ subject: "Gemma subject", scene: "Fallback scene", actions: ["move"] });
    expect(result.structuredFallbackApplied).toBe(true);
  });

  it("uses the validated fallback when both Ollama responses are malformed", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "{broken" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: "still broken" } }), { status: 200 })));
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "manager_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ summary: z.string() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Summarize",
      mockValue: { summary: "Safe fallback" }
    });
    expect(result.data).toEqual({ summary: "Safe fallback" });
    expect(result.structuredFallbackApplied).toBe(true);
  });

  it("rejects arrays whose element type violates the schema", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: '{"actions":[{"label":"approve"}]}' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: { content: '{"actions":[{"label":"retry"}]}' } }), { status: 200 })));
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "manager_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ actions: z.array(z.string()) }),
      systemPrompt: "Return JSON",
      taskPrompt: "List actions",
      mockValue: { actions: ["approve", "retry"] }
    });
    expect(result.data.actions).toEqual(["approve", "retry"]);
    expect(result.structuredFallbackApplied).toBe(true);
  });
});
