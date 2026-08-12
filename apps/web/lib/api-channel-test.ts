import { getApiChannelRuntime, recordApiChannelTest } from "@agenthub/db";

export type ApiChannelTestMode = "connectivity" | "communication";

export async function testApiChannel(id: string, mode: ApiChannelTestMode) {
  const channel = await getApiChannelRuntime(id);
  if (!channel) throw new Error("API 渠道不存在");
  const started = Date.now();
  try {
    const detail = mode === "connectivity" ? await testConnectivity(channel) : await testCommunication(channel);
    const result = { status: "success", mode, latencyMs: Date.now() - started, message: detail.message };
    await recordApiChannelTest(id, result);
    return { ...result, detail };
  } catch (error) {
    const message = safeMessage(error, channel.apiKey);
    const result = { status: "failed", mode, latencyMs: Date.now() - started, message };
    await recordApiChannelTest(id, result);
    return { ...result, detail: { models: [] } };
  }
}

type RuntimeChannel = NonNullable<Awaited<ReturnType<typeof getApiChannelRuntime>>>;

async function testConnectivity(channel: RuntimeChannel) {
  const baseUrl = normalizedHttpUrl(channel.baseUrl);
  const path = channel.platform === "ollama" ? "/api/tags" : channel.platform === "custom" ? String(channel.config.healthPath ?? "") : "/models";
  const response = await fetch(joinUrl(baseUrl, path), { method: "GET", headers: authHeaders(channel), signal: AbortSignal.timeout(12_000), cache: "no-store" });
  const payload = await responseText(response);
  if (!response.ok) throw new Error(`连接或鉴权失败（HTTP ${response.status}）：${payload.slice(0, 220)}`);
  const models = extractModels(payload, channel.platform);
  return { message: models.length ? `连接与鉴权通过，发现 ${models.length} 个模型` : `连接与鉴权通过（HTTP ${response.status}）`, models: models.slice(0, 20), statusCode: response.status };
}

async function testCommunication(channel: RuntimeChannel) {
  const baseUrl = normalizedHttpUrl(channel.baseUrl);
  const model = channel.defaultModel?.trim();
  if (!model && channel.platform !== "custom") throw new Error("请先配置测试模型");
  let response: Response;
  if (channel.platform === "ollama") {
    response = await fetch(joinUrl(baseUrl, "/api/chat"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, messages: [{ role: "user", content: "只回复 OK" }], stream: false, think: false, options: { temperature: 0, num_predict: 8 } }), signal: AbortSignal.timeout(45_000) });
  } else if (channel.platform === "anthropic") {
    response = await fetch(joinUrl(baseUrl, "/messages"), { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", ...authHeaders(channel) }, body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "Reply only OK" }] }), signal: AbortSignal.timeout(45_000) });
  } else if (channel.platform === "openai" && channel.capabilities.includes("image") && !channel.capabilities.includes("text")) {
    response = await fetch(joinUrl(baseUrl, "/images/generations"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, prompt: "A single small blue circle centered on a plain white background", n: 1, size: "1024x1024" }), signal: AbortSignal.timeout(180_000) });
  } else if (channel.platform === "openai") {
    response = await fetch(joinUrl(baseUrl, "/chat/completions"), { method: "POST", headers: { "content-type": "application/json", ...authHeaders(channel) }, body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply only OK" }], temperature: 0, max_tokens: 8 }), signal: AbortSignal.timeout(45_000) });
  } else {
    const testPath = String(channel.config.testPath ?? channel.config.healthPath ?? "");
    response = await fetch(joinUrl(baseUrl, testPath), { method: String(channel.config.testMethod ?? "GET"), headers: authHeaders(channel), signal: AbortSignal.timeout(20_000) });
  }
  const payload = await responseText(response);
  if (!response.ok) throw new Error(`真实通信失败（HTTP ${response.status}）：${payload.slice(0, 220)}`);
  return { message: `真实通信通过（${model || channel.name} · HTTP ${response.status}）`, models: model ? [model] : [], statusCode: response.status };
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

async function responseText(response: Response) {
  const text = await response.text();
  return text.slice(0, 2_000_000);
}

function extractModels(payload: string, platform: string): string[] {
  try {
    const parsed = JSON.parse(payload) as { data?: Array<{ id?: string }>; models?: Array<{ name?: string; model?: string }> };
    if (platform === "ollama") return (parsed.models ?? []).map((item) => String(item.model ?? item.name ?? "")).filter(Boolean);
    return (parsed.data ?? []).map((item) => String(item.id ?? "")).filter(Boolean);
  } catch { return []; }
}

function safeMessage(error: unknown, secret: string | null) {
  const message = error instanceof Error ? error.message : String(error);
  return secret ? message.replaceAll(secret, "[REDACTED]").slice(0, 500) : message.slice(0, 500);
}
