import { describe, expect, it, vi } from "vitest";
import { GPT_CAPABILITY_KEYS, GptFastApiClient } from "./gpt-fastapi";

const route = {
  channelId: "channel-1",
  baseUrl: "http://192.168.10.48:3061",
  apiKey: "cgpt_test_secret",
  agentId: "agenthub-connector",
  taskMachine: "worker-test",
  taskName: "gpt_web_search"
};

describe("GptFastApiClient", () => {
  it("exposes one adaptive workspace plus legacy low-level GPT capabilities", () => {
    expect(GPT_CAPABILITY_KEYS).toEqual([
      "gpt_workspace",
      "gpt_web_search",
      "gpt_image_generation",
      "gpt_file_read",
      "gpt_knowledge_retrieval",
      "gpt_structured_output"
    ]);
  });

  it("submits a task once with asynchronous preference and an idempotency key", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json({ request_id: "req_123", status: "queued" }));
    const result = await new GptFastApiClient(route, fetchImpl).submitTaskMessage({
      taskId: "task_123",
      content: "完成行业调研",
      idempotencyKey: "agenthub:run:node"
    });
    expect(result).toEqual({ requestId: "req_123", status: "queued" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://192.168.10.48:3061/v1/tasks/task_123/messages");
    expect((init?.headers as Record<string, string>).prefer).toBe("respond-async");
    expect((init?.headers as Record<string, string>)["idempotency-key"]).toBe("agenthub:run:node");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("reads a persisted request status instead of resubmitting", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json({ id: "req_123", status: "waiting_response", provider_thread_id: "thread-1" }));
    await expect(new GptFastApiClient(route, fetchImpl).getRequestStatus("req_123")).resolves.toMatchObject({
      requestId: "req_123",
      status: "waiting_response",
      providerThreadId: "thread-1"
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("creates an isolated multi-agent session with protected headers", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json({ id: "ses_123" }));
    const client = new GptFastApiClient(route, fetchImpl);
    await expect(client.createSession({ title: "测试会话" })).resolves.toEqual({ id: "ses_123" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://192.168.10.48:3061/v1/sessions");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer cgpt_test_secret");
    expect((init?.headers as Record<string, string>)["x-agent-id"]).toBe("agenthub-connector");
    expect(JSON.parse(String(init?.body))).toEqual({ title: "测试会话", agent_id: "agenthub-connector" });
  });

  it("normalizes session messages and attachments", async () => {
    const fetchImpl = vi.fn(async () => Response.json({
      message: "检索完成 https://example.com/source",
      provider_thread_id: "thread-1",
      attachments: [{ file_id: "file-1", filename: "result.csv", mime_type: "text/csv", download_url: "http://download/result.csv" }]
    }));
    const result = await new GptFastApiClient(route, fetchImpl).sendMessage("ses_123", "检索", []);
    expect(result.providerThreadId).toBe("thread-1");
    expect(result.attachments).toEqual([{ id: "file-1", filename: "result.csv", mimeType: "text/csv", downloadUrl: "http://download/result.csv" }]);
  });

  it("decodes OpenAI-compatible base64 image responses", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ data: [{ b64_json: Buffer.from("png-bytes").toString("base64") }] }));
    const result = await new GptFastApiClient(route, fetchImpl).generateImage("ses_123", "一张包含蓝色圆形的极简测试图，白色背景，居中构图");
    expect(new TextDecoder().decode(result.bytes)).toBe("png-bytes");
    expect(result.mimeType).toBe("image/png");
  });

  it("redacts the Project Token from upstream errors", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ detail: "bad cgpt_test_secret" }), { status: 401 }));
    await expect(new GptFastApiClient(route, fetchImpl).getIdentity()).rejects.toMatchObject({
      status: 401,
      message: expect.not.stringContaining("cgpt_test_secret")
    });
  });

  it("turns multi-agent identity errors into an actionable configuration message", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      error: { type: "agent_not_found", code: "AGENT_NOT_FOUND", message: "Agent not found" }
    }), { status: 404 }));
    await expect(new GptFastApiClient(route, fetchImpl).getIdentity()).rejects.toMatchObject({
      code: "AGENT_NOT_FOUND",
      message: expect.stringContaining("先在 GPT-FastAPI 中创建并授权")
    });
  });

  it("converts fetch timeouts into a diagnostic non-retried client error", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    await expect(new GptFastApiClient(route, fetchImpl).getIdentity()).rejects.toMatchObject({
      code: "client_timeout",
      message: expect.stringContaining("服务器端结果未知，未自动重试")
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
