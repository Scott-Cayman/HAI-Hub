import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { GptFastApiClient } from "@agenthub/capabilities";
import { resolveApiChannel } from "@agenthub/db";
import { LocalObjectStorageAdapter } from "@agenthub/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fileSchema = z.object({
  source: z.enum(["upload", "artifact"]),
  storageKey: z.string().min(1).max(800),
  filename: z.string().min(1).max(240),
  mimeType: z.string().min(1).max(200)
});

const submitSchema = z.object({
  projectId: z.string().uuid(),
  runId: z.string().uuid(),
  nodeRunId: z.string().uuid(),
  employeeVersionId: z.string().uuid().nullable().optional(),
  taskId: z.string().min(1).max(200).optional(),
  title: z.string().min(1).max(200),
  prompt: z.string().min(1).max(100_000),
  files: z.array(fileSchema).max(10).default([])
});

const statusSchema = z.object({
  taskId: z.string().min(1).max(200),
  requestId: z.string().min(1).max(200)
});

type JsonRpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: unknown };

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json(rpcError(null, -32001, "MCP 内部认证失败"), { status: 401 });
  let body: JsonRpcRequest;
  try { body = await request.json() as JsonRpcRequest; }
  catch { return Response.json(rpcError(null, -32700, "无效 JSON"), { status: 400 }); }
  const id = body.id ?? null;
  try {
    if (body.jsonrpc !== "2.0") throw new Error("只支持 JSON-RPC 2.0");
    if (body.method === "initialize") {
      return Response.json(rpcResult(id, {
        protocolVersion: "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "agenthub-gpt-mcp", version: "1.0.0" }
      }));
    }
    if (body.method === "notifications/initialized") return Response.json(rpcResult(id, {}));
    if (body.method === "tools/list") return Response.json(rpcResult(id, { tools: toolDefinitions() }));
    if (body.method === "tools/call") {
      const call = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).default({}) }).parse(body.params);
      const value = call.name === "gpt_workspace_submit"
        ? await submitWorkspace(call.arguments)
        : call.name === "gpt_workspace_status"
          ? await workspaceStatus(call.arguments)
          : undefined;
      if (!value) return Response.json(rpcError(id, -32601, `未知 MCP 工具：${call.name}`), { status: 404 });
      return Response.json(rpcResult(id, { content: [{ type: "text", text: JSON.stringify(value) }], isError: false }));
    }
    return Response.json(rpcError(id, -32601, `不支持的方法：${body.method ?? ""}`), { status: 404 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json(rpcResult(id, { content: [{ type: "text", text: message }], isError: true }), { status: 200 });
  }
}

async function submitWorkspace(value: Record<string, unknown>) {
  const input = submitSchema.parse(value);
  const { client, agentId } = await gptClient("gpt_structured_output");
  const task = input.taskId ? await client.getTask(input.taskId) : await client.createTask({ name: input.title, agentId });
  const files = await loadFiles(input.files);
  const uploaded: string[] = [];
  for (const file of files) uploaded.push((await client.uploadFile(task.sessionId, file)).id);
  const plannedSteps = planSteps(input.prompt, files.length > 0);
  const instruction = [
    "你正在通过 AgentHub 的 GPT 工作台执行一项完整任务。请自主使用当前 ChatGPT 可用的搜索、文件分析和生成能力。",
    files.length ? "必须先完整读取已附加文件，再基于文件内容完成任务；区分文件事实、公开资料与合理推断。" : "本次没有附件，不要假装读取了文件。",
    plannedSteps.includes("联网调研") ? "需要联网核验事实，正文末尾列出可访问的完整来源 URL。" : "如任务不要求时效资料，不必强行联网。",
    plannedSteps.includes("视觉生成") ? "任务明确需要视觉生成时才生成图片或文件，并在正文中说明交付物。" : "不要擅自生成无关图片。",
    "最终结果面向普通业务用户：使用清晰标题、分节、表格和列表，可用 Markdown 或完整 HTML；不要输出程序调试信息，不要用原始 JSON 作为最终展示。",
    "如果任务要求结构化结果，请由你组织为人可读的结构，不要求把整篇正文塞进 JSON。",
    "以下是任务上下文：",
    input.prompt
  ].join("\n\n");
  const submitted = await client.submitTaskMessage({
    taskId: task.taskId,
    content: instruction,
    fileIds: uploaded,
    idempotencyKey: `agenthub:${input.runId}:${input.nodeRunId}`
  });
  return { taskId: task.taskId, requestId: submitted.requestId, sessionId: task.sessionId, status: submitted.status, plannedSteps };
}

async function workspaceStatus(value: Record<string, unknown>) {
  const input = statusSchema.parse(value);
  const { client } = await gptClient("gpt_structured_output");
  const status = await client.getRequestStatus(input.requestId);
  const result = status.result ?? {};
  const attachments = Array.isArray(result.attachments)
    ? result.attachments.filter(isRecord).map((item) => ({
      ...(typeof item.id === "string" ? { id: item.id } : {}),
      filename: typeof item.filename === "string" ? item.filename : "GPT 交付文件",
      ...(typeof item.download_url === "string" ? { downloadUrl: item.download_url } : {}),
      ...(typeof item.mime_type === "string" ? { mimeType: item.mime_type } : {})
    }))
    : [];
  return {
    taskId: input.taskId,
    requestId: status.requestId,
    status: status.status,
    ...(typeof result.message === "string" ? { message: result.message } : {}),
    attachments,
    ...(status.providerThreadId ? { providerThreadId: status.providerThreadId } : {}),
    ...(status.errorType ? { errorType: status.errorType } : {})
  };
}

async function gptClient(capability: string) {
  const channel = await resolveApiChannel("gpt_fastapi", capability);
  if (!channel?.apiKey) throw new Error("GPT-FastAPI 渠道未配置或未启用");
  const agentId = typeof channel.config.agentId === "string" ? channel.config.agentId.trim() : "";
  if (!agentId) throw new Error("GPT-FastAPI 渠道缺少远端 Agent ID");
  return {
    agentId,
    client: new GptFastApiClient({
      channelId: channel.id,
      baseUrl: channel.baseUrl,
      apiKey: channel.apiKey,
      agentId,
      taskMachine: "agenthub-mcp-gateway",
      taskName: "gpt_workspace",
      timeoutMs: 30_000,
      imageTimeoutMs: 480_000
    })
  };
}

async function loadFiles(refs: z.infer<typeof fileSchema>[]) {
  const uploadStorage = new LocalObjectStorageAdapter(process.env.UPLOAD_STORAGE_PATH);
  const artifactStorage = new LocalObjectStorageAdapter();
  const files: Array<{ filename: string; mimeType: string; bytes: Uint8Array }> = [];
  let total = 0;
  for (const ref of refs) {
    const storage = ref.source === "upload" ? uploadStorage : artifactStorage;
    const metadata = await storage.metadata(ref.storageKey);
    if (metadata.size > 25 * 1024 * 1024 || total + metadata.size > 80 * 1024 * 1024) throw new Error(`附件过大：${ref.filename}`);
    const file = await storage.get(ref.storageKey);
    files.push({ filename: ref.filename, mimeType: ref.mimeType || file.contentType, bytes: file.bytes });
    total += file.bytes.byteLength;
  }
  return files;
}

function planSteps(prompt: string, hasFiles: boolean) {
  const steps = ["任务理解"];
  if (hasFiles) steps.push("附件上传与分析");
  if (/调研|研究|行业|市场|竞品|趋势|新闻|最新|搜索|来源|research|search/i.test(prompt)) steps.push("联网调研");
  if (/生成.{0,4}(图片|海报|视觉|效果图)|图片生成|出图|image/i.test(prompt)) steps.push("视觉生成");
  steps.push("综合撰写", "可视化交付");
  return steps;
}

function toolDefinitions() {
  return [
    { name: "gpt_workspace_submit", description: "提交一次 GPT 工作台任务；自动规划附件、调研、生成与交付步骤，返回可轮询的 requestId。", inputSchema: { type: "object", required: ["projectId", "runId", "nodeRunId", "title", "prompt", "files"], additionalProperties: false } },
    { name: "gpt_workspace_status", description: "查询已提交 GPT 工作台任务的真实状态和结果；不会重复提交。", inputSchema: { type: "object", required: ["taskId", "requestId"], additionalProperties: false } }
  ];
}

function authorized(request: Request) {
  const expected = process.env.AGENTHUB_MCP_TOKEN ?? "";
  const actual = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || expected.length !== actual.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

function rpcResult(id: JsonRpcRequest["id"], result: unknown) { return { jsonrpc: "2.0", id, result }; }
function rpcError(id: JsonRpcRequest["id"], code: number, message: string) { return { jsonrpc: "2.0", id, error: { code, message } }; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
