import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { parseJsonPayload, RealModelAdapter, StructuredOutputError, type ModelStreamEvent } from "./index";

afterEach(() => vi.unstubAllGlobals());

const ollamaStream = (...chunks: Array<Record<string, unknown>>) => new Response(
  `${chunks.map((chunk) => JSON.stringify(chunk)).join("\n")}\n`,
  { status: 200, headers: { "content-type": "application/x-ndjson" } }
);

describe("Ollama model routing", () => {
  it("parses JSON inside a Markdown fence and ignores duplicated trailing output", () => {
    expect(parseJsonPayload("```json\n{\"ok\":true}\n```")).toEqual({ ok: true });
    expect(parseJsonPayload('{"ok":true}\n{"explanation":"duplicate"}')).toEqual({ ok: true });
  });

  it("does not hide a malformed root object by returning one valid nested object", () => {
    const malformed = `{
      "projectUnderstanding": {"projectType":"视觉","background":"舞台"},
      "tasks": [{"nodeId":"planning", _requiresHumanApproval: false}]
    }`;
    expect(() => parseJsonPayload(malformed)).toThrow("模型未返回合法 JSON");
  });

  it("streams thinking and structured output from the selected local model", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ollamaStream(
      { message: { thinking: "正在检查字段" } },
      { message: { content: '{"ok":' } },
      { message: { content: "true}" }, done: true, prompt_eval_count: 12, eval_count: 4 }
    )));
    const events: ModelStreamEvent[] = [];
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test", thinking: true } },
      schema: z.object({ ok: z.boolean() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Confirm",
      onStream: (event) => { events.push(event); }
    });
    expect(result).toMatchObject({ data: { ok: true }, provider: "ollama", modelId: "gemma4:e4b", usage: { inputTokens: 12, outputTokens: 4 }, isMock: false });
    expect(events.some((event) => event.type === "thinking" && event.delta === "正在检查字段")).toBe(true);
    expect(events.filter((event) => event.type === "output").map((event) => event.delta).join("")).toBe('{"ok":true}');
    expect(fetch).toHaveBeenCalledWith("http://ollama.test/api/chat", expect.objectContaining({ method: "POST" }));
  });

  it("makes one real repair request when the first result violates the schema", async () => {
    const mockedFetch = vi.fn()
      .mockResolvedValueOnce(ollamaStream({ message: { content: '{"actions":"move"}' }, prompt_eval_count: 10, eval_count: 3 }))
      .mockResolvedValueOnce(ollamaStream({ message: { content: '{"actions":["move"]}' }, prompt_eval_count: 14, eval_count: 5 }));
    vi.stubGlobal("fetch", mockedFetch);
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ actions: z.array(z.string()) }),
      systemPrompt: "Return JSON",
      taskPrompt: "List actions"
    });
    expect(result.data.actions).toEqual(["move"]);
    expect(result.usage).toEqual({ inputTokens: 24, outputTokens: 8 });
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    const repairRequest = JSON.parse(String(mockedFetch.mock.calls[1]![1]?.body)) as { messages: Array<{ role: string; content: string }> };
    const repairPrompt = repairRequest.messages.find((message) => message.role === "user")?.content ?? "";
    expect(repairPrompt).toContain("保留目标 Schema 的全部字段");
    expect(repairPrompt).not.toContain("不得增加 status、workflowStatus、projectUnderstanding");
  });

  it("accepts one real schema-valid result nested inside a model envelope", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ollamaStream({ message: { content: '{"status":"completed","projectUnderstanding":{"projectType":"发布会","background":"上海 AI 发布会","objectives":["完成全案"],"targetAudience":["开发者"],"deliverables":["策划案"],"constraints":["预算明确"]}}' } })));
    const schema = z.object({ projectType: z.string(), background: z.string(), objectives: z.array(z.string()), targetAudience: z.array(z.string()), deliverables: z.array(z.string()), constraints: z.array(z.string()) });
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "manager_frontier",
      route: { provider: "ollama", modelId: "gemma4:26b", config: { baseUrl: "http://ollama.test" } },
      schema,
      systemPrompt: "Return JSON",
      taskPrompt: "Understand project"
    });
    expect(result.data).toMatchObject({ projectType: "发布会", deliverables: ["策划案"] });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("fails explicitly instead of injecting mock data after three invalid responses", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(ollamaStream({ message: { content: "{broken" } }))
      .mockResolvedValueOnce(ollamaStream({ message: { content: "still broken" } }))
      .mockResolvedValueOnce(ollamaStream({ message: { content: "also broken" } })));
    const promise = new RealModelAdapter().generateStructured({
      policyKey: "manager_frontier",
      route: { provider: "ollama", modelId: "gemma4:e4b", config: { baseUrl: "http://ollama.test" } },
      schema: z.object({ summary: z.string() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Summarize"
    });
    await expect(promise).rejects.toThrow("连续 3 次未返回合格结构化结果");
    await promise.catch((error: unknown) => {
      expect(error).toBeInstanceOf(StructuredOutputError);
      expect((error as StructuredOutputError).usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });
  });

  it("uses native JSON Schema mode for a channel that explicitly enables it", async () => {
    const mockedFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 9, completion_tokens: 4 }
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", mockedFetch);
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "openai", modelId: "deepseek-compatible", config: { baseUrl: "http://ark.test/v3", apiKey: "secret", structuredMode: "json_schema" } },
      schema: z.object({ ok: z.boolean() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Confirm"
    });
    expect(result.data).toEqual({ ok: true });
    expect(result.usage).toEqual({ inputTokens: 9, outputTokens: 4 });
    const request = mockedFetch.mock.calls[0]![1] as RequestInit;
    const body = JSON.parse(String(request.body)) as { response_format?: { type?: string; json_schema?: { schema?: { required?: string[] } } } };
    expect(body.response_format?.type).toBe("json_schema");
    expect(body.response_format?.json_schema?.schema?.required).toContain("ok");
  });

  it("streams native structured output and exposes first-byte progress", async () => {
    const sse = [
      'data: {"choices":[{"delta":{"reasoning_content":"checking"}}]}',
      'data: {"choices":[{"delta":{"content":"{\\"ok\\":"}}]}',
      'data: {"choices":[{"delta":{"content":"true}"}}]}',
      'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":6}}',
      "data: [DONE]",
      ""
    ].join("\n\n");
    const mockedFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", mockedFetch);
    const events: Array<{ type: string; delta?: string }> = [];
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "openai", modelId: "deepseek-compatible", config: { baseUrl: "http://ark.test/v3", apiKey: "secret", structuredMode: "json_schema", streamStructured: true, thinkingType: "disabled" } },
      schema: z.object({ ok: z.boolean() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Confirm",
      onStream: (event) => { events.push(event); }
    });
    expect(result.data).toEqual({ ok: true });
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 6 });
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "thinking", delta: "checking" }),
      expect.objectContaining({ type: "output", delta: '{"ok":' }),
      expect.objectContaining({ type: "output", delta: "true}" })
    ]));
    const request = mockedFetch.mock.calls[0]![1] as RequestInit;
    const body = JSON.parse(String(request.body)) as { stream?: boolean; thinking?: { type?: string } };
    expect(body.stream).toBe(true);
    expect(body.thinking?.type).toBe("disabled");
  });

  it("increases the output budget when a streamed JSON object is truncated", async () => {
    const truncated = [
      'data: {"choices":[{"delta":{"content":"{\\"summary\\":\\"unfinished"}}]}',
      "data: [DONE]",
      ""
    ].join("\n\n");
    const repaired = [
      'data: {"choices":[{"delta":{"content":"{\\"summary\\":\\"complete\\"}"}}]}',
      "data: [DONE]",
      ""
    ].join("\n\n");
    const mockedFetch = vi.fn()
      .mockResolvedValueOnce(new Response(truncated, { status: 200, headers: { "content-type": "text/event-stream" } }))
      .mockResolvedValueOnce(new Response(repaired, { status: 200, headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", mockedFetch);
    const result = await new RealModelAdapter().generateStructured({
      policyKey: "planner_frontier",
      route: { provider: "openai", modelId: "deepseek-compatible", config: { baseUrl: "http://ark.test/v3", apiKey: "secret", structuredMode: "json_schema", streamStructured: true } },
      schema: z.object({ summary: z.string() }),
      systemPrompt: "Return JSON",
      taskPrompt: "Summarize",
      maxOutputTokens: 5_000
    });
    expect(result.data).toEqual({ summary: "complete" });
    const firstBody = JSON.parse(String(mockedFetch.mock.calls[0]![1]?.body)) as { max_tokens?: number };
    const repairBody = JSON.parse(String(mockedFetch.mock.calls[1]![1]?.body)) as { max_tokens?: number };
    expect(firstBody.max_tokens).toBe(5_000);
    expect(repairBody.max_tokens).toBe(10_000);
  });
});
