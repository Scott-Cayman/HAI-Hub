import { Buffer } from "node:buffer";

export const GPT_CAPABILITY_KEYS = [
  "gpt_workspace",
  "gpt_web_search",
  "gpt_image_generation",
  "gpt_file_read",
  "gpt_knowledge_retrieval",
  "gpt_structured_output"
] as const;

export type GptCapabilityKey = (typeof GPT_CAPABILITY_KEYS)[number];

export type GptFastApiRoute = {
  channelId: string;
  baseUrl: string;
  apiKey: string;
  /** Required by GPT-FastAPI projects created in multi-agent mode. */
  agentId?: string;
  taskMachine?: string;
  taskName?: string;
  timeoutMs?: number;
  imageTimeoutMs?: number;
};

export type GptFastApiAttachment = {
  id?: string;
  filename: string;
  mimeType?: string;
  downloadUrl?: string;
};

export type GptFastApiMessage = {
  message: string;
  providerThreadId?: string;
  attachments: GptFastApiAttachment[];
};

export type GptFastApiTask = {
  taskId: string;
  sessionId: string;
  status: string;
  providerThreadId?: string;
};

export type GptFastApiRequestStatus = {
  requestId: string;
  status: string;
  result?: Record<string, unknown>;
  errorType?: string;
  providerThreadId?: string;
};

export class GptFastApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) {
    super(message);
    this.name = "GptFastApiError";
  }
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class GptFastApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly route: GptFastApiRoute, private readonly fetchImpl: FetchLike = globalThis.fetch) {
    const url = new URL(route.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error("GPT-FastAPI 地址只支持 HTTP 或 HTTPS");
    if (!route.apiKey.trim()) throw new Error("GPT-FastAPI Project Token 未配置");
    this.baseUrl = url.toString().replace(/\/+$/, "");
    this.timeoutMs = route.timeoutMs ?? 240_000;
  }

  async getIdentity(): Promise<Record<string, unknown>> {
    return this.requestJson("/v1/me", { method: "GET" }, 15_000);
  }

  async getPoolStatus(): Promise<Record<string, unknown>> {
    return this.requestJson("/v1/pool/status", { method: "GET" }, 15_000);
  }

  async createSession(input: { title: string; agentId?: string }): Promise<{ id: string }> {
    const agentId = input.agentId?.trim() || this.route.agentId?.trim();
    const payload = await this.requestJson("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: input.title.slice(0, 200), ...(agentId ? { agent_id: agentId.slice(0, 120) } : {}) })
    });
    const id = stringValue(payload.id) ?? stringValue(payload.session_id);
    if (!id) throw new GptFastApiError("GPT-FastAPI 创建会话后未返回 session_id");
    return { id };
  }

  async createTask(input: { name: string; agentId?: string }): Promise<GptFastApiTask> {
    const agentId = input.agentId?.trim() || this.route.agentId?.trim();
    if (!agentId) throw new GptFastApiError("GPT-FastAPI Task 模式需要远端 Agent ID");
    const payload = await this.requestJson("/v1/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: input.name.slice(0, 200), agent_id: agentId.slice(0, 120) })
    });
    const taskId = stringValue(payload.task_id) ?? stringValue(payload.id);
    const sessionId = stringValue(payload.session_id);
    if (!taskId || !sessionId) throw new GptFastApiError("GPT-FastAPI 创建 Task 后未返回 task_id/session_id");
    return {
      taskId,
      sessionId,
      status: stringValue(payload.status) ?? "idle",
      ...(stringValue(payload.provider_thread_id) ? { providerThreadId: stringValue(payload.provider_thread_id)! } : {})
    };
  }

  async getTask(taskId: string): Promise<GptFastApiTask> {
    const payload = await this.requestJson(`/v1/tasks/${encodeURIComponent(taskId)}`, { method: "GET" }, 15_000);
    const sessionId = stringValue(payload.session_id);
    if (!sessionId) throw new GptFastApiError("GPT-FastAPI Task 缺少 session_id");
    return {
      taskId: stringValue(payload.task_id) ?? taskId,
      sessionId,
      status: stringValue(payload.status) ?? "unknown",
      ...(stringValue(payload.provider_thread_id) ? { providerThreadId: stringValue(payload.provider_thread_id)! } : {})
    };
  }

  async submitTaskMessage(input: { taskId: string; content: string; fileIds?: string[]; idempotencyKey: string }): Promise<{ requestId: string; status: string }> {
    const payload = await this.requestJson(`/v1/tasks/${encodeURIComponent(input.taskId)}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "prefer": "respond-async",
        "idempotency-key": input.idempotencyKey.slice(0, 200)
      },
      body: JSON.stringify({
        content: input.content,
        file_ids: (input.fileIds ?? []).slice(0, 10),
        idempotency_key: input.idempotencyKey.slice(0, 200)
      })
    }, 30_000);
    const requestId = stringValue(payload.request_id);
    if (!requestId) throw new GptFastApiError("GPT-FastAPI 异步提交后未返回 request_id");
    return { requestId, status: stringValue(payload.status) ?? "queued" };
  }

  async getRequestStatus(requestId: string): Promise<GptFastApiRequestStatus> {
    const payload = await this.requestJson(`/v1/requests/${encodeURIComponent(requestId)}`, { method: "GET" }, 15_000);
    return {
      requestId: stringValue(payload.id) ?? stringValue(payload.request_id) ?? requestId,
      status: stringValue(payload.status) ?? "unknown",
      ...(isRecord(payload.result) ? { result: payload.result } : {}),
      ...(stringValue(payload.error_type) ? { errorType: stringValue(payload.error_type)! } : {}),
      ...(stringValue(payload.provider_thread_id) ? { providerThreadId: stringValue(payload.provider_thread_id)! } : {})
    };
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.requestJson(`/v1/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }, 30_000, true);
  }

  async sendMessage(sessionId: string, content: string, fileIds: string[] = []): Promise<GptFastApiMessage> {
    const payload = await this.withTransientProviderRetry(() => this.requestJson(`/v1/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, file_ids: fileIds.slice(0, 10) })
    }));
    return {
      message: extractText(payload),
      ...(stringValue(payload.provider_thread_id) ? { providerThreadId: stringValue(payload.provider_thread_id)! } : {}),
      attachments: normalizeAttachments(payload.attachments)
    };
  }

  async createStructuredResponse(sessionId: string, instructions: string, input: string): Promise<{ text: string; responseId?: string }> {
    const payload = await this.withTransientProviderRetry(() => this.requestJson("/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "catgpt-browser", session_id: sessionId, instructions, input, stream: false })
    }));
    const responseId = stringValue(payload.id);
    return { text: extractText(payload), ...(responseId ? { responseId } : {}) };
  }

  async generateImage(sessionId: string, prompt: string): Promise<{ bytes: Uint8Array; mimeType: string; modelId: string }> {
    const payload = await this.withTransientProviderRetry(() => this.requestJson("/v1/images/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "dall-e-3", session_id: sessionId, prompt, n: 1, response_format: "b64_json" })
    }, this.route.imageTimeoutMs ?? 720_000));
    const first = Array.isArray(payload.data) && isRecord(payload.data[0]) ? payload.data[0] : undefined;
    const encoded = first ? stringValue(first.b64_json) : undefined;
    if (encoded) return { bytes: new Uint8Array(Buffer.from(encoded, "base64")), mimeType: "image/png", modelId: "dall-e-3" };
    const url = first ? stringValue(first.url) : undefined;
    if (!url) throw new GptFastApiError("GPT 图像生成未返回图片内容");
    const response = await this.fetchImpl(url, { method: "GET", signal: AbortSignal.timeout(this.timeoutMs) });
    if (!response.ok) throw new GptFastApiError(`GPT 图片下载失败（HTTP ${response.status}）`, response.status);
    return { bytes: new Uint8Array(await response.arrayBuffer()), mimeType: response.headers.get("content-type") ?? "image/png", modelId: "dall-e-3" };
  }

  async uploadFile(sessionId: string, file: { filename: string; mimeType: string; bytes: Uint8Array }): Promise<{ id: string }> {
    const body = new FormData();
    const bytes = new ArrayBuffer(file.bytes.byteLength);
    new Uint8Array(bytes).set(file.bytes);
    body.append("file", new Blob([bytes], { type: file.mimeType }), file.filename);
    body.append("session_id", sessionId);
    const payload = await this.requestJson("/v1/files", { method: "POST", body });
    const id = stringValue(payload.id) ?? stringValue(payload.file_id);
    if (!id) throw new GptFastApiError("GPT-FastAPI 上传文件后未返回 file_id");
    return { id };
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.requestJson(`/v1/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }, 30_000, true);
  }

  async downloadAttachment(attachment: GptFastApiAttachment): Promise<{ bytes: Uint8Array; mimeType: string }> {
    if (!attachment.downloadUrl) throw new GptFastApiError("GPT 生成附件缺少下载地址");
    const response = await this.fetchImpl(attachment.downloadUrl, { method: "GET", signal: AbortSignal.timeout(this.timeoutMs) });
    if (!response.ok) throw new GptFastApiError(`GPT 附件下载失败（HTTP ${response.status}）`, response.status);
    return { bytes: new Uint8Array(await response.arrayBuffer()), mimeType: response.headers.get("content-type") ?? attachment.mimeType ?? "application/octet-stream" };
  }

  private async requestJson(path: string, init: RequestInit, timeoutMs = this.timeoutMs, allowEmpty = false): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/${path.replace(/^\/+/, "")}`, {
        ...init,
        headers: { ...this.authHeaders(), ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        throw new GptFastApiError(
          `GPT-FastAPI 请求超时（${timeoutMs}ms）；服务器端结果未知，未自动重试`,
          undefined,
          "client_timeout"
        );
      }
      throw error;
    }
    const text = await response.text();
    if (!response.ok) {
      const payload = safeJson(text);
      const upstream = errorDetail(payload, text);
      const guidance = upstream.code === "AGENT_REQUIRED"
        ? "；该 Project Token 是多智能体项目，请在 API 控制台填写已注册的远端 Agent ID"
        : upstream.code === "AGENT_NOT_FOUND"
          ? "；远端 Agent 不存在，请先在 GPT-FastAPI 中创建并授权后再填写 Agent ID"
          : "";
      throw new GptFastApiError(`GPT-FastAPI 请求失败（HTTP ${response.status}）：${this.redact(upstream.message)}${guidance}`, response.status, upstream.code);
    }
    if (!text.trim()) {
      if (allowEmpty) return {};
      throw new GptFastApiError("GPT-FastAPI 返回了空响应");
    }
    const payload = safeJson(text);
    if (!payload) throw new GptFastApiError("GPT-FastAPI 返回了非 JSON 响应");
    return payload;
  }

  private authHeaders(): Record<string, string> {
    return {
      authorization: `Bearer ${this.route.apiKey}`,
      ...(this.route.agentId?.trim() ? { "x-agent-id": this.route.agentId.trim() } : {}),
      "x-task-machine": this.route.taskMachine ?? "agenthub-worker",
      "x-task-name": this.route.taskName ?? "gpt-capability"
    };
  }

  private redact(value: string): string {
    return value.replaceAll(this.route.apiKey, "<redacted>");
  }

  private async withTransientProviderRetry<T>(operation: () => Promise<T>): Promise<T> {
    const delays = [1_500, 4_000];
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (attempt >= delays.length || !isTransientProviderError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]!));
      }
    }
  }
}

function isTransientProviderError(error: unknown) {
  if (!(error instanceof GptFastApiError)) return false;
  if (error.status === 503) return true;
  return error.status === 500 && /browser unavailable|chat input|send button|file-upload|attachment|selector|navigation|timed? out/i.test(error.message);
}

function isTimeoutError(error: unknown) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function normalizeAttachments(value: unknown): GptFastApiAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item, index) => ({
    ...(stringValue(item.id) || stringValue(item.file_id) ? { id: stringValue(item.id) ?? stringValue(item.file_id)! } : {}),
    filename: stringValue(item.filename) ?? stringValue(item.name) ?? `attachment-${index + 1}`,
    ...(stringValue(item.mime_type) || stringValue(item.content_type) ? { mimeType: stringValue(item.mime_type) ?? stringValue(item.content_type)! } : {}),
    ...(stringValue(item.download_url) || stringValue(item.url) ? { downloadUrl: stringValue(item.download_url) ?? stringValue(item.url)! } : {})
  }));
}

function extractText(payload: Record<string, unknown>): string {
  const direct = stringValue(payload.message) ?? stringValue(payload.output_text) ?? stringValue(payload.text);
  if (direct?.trim()) return direct.trim();
  if (Array.isArray(payload.choices)) {
    const first = payload.choices.find(isRecord);
    const message = first && isRecord(first.message) ? stringValue(first.message.content) : undefined;
    if (message?.trim()) return message.trim();
  }
  if (Array.isArray(payload.output)) {
    const pieces: string[] = [];
    for (const item of payload.output.filter(isRecord)) {
      if (stringValue(item.text)) pieces.push(stringValue(item.text)!);
      if (!Array.isArray(item.content)) continue;
      for (const content of item.content.filter(isRecord)) {
        const text = stringValue(content.text) ?? stringValue(content.output_text);
        if (text) pieces.push(text);
      }
    }
    if (pieces.length) return pieces.join("\n").trim();
  }
  throw new GptFastApiError("GPT-FastAPI 响应中没有可用文本");
}

function safeJson(value: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function errorDetail(payload: Record<string, unknown> | undefined, fallback: string) {
  const nested = payload && isRecord(payload.error) ? payload.error : undefined;
  const message = stringValue(nested?.message)
    ?? stringValue(payload?.detail)
    ?? stringValue(payload?.message)
    ?? (fallback.slice(0, 500) || "请求失败");
  const code = stringValue(nested?.code) ?? stringValue(payload?.code);
  return { message, ...(code ? { code } : {}) };
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
