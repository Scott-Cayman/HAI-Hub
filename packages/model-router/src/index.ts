import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { generateImage, generateText } from "ai";
import { z } from "zod";

export type LogicalModelPolicy = "manager_frontier" | "planner_frontier" | "research_standard" | "utility_fast" | "image_default";
export type ModelProvider = "openai" | "anthropic" | "ollama";
export type ModelRoute = { provider: ModelProvider; modelId: string; config?: Record<string, unknown> };

export type ModelResult<T> = {
  data: T;
  provider: ModelProvider | "mock";
  modelId: string;
  latencyMs: number;
  usage: { inputTokens: number; outputTokens: number };
  isMock: boolean;
  structuredFallbackApplied: boolean;
};

type StructuredInput<T> = {
  policyKey: LogicalModelPolicy;
  route?: ModelRoute;
  schema: z.ZodType<T>;
  systemPrompt: string;
  taskPrompt: string;
  mockValue: T;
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

export class MockModelAdapter implements ModelAdapter {
  async generateStructured<T>(input: StructuredInput<T>): Promise<ModelResult<T>> {
    return { data: input.schema.parse(input.mockValue), provider: "mock", modelId: input.route?.modelId ?? input.policyKey, latencyMs: 120, usage: { inputTokens: 0, outputTokens: 0 }, isMock: true, structuredFallbackApplied: false };
  }
}

export class RealModelAdapter implements ModelAdapter {
  async generateStructured<T>(input: StructuredInput<T>): Promise<ModelResult<T>> {
    if (input.policyKey === "image_default" && !input.route) throw new Error("图片模型请通过 ImageGenerationCapability 调用");
    const route = input.route ?? policies[input.policyKey as Exclude<LogicalModelPolicy, "image_default">];
    if (!route) throw new Error(`模型路由不存在：${input.policyKey}`);
    if (route.provider === "ollama") return generateOllamaStructured(input, route);
    if (route.provider === "openai" && !apiKeyForRoute(route, openAITextApiKey())) throw new Error("当前员工选择了 OpenAI，但该渠道未配置 API Key");
    if (route.provider === "anthropic" && !apiKeyForRoute(route, process.env.ANTHROPIC_API_KEY)) throw new Error("当前员工选择了 Anthropic，但该渠道未配置 API Key");
    const started = Date.now();
    const model = route.provider === "anthropic" ? anthropicProvider(route)(route.modelId) : openAIProvider(route.config?.baseUrl, apiKeyForRoute(route, openAITextApiKey()))(route.modelId);
    const result = await generateText({
      model,
      system: `${input.systemPrompt}\n你必须只返回合法 JSON，不得包含 Markdown 代码围栏。`,
      prompt: input.taskPrompt
    });
    return {
      data: input.schema.parse(parseJsonPayload(result.text)),
      provider: route.provider,
      modelId: route.modelId,
      latencyMs: Date.now() - started,
      usage: { inputTokens: result.usage.inputTokens ?? 0, outputTokens: result.usage.outputTokens ?? 0 },
      isMock: false,
      structuredFallbackApplied: false
    };
  }
}

async function generateOllamaStructured<T>(input: StructuredInput<T>, route: ModelRoute): Promise<ModelResult<T>> {
  const baseUrl = String(route.config?.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl) throw new Error("当前员工选择了 Ollama，但 OLLAMA_BASE_URL 未配置");
  const started = Date.now();
  const schema = z.toJSONSchema(input.schema);
  const initialMessages = [
    { role: "system", content: `${input.systemPrompt}\n只返回符合 JSON Schema 的 JSON，不要解释，不要使用 Markdown 代码围栏。所有字段的类型必须与 Schema 完全一致。` },
    { role: "user", content: input.taskPrompt }
  ];
  const first = await requestOllama(baseUrl, route, schema, initialMessages);
  let parsed: unknown;
  let issues: unknown;
  try {
    parsed = parseJsonPayload(first.content);
    const validated = input.schema.safeParse(parsed);
    if (validated.success) return ollamaResult(validated.data, route.modelId, started, first.inputTokens, first.outputTokens, false);
    issues = validated.error.issues;
  } catch (error) {
    issues = error instanceof Error ? error.message : String(error);
  }
  const repair = await requestOllama(baseUrl, route, schema, [
    ...initialMessages,
    { role: "assistant", content: first.content },
    { role: "user", content: `上一个 JSON 不符合 Schema。请只返回修正后的完整 JSON。校验错误：${JSON.stringify(issues)}` }
  ]);
  let repairValue: unknown;
  try { repairValue = parseJsonPayload(repair.content); } catch { repairValue = {}; }
  const repaired = input.schema.safeParse(repairValue);
  if (repaired.success) return ollamaResult(repaired.data, route.modelId, started, first.inputTokens + repair.inputTokens, first.outputTokens + repair.outputTokens, false);
  const merged = input.schema.safeParse(mergeStructuredFallback(mergeStructuredFallback(input.mockValue, parsed), repairValue));
  if (merged.success) return ollamaResult(merged.data, route.modelId, started, first.inputTokens + repair.inputTokens, first.outputTokens + repair.outputTokens, true);
  const safeFallback = input.schema.safeParse(input.mockValue);
  if (safeFallback.success) return ollamaResult(safeFallback.data, route.modelId, started, first.inputTokens + repair.inputTokens, first.outputTokens + repair.outputTokens, true);
  throw new Error(`Ollama 连续两次未满足结构化输出：${repaired.error.issues.map((item) => `${item.path.join(".")}:${item.message}`).join("；")}`);
}

async function requestOllama(baseUrl: string, route: ModelRoute, schema: unknown, messages: Array<{ role: string; content: string }>) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: route.modelId,
      messages,
      stream: false,
      think: route.config?.thinking === true,
      format: schema,
      options: {
        temperature: numberConfig(route.config?.temperature, 0),
        num_predict: numberConfig(route.config?.numPredict, Number(process.env.OLLAMA_NUM_PREDICT ?? 2048))
      }
    }),
    signal: AbortSignal.timeout(Number(process.env.OLLAMA_REQUEST_TIMEOUT_MS ?? 120_000))
  });
  if (!response.ok) throw new Error(`Ollama 调用失败（${response.status}）：${(await response.text()).slice(0, 500)}`);
  const result = await response.json() as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
  if (!result.message?.content) throw new Error("Ollama 未返回可解析内容");
  return { content: result.message.content, inputTokens: result.prompt_eval_count ?? 0, outputTokens: result.eval_count ?? 0 };
}

function ollamaResult<T>(data: T, modelId: string, started: number, inputTokens: number, outputTokens: number, structuredFallbackApplied: boolean): ModelResult<T> {
  return {
    data,
    provider: "ollama",
    modelId,
    latencyMs: Date.now() - started,
    usage: { inputTokens, outputTokens },
    isMock: false,
    structuredFallbackApplied
  };
}

function mergeStructuredFallback(base: unknown, candidate: unknown): unknown {
  if (Array.isArray(base)) {
    if (!Array.isArray(candidate)) return base;
    const template = base[0];
    if (template === undefined) return candidate;
    const compatible = candidate.filter((item) => sameStructuredType(template, item));
    return compatible.length ? compatible : base;
  }
  if (isRecord(base)) {
    const source = isRecord(candidate) ? candidate : {};
    return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, mergeStructuredFallback(value, source[key])]));
  }
  return typeof candidate === typeof base && candidate !== null ? candidate : base;
}

function sameStructuredType(template: unknown, candidate: unknown): boolean {
  if (Array.isArray(template)) return Array.isArray(candidate);
  if (isRecord(template)) return isRecord(candidate);
  return candidate !== null && typeof candidate === typeof template;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJsonPayload(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try { return JSON.parse(trimmed); } catch {
    for (let start = trimmed.indexOf("{"); start >= 0; start = trimmed.indexOf("{", start + 1)) {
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
            try { return JSON.parse(trimmed.slice(start, index + 1)); } catch { break; }
          }
        }
      }
    }
    throw new Error("模型未返回合法 JSON");
  }
}

function numberConfig(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function createModelAdapter(mode: "mock" | "real" | "hybrid"): ModelAdapter {
  return mode === "mock" ? new MockModelAdapter() : new RealModelAdapter();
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
  return createOpenAI({
    ...(apiKey ? { apiKey } : {}),
    ...(baseURL ? { baseURL } : {})
  });
}

function openAITextApiKey() {
  return process.env.OPENAI_TEXT_API_KEY ?? process.env.OPENAI_API_KEY;
}

function apiKeyForRoute(route: ModelRoute, fallback?: string) {
  return typeof route.config?.apiKey === "string" && route.config.apiKey ? route.config.apiKey : fallback;
}
