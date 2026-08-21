import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { generateImage, Output, streamText } from "ai";
import { z } from "zod";
import { fetchWithResolvedIpv4 } from "./network";

export { fetchWithResolvedIpv4 } from "./network";

export type LogicalModelPolicy = "manager_frontier" | "planner_frontier" | "research_standard" | "utility_fast" | "image_default";
export type ModelProvider = "openai" | "anthropic" | "ollama";
export type ModelRoute = { provider: ModelProvider; modelId: string; config?: Record<string, unknown> };
export type ModelStreamEvent = {
  type: "status" | "thinking" | "output";
  provider: ModelProvider;
  modelId: string;
  delta?: string;
  status?: "started" | "repairing" | "completed";
};

export type ModelResult<T> = {
  data: T;
  provider: ModelProvider;
  modelId: string;
  latencyMs: number;
  usage: { inputTokens: number; outputTokens: number };
  isMock: false;
  structuredFallbackApplied: false;
};

export class StructuredOutputError extends Error {
  readonly provider: ModelProvider;
  readonly modelId: string;
  readonly latencyMs: number;
  readonly usage: { inputTokens: number; outputTokens: number };

  constructor(message: string, details: {
    provider: ModelProvider;
    modelId: string;
    latencyMs: number;
    usage: { inputTokens: number; outputTokens: number };
  }) {
    super(message);
    this.name = "StructuredOutputError";
    this.provider = details.provider;
    this.modelId = details.modelId;
    this.latencyMs = details.latencyMs;
    this.usage = details.usage;
  }
}

export type StructuredInput<T> = {
  policyKey: LogicalModelPolicy;
  route?: ModelRoute;
  schema: z.ZodType<T>;
  systemPrompt: string;
  taskPrompt: string;
  maxOutputTokens?: number;
  onStream?: (event: ModelStreamEvent) => void | Promise<void>;
};

export interface ModelAdapter {
  generateStructured<T>(input: StructuredInput<T>): Promise<ModelResult<T>>;
}

const policies: Record<Exclude<LogicalModelPolicy, "image_default">, ModelRoute> = {
  manager_frontier: { provider: "openai", modelId: process.env.OPENAI_MANAGER_MODEL ?? "gpt-5.6-sol" },
  planner_frontier: { provider: "openai", modelId: process.env.OPENAI_PLANNER_MODEL ?? "gpt-5.6-sol" },
  research_standard: { provider: "openai", modelId: process.env.OPENAI_RESEARCH_MODEL ?? "gpt-5.6-terra" },
  utility_fast: { provider: "openai", modelId: process.env.OPENAI_UTILITY_MODEL ?? "gpt-5.6-luna" }
};

export class RealModelAdapter implements ModelAdapter {
  async generateStructured<T>(input: StructuredInput<T>): Promise<ModelResult<T>> {
    if (input.policyKey === "image_default" && !input.route) throw new Error("图片模型必须通过图像生成能力调用");
    const route = input.route ?? policies[input.policyKey as Exclude<LogicalModelPolicy, "image_default">];
    if (!route) throw new Error(`模型路由不存在：${input.policyKey}`);
    validateRoute(route);
    const started = Date.now();
    await emit(input, route, { type: "status", status: "started" });

    const maxAttempts = Math.min(4, Math.max(2, numberConfig(route.config?.structuredAttempts, 3)));
    const usage = { inputTokens: 0, outputTokens: 0 };
    let previousContent = "";
    let issues: unknown = "模型未返回可校验结果";
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (attempt > 1) await emit(input, route, { type: "status", status: "repairing" });
      const taskPrompt = attempt === 1 ? input.taskPrompt : buildRepairPrompt(input, previousContent, issues, attempt);
      const maxOutputTokens = retryOutputTokenBudget(input.maxOutputTokens, previousContent, issues, attempt, route);
      const response = await requestStructured({ ...input, taskPrompt, ...(maxOutputTokens ? { maxOutputTokens } : {}) }, route, attempt > 1);
      usage.inputTokens += response.inputTokens;
      usage.outputTokens += response.outputTokens;
      previousContent = response.content;
      const parsed = safeValidate(input.schema, response.content);
      if (parsed.success) {
        await emit(input, route, { type: "status", status: "completed" });
        return modelResult(parsed.data, route, started, usage.inputTokens, usage.outputTokens);
      }
      issues = parsed.issues;
    }
    throw new StructuredOutputError(
      `${route.provider}/${route.modelId} 连续 ${maxAttempts} 次未返回合格结构化结果：${formatIssues(issues)}`,
      { provider: route.provider, modelId: route.modelId, latencyMs: Date.now() - started, usage }
    );
  }
}

function retryOutputTokenBudget(baseBudget: number | undefined, previousContent: string, issues: unknown, attempt: number, route: ModelRoute) {
  if (!baseBudget || attempt === 1 || !isLikelyTruncatedJson(previousContent, issues)) return baseBudget;
  const configuredLimit = numberConfig(route.config?.maxOutputTokens, 32_000);
  return Math.min(configuredLimit, 32_000, baseBudget * attempt);
}

function isLikelyTruncatedJson(content: string, issues: unknown) {
  if (!String(issues).includes("模型未返回合法 JSON")) return false;
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "");
  const start = trimmed.indexOf("{");
  if (start < 0) return false;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < trimmed.length; index += 1) {
    const character = trimmed[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
    } else if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") depth -= 1;
  }
  return depth > 0 || inString || escaped;
}

function buildRepairPrompt<T>(input: StructuredInput<T>, previousContent: string, issues: unknown, attempt: number) {
  return `${input.taskPrompt}\n\n这是第 ${attempt} 次结构修复。上一次结果未通过校验，请只返回修正后的完整 JSON 根对象。必须保留目标 Schema 的全部字段，不得添加包装层；字符串最小长度、数组最少项数和枚举值也必须逐项满足。优先扩写或补齐校验错误指出的字段，不得缩短已经合格的内容。\n目标 JSON Schema：${JSON.stringify(z.toJSONSchema(input.schema))}\n校验错误：${JSON.stringify(issues)}\n上一次输出：${previousContent}`;
}

function requestStructured<T>(input: StructuredInput<T>, route: ModelRoute, repairing: boolean) {
  if (route.provider === "ollama") return requestOllamaStructured(input, route, repairing);
  if (route.provider === "openai" && ["json_schema", "json_object"].includes(String(route.config?.structuredMode ?? ""))) return requestOpenAIChatStructured(input, route, repairing);
  return requestCompatibleStructured(input, route, repairing);
}

async function requestOpenAIChatStructured<T>(input: StructuredInput<T>, route: ModelRoute, repairing: boolean) {
  const apiKey = apiKeyForRoute(route, openAITextApiKey());
  if (!apiKey) throw new Error("当前 OpenAI 兼容渠道没有配置 API Key");
  const rawBaseUrl = String(route.config?.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1");
  const baseUrl = rawBaseUrl.trim().replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
  const endpoint = `${baseUrl}/chat/completions`;
  const schema = z.toJSONSchema(input.schema);
  const structuredMode = String(route.config?.structuredMode) === "json_object" ? "json_object" : "json_schema";
  const streamStructured = route.config?.streamStructured !== false;
  const thinkingType = ["enabled", "disabled", "auto"].includes(String(route.config?.thinkingType ?? ""))
    ? String(route.config?.thinkingType)
    : "";
  const response = await (preferIPv4(endpoint) ? fetchWithResolvedIpv4 : fetch)(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: route.modelId,
      messages: [
        { role: "system", content: `${input.systemPrompt}\n你必须只返回合法 JSON，不得包含 Markdown 代码围栏。目标 JSON Schema：${JSON.stringify(schema)}` },
        { role: "user", content: input.taskPrompt }
      ],
      temperature: numberConfig(route.config?.temperature, 0),
      ...(input.maxOutputTokens ? { max_tokens: input.maxOutputTokens } : {}),
      ...(thinkingType ? { thinking: { type: thinkingType } } : {}),
      ...(streamStructured ? { stream: true, stream_options: { include_usage: true } } : {}),
      response_format: structuredMode === "json_schema"
        ? { type: "json_schema", json_schema: { name: "agenthub_result", strict: true, schema } }
        : { type: "json_object" }
    }),
    signal: AbortSignal.timeout(numberConfig(route.config?.timeoutMs, Number(process.env.MODEL_REQUEST_TIMEOUT_MS ?? 300_000)))
  });
  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`${route.provider}/${route.modelId} 结构化调用失败（${response.status}）：${errorBody.slice(0, 500)}`);
  }
  if (streamStructured && response.body && response.headers.get("content-type")?.includes("text/event-stream")) {
    return readOpenAIChatStructuredStream(response, input, route, repairing);
  }
  const raw = await response.text();
  let payload: OpenAIChatResponse;
  try { payload = JSON.parse(raw) as OpenAIChatResponse; }
  catch { throw new Error(`${route.provider}/${route.modelId} 返回了无法解析的响应包`); }
  const message = payload.choices?.[0]?.message;
  if (message?.reasoning_content) await emit(input, route, { type: "thinking", delta: message.reasoning_content });
  const content = typeof message?.content === "string" ? message.content : "";
  if (!content.trim()) throw new Error(`${route.provider}/${route.modelId} 未返回文本内容${repairing ? "（修复阶段）" : ""}`);
  await emit(input, route, { type: "output", delta: content });
  return { content, inputTokens: payload.usage?.prompt_tokens ?? 0, outputTokens: payload.usage?.completion_tokens ?? 0 };
}

type OpenAIChatResponse = {
  choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

type OpenAIChatStreamChunk = {
  choices?: Array<{ delta?: { content?: string | null; reasoning_content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
};

async function readOpenAIChatStructuredStream<T>(response: Response, input: StructuredInput<T>, route: ModelRoute, repairing: boolean) {
  if (!response.body) throw new Error(`${route.provider}/${route.modelId} 未返回可读取的流`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let inputTokens = 0;
  let outputTokens = 0;
  const consumeLine = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let chunk: OpenAIChatStreamChunk;
    try { chunk = JSON.parse(data) as OpenAIChatStreamChunk; }
    catch { return; }
    if (chunk.error?.message) throw new Error(`${route.provider}/${route.modelId} 流式调用失败：${chunk.error.message}`);
    if (chunk.usage) {
      inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
      outputTokens = chunk.usage.completion_tokens ?? outputTokens;
    }
    const delta = chunk.choices?.[0]?.delta;
    if (delta?.reasoning_content) await emit(input, route, { type: "thinking", delta: delta.reasoning_content });
    if (delta?.content) {
      content += delta.content;
      await emit(input, route, { type: "output", delta: delta.content });
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) await consumeLine(line);
    if (done) break;
  }
  if (buffer.trim()) await consumeLine(buffer);
  if (!content.trim()) throw new Error(`${route.provider}/${route.modelId} 未返回文本内容${repairing ? "（修复阶段）" : ""}`);
  return { content, inputTokens, outputTokens };
}

async function requestCompatibleStructured<T>(input: StructuredInput<T>, route: ModelRoute, repairing: boolean) {
  const model = route.provider === "anthropic"
    ? anthropicProvider(route)(route.modelId)
    : openAIProvider(route.config?.baseUrl, apiKeyForRoute(route, openAITextApiKey()))(route.modelId);
  const result = streamText({
    model,
    system: `${input.systemPrompt}\n你必须只返回合法 JSON，不得包含 Markdown 代码围栏。`,
    prompt: input.taskPrompt,
    output: Output.object({ schema: input.schema }),
    temperature: numberConfig(route.config?.temperature, 0),
    maxRetries: 1,
    ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
    abortSignal: AbortSignal.timeout(numberConfig(route.config?.timeoutMs, Number(process.env.MODEL_REQUEST_TIMEOUT_MS ?? 180_000)))
  });
  let content = "";
  let inputTokens = 0;
  let outputTokens = 0;
  for await (const part of result.fullStream) {
    if (part.type === "text-delta") {
      content += part.text;
      await emit(input, route, { type: "output", delta: part.text });
    } else if (part.type === "reasoning-delta") {
      await emit(input, route, { type: "thinking", delta: part.text });
    } else if (part.type === "finish-step") {
      inputTokens += part.usage.inputTokens ?? 0;
      outputTokens += part.usage.outputTokens ?? 0;
    } else if (part.type === "error") {
      throw new Error(`${route.provider}/${route.modelId} 流式调用失败：${String(part.error)}`);
    }
  }
  if (!content.trim()) {
    try {
      content = JSON.stringify(await result.output);
      if (content) await emit(input, route, { type: "output", delta: content });
    } catch (error) {
      const rawText = isRecord(error) && typeof error.text === "string" ? error.text : "";
      if (rawText.trim()) content = rawText;
      else throw error;
    }
  }
  if (!content.trim()) throw new Error(`${route.provider}/${route.modelId} 未返回文本内容${repairing ? "（修复阶段）" : ""}`);
  return { content, inputTokens, outputTokens };
}

async function requestOllamaStructured<T>(input: StructuredInput<T>, route: ModelRoute, repairing: boolean) {
  const baseUrl = String(route.config?.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw new Error("当前员工选择了 Ollama，但没有配置 OLLAMA_BASE_URL");
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: route.modelId,
      messages: [
        { role: "system", content: `${input.systemPrompt}\n只返回符合 JSON Schema 的 JSON，不要解释，不要使用 Markdown 代码围栏。` },
        { role: "user", content: input.taskPrompt }
      ],
      stream: true,
      think: route.config?.thinking === true,
      format: z.toJSONSchema(input.schema),
      options: {
        temperature: numberConfig(route.config?.temperature, 0),
        num_predict: input.maxOutputTokens ?? numberConfig(route.config?.numPredict, Number(process.env.OLLAMA_NUM_PREDICT ?? 4096))
      }
    }),
    signal: AbortSignal.timeout(numberConfig(route.config?.timeoutMs, Number(process.env.OLLAMA_REQUEST_TIMEOUT_MS ?? 180_000)))
  });
  if (!response.ok) throw new Error(`Ollama 调用失败（${response.status}）：${(await response.text()).slice(0, 500)}`);
  if (!response.body) throw new Error("Ollama 未返回可读取的流");

  let content = "";
  let inputTokens = 0;
  let outputTokens = 0;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  const processLine = async (line: string) => {
    if (!line.trim()) return;
    const chunk = JSON.parse(line) as OllamaStreamChunk;
    const thinking = chunk.message?.thinking ?? "";
    const output = chunk.message?.content ?? "";
    if (thinking) await emit(input, route, { type: "thinking", delta: thinking });
    if (output) {
      content += output;
      await emit(input, route, { type: "output", delta: output });
    }
    inputTokens = chunk.prompt_eval_count ?? inputTokens;
    outputTokens = chunk.eval_count ?? outputTokens;
    if (chunk.error) throw new Error(`Ollama 流式调用失败：${chunk.error}`);
  };
  while (true) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      await processLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
    if (done) break;
  }
  await processLine(buffer);
  const embedded = extractEmbeddedThinking(content);
  if (embedded.thinking) await emit(input, route, { type: "thinking", delta: embedded.thinking });
  content = embedded.content;
  if (!content.trim()) throw new Error(`Ollama 未返回可解析内容${repairing ? "（修复阶段）" : ""}`);
  return { content, inputTokens, outputTokens };
}

type OllamaStreamChunk = {
  message?: { content?: string; thinking?: string };
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
};

function extractEmbeddedThinking(value: string) {
  const matches = [...value.matchAll(/<think>([\s\S]*?)<\/think>/gi)];
  return {
    thinking: matches.map((match) => match[1]?.trim()).filter(Boolean).join("\n"),
    content: value.replace(/<think>[\s\S]*?<\/think>/gi, "").trim()
  };
}

function safeValidate<T>(schema: z.ZodType<T>, text: string): { success: true; data: T } | { success: false; issues: unknown } {
  try {
    const parsed = parseJsonPayload(text);
    const validated = schema.safeParse(parsed);
    if (validated.success) return { success: true, data: validated.data };
    const nestedMatches = findNestedSchemaMatches(schema, parsed);
    if (nestedMatches.length === 1) return { success: true, data: nestedMatches[0]! };
    return { success: false, issues: nestedMatches.length > 1 ? "模型返回了多个符合 Schema 的候选对象，无法确定唯一结果" : validated.error.issues };
  } catch (error) {
    return { success: false, issues: error instanceof Error ? error.message : String(error) };
  }
}

function findNestedSchemaMatches<T>(schema: z.ZodType<T>, value: unknown): T[] {
  const matches: T[] = [];
  const visited = new Set<object>();
  const visit = (candidate: unknown, depth: number) => {
    if (depth > 8 || typeof candidate !== "object" || candidate === null || visited.has(candidate)) return;
    visited.add(candidate);
    const result = schema.safeParse(candidate);
    if (result.success) matches.push(result.data);
    const children = Array.isArray(candidate) ? candidate : Object.values(candidate as Record<string, unknown>);
    for (const child of children) visit(child, depth + 1);
  };
  visit(value, 0);
  return matches;
}

function modelResult<T>(data: T, route: ModelRoute, started: number, inputTokens: number, outputTokens: number): ModelResult<T> {
  return { data, provider: route.provider, modelId: route.modelId, latencyMs: Date.now() - started, usage: { inputTokens, outputTokens }, isMock: false, structuredFallbackApplied: false };
}

async function emit<T>(input: StructuredInput<T>, route: ModelRoute, event: Pick<ModelStreamEvent, "type" | "delta" | "status">) {
  await input.onStream?.({ ...event, provider: route.provider, modelId: route.modelId });
}

function validateRoute(route: ModelRoute) {
  if (route.provider === "openai" && !apiKeyForRoute(route, openAITextApiKey())) throw new Error("当前员工选择了 OpenAI，但该渠道未配置 API Key");
  if (route.provider === "anthropic" && !apiKeyForRoute(route, process.env.ANTHROPIC_API_KEY)) throw new Error("当前员工选择了 Anthropic，但该渠道未配置 API Key");
  if (route.provider === "ollama" && !String(route.config?.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "").trim()) throw new Error("当前员工选择了 Ollama，但该渠道未配置地址");
}

function formatIssues(issues: unknown) {
  if (!Array.isArray(issues)) return String(issues);
  return issues.map((item) => {
    const issue = item as { path?: PropertyKey[]; message?: string };
    return `${issue.path?.map(String).join(".") ?? "root"}:${issue.message ?? "invalid"}`;
  }).join("；");
}

export function parseJsonPayload(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try { return JSON.parse(trimmed); } catch {
    const start = trimmed.indexOf("{");
    if (start < 0) throw new Error("模型未返回合法 JSON");
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < trimmed.length; index += 1) {
      const character = trimmed[index]!;
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          try { return JSON.parse(trimmed.slice(start, index + 1)); }
          catch { throw new Error("模型未返回合法 JSON"); }
        }
      }
    }
    throw new Error("模型未返回合法 JSON");
  }
}

function numberConfig(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createModelAdapter(_mode: "real"): ModelAdapter {
  return new RealModelAdapter();
}

export async function generateOpenAIImage(input: { prompt: string; size?: `${number}x${number}` }, route?: ModelRoute): Promise<{ bytes: Uint8Array; mediaType: string; modelId: string; isMock: false }> {
  const apiKey = route ? apiKeyForRoute(route, process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY) : process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("图片渠道未配置 API Key");
  const modelId = route?.modelId ?? process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1-mini";
  const result = await generateImage({
    model: openAIProvider(route?.config?.baseUrl ?? process.env.OPENAI_IMAGE_BASE_URL ?? process.env.OPENAI_BASE_URL, apiKey).image(modelId),
    prompt: input.prompt,
    size: input.size ?? "1536x1024",
    n: 1,
    providerOptions: { openai: { quality: process.env.OPENAI_IMAGE_QUALITY ?? "low" } },
    abortSignal: AbortSignal.timeout(Number(process.env.OPENAI_IMAGE_TIMEOUT_MS ?? 180_000))
  });
  return { bytes: result.image.uint8Array, mediaType: result.image.mediaType, modelId, isMock: false };
}

function anthropicProvider(route: ModelRoute) {
  const baseURL = typeof route.config?.baseUrl === "string" ? route.config.baseUrl.trim().replace(/\/+$/, "") : process.env.ANTHROPIC_BASE_URL;
  const apiKey = apiKeyForRoute(route, process.env.ANTHROPIC_API_KEY);
  return createAnthropic({ ...(apiKey ? { apiKey } : {}), ...(baseURL ? { baseURL } : {}) });
}

function openAIProvider(configuredBaseUrl?: unknown, apiKey = process.env.OPENAI_API_KEY) {
  const rawBaseUrl = typeof configuredBaseUrl === "string" ? configuredBaseUrl : process.env.OPENAI_BASE_URL;
  const baseURL = rawBaseUrl?.trim().replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
  const fetchImplementation = preferIPv4(baseURL) ? fetchWithResolvedIpv4 : undefined;
  return createOpenAI({ ...(apiKey ? { apiKey } : {}), ...(baseURL ? { baseURL } : {}), ...(fetchImplementation ? { fetch: fetchImplementation } : {}) });
}

function preferIPv4(baseUrl?: string) {
  if (!baseUrl) return false;
  try { return new URL(baseUrl).protocol === "https:"; } catch { return false; }
}

function openAITextApiKey() {
  return process.env.OPENAI_TEXT_API_KEY ?? process.env.OPENAI_API_KEY;
}

function apiKeyForRoute(route: ModelRoute, fallback?: string) {
  return typeof route.config?.apiKey === "string" && route.config.apiKey ? route.config.apiKey : fallback;
}
