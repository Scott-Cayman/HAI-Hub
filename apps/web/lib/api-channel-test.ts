import { getApiChannelRuntime, recordApiChannelTest } from "@agenthub/db";
import { fetchWithResolvedIpv4 } from "@agenthub/model-router";

export type ApiChannelTestMode = "connectivity" | "communication";
export type ApiChannelCapability = "text" | "vision" | "image" | "embedding" | "rerank" | "audio" | "tools" | "other" | "web_search" | "gpt_web_search" | "gpt_image_generation" | "gpt_file_read" | "gpt_knowledge_retrieval" | "gpt_structured_output";

export async function testApiChannel(id: string, mode: ApiChannelTestMode, requestedCapability?: ApiChannelCapability) {
  const channel = await getApiChannelRuntime(id);
  if (!channel) throw new Error("API 渠道不存在");
  const capability = requestedCapability ?? (channel.capabilities.includes("text") ? "text" : channel.capabilities.includes("image") ? "image" : channel.capabilities[0] as ApiChannelCapability | undefined);
  if (mode === "communication" && capability && !channel.capabilities.includes(capability)) throw new Error(`该渠道未声明“${capability}”能力`);
  const started = Date.now();
  try {
    const detail = mode === "connectivity" ? await testConnectivity(channel) : await testCommunication(channel, capability);
    const result = { status: "success", mode, ...(capability ? { capability } : {}), latencyMs: Date.now() - started, message: detail.message };
    await recordApiChannelTest(id, { ...result, models: detail.models });
    return { ...result, detail };
  } catch (error) {
    const message = safeMessage(error, channel.apiKey);
    const result = { status: "failed", mode, ...(capability ? { capability } : {}), latencyMs: Date.now() - started, message };
    await recordApiChannelTest(id, result);
    return { ...result, detail: { models: [] } };
  }
}

type RuntimeChannel = NonNullable<Awaited<ReturnType<typeof getApiChannelRuntime>>>;

async function testConnectivity(channel: RuntimeChannel) {
  const baseUrl = normalizedHttpUrl(channel.baseUrl);
  if (channel.platform === "gpt_fastapi") {
    const identityResponse = await channelFetch(joinUrl(baseUrl, "/v1/me"), { method: "GET", headers: authHeaders(channel), signal: AbortSignal.timeout(15_000), cache: "no-store" });
    const identityText = await responseText(identityResponse);
    if (!identityResponse.ok) throw new Error(`GPT-FastAPI 鉴权失败（HTTP ${identityResponse.status}）：${identityText.slice(0, 220)}`);
    const identity = safeRecord(identityText);
    const poolResponse = await channelFetch(joinUrl(baseUrl, "/v1/pool/status"), { method: "GET", headers: authHeaders(channel), signal: AbortSignal.timeout(15_000), cache: "no-store" });
    const poolText = await responseText(poolResponse);
    if (!poolResponse.ok) throw new Error(`GPT-FastAPI Worker 池检查失败（HTTP ${poolResponse.status}）：${poolText.slice(0, 220)}`);
    const pool = safeRecord(poolText);
    return { message: `GPT-FastAPI 鉴权通过（项目 ${String(identity.project_id ?? "unknown")} · Worker ${String(pool.available ?? "?")}/${String(pool.capacity ?? "?")} 可用）`, models: ["catgpt-browser"], statusCode: poolResponse.status };
  }
  if (channel.platform === "metaso") {
    const response = await metaSoSearch(channel, "请简要说明秘塔 AI 搜索是什么，并给出一个公开来源。");
    const payload = await responseText(response);
    if (!response.ok) throw new Error(`秘塔连接或鉴权失败（HTTP ${response.status}）：${payload.slice(0, 220)}`);
    const data = assertMetaSoPayload(payload);
    return { message: `秘塔连接、鉴权与真实搜索通过（${Array.isArray(data.references) ? data.references.length : 0} 个来源）`, models: ["metaso-search-v2"], statusCode: response.status };
  }
  const path = channel.platform === "ollama" ? "/api/tags" : channel.platform === "custom" ? String(channel.config.healthPath ?? "") : "/models";
  const response = await channelFetch(joinUrl(baseUrl, path), { method: "GET", headers: authHeaders(channel), signal: AbortSignal.timeout(12_000), cache: "no-store" });
  const payload = await responseText(response);
  if (!response.ok) throw new Error(`连接或鉴权失败（HTTP ${response.status}）：${payload.slice(0, 220)}`);
  const models = extractModels(payload, channel.platform);
  return { message: models.length ? `连接与鉴权通过，发现 ${models.length} 个模型` : `连接与鉴权通过（HTTP ${response.status}）`, models: models.slice(0, 200), statusCode: response.status };
}

async function testCommunication(channel: RuntimeChannel, capability?: ApiChannelCapability) {
  const baseUrl = normalizedHttpUrl(channel.baseUrl);
  const model = modelForCapability(channel, capability);
  if (!model && channel.platform !== "custom" && channel.platform !== "gpt_fastapi" && channel.platform !== "metaso") throw new Error("请先配置测试模型");
  let response: Response;
  if (channel.platform === "gpt_fastapi") {
    response = await channelFetch(joinUrl(baseUrl, "/v1/pool/status"), { method: "GET", headers: authHeaders(channel), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } else if (channel.platform === "metaso") {
    response = await metaSoSearch(channel, "请搜索 AgentHub 多智能体工作流的公开资料，并简要回答且保留来源。");
  } else if (channel.platform === "ollama") {
    response = await channelFetch(joinUrl(baseUrl, "/api/chat"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, messages: [{ role: "user", content: "只回复 OK" }], stream: false, think: false, options: { temperature: 0, num_predict: 8 } }), signal: AbortSignal.timeout(45_000) });
  } else if (channel.platform === "anthropic") {
    response = await channelFetch(joinUrl(baseUrl, "/messages"), { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", ...authHeaders(channel) }, body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "Reply only OK" }] }), signal: AbortSignal.timeout(45_000) });
  } else if (channel.platform === "openai" && capability === "image") {
    response = await channelFetch(joinUrl(baseUrl, "/images/generations"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, prompt: "A single small blue circle centered on a plain white background", n: 1, size: "1024x1024" }), signal: AbortSignal.timeout(180_000) });
  } else if (channel.platform === "openai" && capability === "vision") {
    response = await channelFetch(joinUrl(baseUrl, "/chat/completions"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: "Reply only BLUE if the image contains blue." }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADAgH/5ncLrgAAAABJRU5ErkJggg==" } }] }], temperature: 0, max_tokens: 8 }), signal: AbortSignal.timeout(60_000) });
  } else if (channel.platform === "openai" && capability === "embedding") {
    response = await channelFetch(joinUrl(baseUrl, "/embeddings"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, input: "AgentHub API channel validation" }), signal: AbortSignal.timeout(45_000) });
  } else if (channel.platform === "openai") {
    response = await channelFetch(joinUrl(baseUrl, "/chat/completions"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply only OK" }], temperature: 0, max_tokens: 8 }), signal: AbortSignal.timeout(45_000) });
  } else {
    const testPath = String(channel.config.testPath ?? channel.config.healthPath ?? "");
    response = await channelFetch(joinUrl(baseUrl, testPath), { method: String(channel.config.testMethod ?? "GET"), headers: authHeaders(channel), signal: AbortSignal.timeout(20_000) });
  }
  const payload = await responseText(response);
  if (!response.ok) throw new Error(`真实通信失败（HTTP ${response.status}）：${payload.slice(0, 220)}`);
  if (channel.platform === "metaso") {
    const data = assertMetaSoPayload(payload);
    return { message: `秘塔真实联网搜索通过（${Array.isArray(data.references) ? data.references.length : 0} 个来源）`, models: ["metaso-search-v2"], statusCode: response.status };
  }
  return { message: `真实通信通过（${channel.platform === "gpt_fastapi" ? "GPT-FastAPI Worker 池" : model || channel.name} · HTTP ${response.status}）`, models: model ? [model] : channel.platform === "gpt_fastapi" ? ["catgpt-browser"] : [], statusCode: response.status };
}

function metaSoSearch(channel: RuntimeChannel, question: string) {
  const baseUrl = normalizedHttpUrl(channel.baseUrl);
  const endpoint = /\/api\/open\/search\/v2$/i.test(baseUrl) ? baseUrl : joinUrl(baseUrl, "/api/open/search/v2");
  return channelFetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders(channel) },
    body: JSON.stringify({ question, stream: false, lang: "zh", needHighlight: false }),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store"
  });
}

function assertMetaSoPayload(payload: string) {
  const envelope = safeRecord(payload);
  const errCode = Number(envelope.errCode ?? Number.NaN);
  if (Number.isFinite(errCode) && errCode !== 0) throw new Error(`秘塔 API 返回错误码 ${errCode}：${String(envelope.errMsg ?? "未知错误")}`);
  const data = isRecord(envelope.data) ? envelope.data : {};
  if (!String(data.text ?? "").trim()) throw new Error("秘塔 API 未返回搜索正文");
  return data;
}

function modelForCapability(channel: RuntimeChannel, capability?: string) {
  const models = isRecord(channel.config.models) ? channel.config.models : {};
  const configured = capability && typeof models[capability] === "string" ? String(models[capability]).trim() : "";
  return configured || channel.defaultModel?.trim();
}

function authHeaders(channel: RuntimeChannel): Record<string, string> {
  if (channel.authType === "none") return {};
  if (!channel.apiKey) throw new Error("该渠道尚未配置 API Key");
  if (channel.authType === "x-api-key") return { "x-api-key": channel.apiKey };
  if (channel.authType === "api-key-header") return { [channel.authHeaderName || "x-api-key"]: channel.apiKey };
  return { authorization: `Bearer ${channel.apiKey}` };
}

function normalizedHttpUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error("服务地址只支持 HTTP 或 HTTPS");
  return url.toString().replace(/\/+$/, "");
}

function joinUrl(baseUrl: string, path: string) {
  if (!path) return baseUrl;
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function channelFetch(input: string, init: RequestInit) {
  const useIpv4 = new URL(input).protocol === "https:";
  return useIpv4 ? fetchWithResolvedIpv4(input, init) : fetch(input, init);
}

async function responseText(response: Response) {
  const text = await response.text();
  return text.slice(0, 2_000_000);
}

function safeRecord(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function extractModels(payload: string, platform: string): string[] {
  try {
    const parsed = JSON.parse(payload) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string; model?: string }> };
    if (platform === "ollama") return (parsed.models ?? []).map((item) => String(item.model ?? item.name ?? "")).filter(Boolean);
    return (parsed.data ?? []).map((item) => String(item.id ?? "")).filter(Boolean);
  } catch { return []; }
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

function safeMessage(error: unknown, secret: string | null) {
  const message = error instanceof Error ? error.message : String(error);
  return secret ? message.replaceAll(secret, "[REDACTED]").slice(0, 500) : message.slice(0, 500);
}
