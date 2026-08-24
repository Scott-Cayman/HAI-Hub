export type McpGptFileRef = {
  source: "upload" | "artifact";
  storageKey: string;
  filename: string;
  mimeType: string;
};

export type GptWorkspaceSubmission = {
  taskId: string;
  requestId: string;
  sessionId: string;
  status: string;
  plannedSteps: string[];
};

export type GptWorkspaceStatus = {
  taskId: string;
  requestId: string;
  status: string;
  message?: string;
  attachments: Array<{ id?: string; filename: string; downloadUrl?: string; mimeType?: string }>;
  providerThreadId?: string;
  errorType?: string;
};

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: string | number | null;
  result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
  error?: { code?: number; message?: string; data?: unknown };
};

export class GptMcpClient {
  private initialized?: Promise<void>;
  constructor(
    private readonly endpoint = process.env.AGENTHUB_MCP_URL ?? "http://127.0.0.1:3010/api/mcp/gpt",
    private readonly token = process.env.AGENTHUB_MCP_TOKEN ?? ""
  ) {
    if (!this.token.trim()) throw new Error("AgentHub MCP 内部令牌未配置");
  }

  submit(input: {
    projectId: string;
    runId: string;
    nodeRunId: string;
    employeeVersionId?: string | null;
    taskId?: string;
    title: string;
    prompt: string;
    files: McpGptFileRef[];
  }) {
    return this.callTool<GptWorkspaceSubmission>("gpt_workspace_submit", input, 45_000);
  }

  status(input: { taskId: string; requestId: string }) {
    return this.callTool<GptWorkspaceStatus>("gpt_workspace_status", input, 20_000);
  }

  async listTools(): Promise<string[]> {
    const response = await this.request("tools/list", {});
    const tools = response.result && "tools" in response.result ? (response.result as { tools?: Array<{ name?: string }> }).tools : [];
    return (tools ?? []).flatMap((item) => typeof item.name === "string" ? [item.name] : []);
  }

  private async callTool<T>(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<T> {
    await this.ensureInitialized();
    const response = await this.request("tools/call", { name, arguments: args }, timeoutMs);
    if (response.result?.isError) throw new Error(this.resultText(response) || `MCP 工具 ${name} 执行失败`);
    const text = this.resultText(response);
    if (!text) throw new Error(`MCP 工具 ${name} 没有返回结构化结果`);
    return JSON.parse(text) as T;
  }

  private ensureInitialized() {
    this.initialized ??= this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "agenthub-worker", version: "1.0.0" }
    }).then(async () => {
      await this.request("notifications/initialized", {});
    });
    return this.initialized;
  }

  private resultText(response: JsonRpcResponse) {
    return response.result?.content?.find((item) => item.type === "text" && typeof item.text === "string")?.text;
  }

  private async request(method: string, params: Record<string, unknown>, timeoutMs = 20_000): Promise<JsonRpcResponse> {
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method, params }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const payload = await response.json() as JsonRpcResponse;
    if (!response.ok || payload.error) throw new Error(payload.error?.message ?? `MCP 请求失败（HTTP ${response.status}）`);
    return payload;
  }
}
