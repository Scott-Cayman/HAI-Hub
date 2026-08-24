import { getApiChannelRuntime, recordApiChannelTest } from "@agenthub/db";
import { GptFastApiClient, type GptFastApiRoute } from "@agenthub/capabilities";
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
    const client = new GptFastApiClient(gptFastApiRoute(channel, "channel-connectivity"));
    const [identity, pool] = await Promise.all([client.getIdentity(), client.getPoolStatus()]);
    return { message: `GPT-FastAPI 鉴权与员工身份通过（项目 ${String(identity.project_id ?? "unknown")} · Agent ${String(identity.agent_id ?? stringConfig(channel.config.agentId) ?? "单智能体")} · Worker ${String(pool.available ?? "?")}/${String(pool.capacity ?? "?")} 可用）`, models: ["catgpt-browser"], statusCode: 200 };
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
    return testGptFastApiCommunication(channel, capability);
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

async function testGptFastApiCommunication(channel: RuntimeChannel, capability?: ApiChannelCapability) {
  const key = capability ?? "gpt_web_search";
  const client = new GptFastApiClient(gptFastApiRoute(channel, `channel-test-${key}`));
  const session = await client.createSession({ title: `AgentHub ${key} communication test` });
  let remoteFileId: string | undefined;
  try {
    if (key === "gpt_image_generation") {
      const image = await client.generateImage(session.id, "一张用于接口验收的极简白底图标：中央一个蓝色圆点，无文字，正方形构图。");
      if (!image.bytes.byteLength) throw new Error("GPT 图像生成未返回有效图片字节");
      return { message: `GPT 图像生成真实通信通过（${image.bytes.byteLength} 字节）`, models: [image.modelId], statusCode: 200 };
    }
    if (key === "gpt_structured_output") {
      const result = await client.createStructuredResponse(session.id, "只返回合法 JSON 对象，不要 Markdown。", "返回 status=ok 和 count=1。");
      const parsed = JSON.parse(result.text) as Record<string, unknown>;
      if (parsed.status !== "ok" || Number(parsed.count) !== 1) throw new Error("GPT 结构化输出未通过字段校验");
      return { message: "GPT 结构化输出真实通信通过（JSON 字段校验成功）", models: ["catgpt-browser"], statusCode: 200 };
    }
    if (key === "gpt_file_read" || key === "gpt_knowledge_retrieval") {
      const marker = `AGENTHUB_${key.toUpperCase()}_${Date.now()}`;
      const uploaded = await client.uploadFile(session.id, { filename: "agenthub-capability-check.txt", mimeType: "text/plain", bytes: new TextEncoder().encode(`marker=${marker}`) });
      remoteFileId = uploaded.id;
      const prompt = key === "gpt_file_read" ? "读取附件并只返回 marker 的完整值。" : "从附件中检索 marker，并只返回完整值。";
      const result = await client.sendMessage(session.id, prompt, [uploaded.id]);
      if (!result.message.includes(marker)) throw new Error(`${key} 未返回附件中的验收标记`);
      return { message: `${key === "gpt_file_read" ? "GPT 文件读取" : "GPT 知识检索"}真实通信通过（附件上传、引用与内容校验成功）`, models: ["catgpt-browser"], statusCode: 200 };
    }
    const result = await client.sendMessage(session.id, key === "gpt_web_search"
      ? "联网查找 OpenAI 官方首页，只回复一句说明和至少一个以 https:// 开头的完整来源 URL。"
      : "只回复 OK。");
    if (key === "gpt_web_search" && !/https:\/\//i.test(result.message)) throw new Error("GPT 联网搜索未返回可核验来源 URL");
    if (!result.message.trim()) throw new Error("GPT-FastAPI 未返回文本结果");
    return { message: `${key === "gpt_web_search" ? "GPT 联网搜索" : "GPT 文本"}真实通信通过`, models: ["catgpt-browser"], statusCode: 200 };
  } finally {
    if (remoteFileId) await client.deleteFile(remoteFileId).catch(() => undefined);
    await client.deleteSession(session.id).catch(() => undefined);
  }
}

function gptFastApiRoute(channel: RuntimeChannel, taskName: string): GptFastApiRoute {
  const remoteAgentId = stringConfig(channel.config.agentId);
  return {
    channelId: channel.id,
    baseUrl: channel.baseUrl,
    apiKey: channel.apiKey ?? "",
    ...(remoteAgentId ? { agentId: remoteAgentId } : {}),
    taskMachine: "agenthub-web",
    taskName,
    timeoutMs: numberConfig(channel.config.timeoutMs, 240_000),
    imageTimeoutMs: numberConfig(channel.config.imageTimeoutMs, 720_000)
  };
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

function stringConfig(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberConfig(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function safeMessage(error: unknown, secret: string | null) {
  const message = error instanceof Error ? error.message : String(error);
  return secret ? message.replaceAll(secret, "[REDACTED]").slice(0, 500) : message.slice(0, 500);
}
