import { z } from "zod";
import type { CapabilityContext, CapabilityExecutor, CapabilityResult } from "./index";

export type MetaSoSearchRoute = {
  channelId: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
};

const inputSchema = z.object({
  question: z.string().trim().min(2).max(30_000),
  lang: z.enum(["zh", "en"]).default("zh")
});

export class MetaSoWebSearchCapability implements CapabilityExecutor {
  readonly key = "web_search";

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = inputSchema.parse(input);
    const route = context.webSearchRoute;
    if (!route?.apiKey.trim()) throw new Error("联网搜索尚未配置秘塔 API Key");

    const started = Date.now();
    const response = await fetch(searchEndpoint(route.baseUrl), {
      method: "POST",
      headers: {
        authorization: `Bearer ${route.apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        question: parsed.question,
        stream: false,
        lang: parsed.lang,
        needHighlight: false
      }),
      signal: AbortSignal.timeout(route.timeoutMs ?? 120_000)
    });
    const payload = await response.text();
    if (!response.ok) throw new Error(redact(`秘塔联网搜索失败（HTTP ${response.status}）：${payload.slice(0, 500)}`, route.apiKey));

    const envelope = parseRecord(payload, route.apiKey);
    const errCode = numeric(envelope.errCode);
    if (errCode !== undefined && errCode !== 0) {
      throw new Error(redact(`秘塔联网搜索失败（错误码 ${errCode}）：${String(envelope.errMsg ?? "未知错误")}`, route.apiKey));
    }
    const data = record(envelope.data);
    const answer = String(data.text ?? "").trim();
    if (!answer) throw new Error("秘塔联网搜索响应中没有可用的回答正文");
    const sources = Array.isArray(data.references)
      ? data.references.map((item, index) => normalizeReference(item, index, route.baseUrl))
      : [];

    return {
      content: {
        answer,
        sources,
        referenceCount: sources.length
      },
      isMock: false,
      usage: {
        provider: "metaso",
        modelId: "metaso-search-v2",
        promptTokens: 0,
        completionTokens: 0,
        imagesGenerated: 0,
        latencyMs: Date.now() - started
      }
    };
  }
}

function searchEndpoint(baseUrl: string) {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  return /\/api\/open\/search\/v2$/i.test(normalized) ? normalized : `${normalized}/api/open/search/v2`;
}

function parseRecord(payload: string, secret: string) {
  try {
    return record(JSON.parse(payload));
  } catch {
    throw new Error(redact(`秘塔联网搜索返回了无效 JSON：${payload.slice(0, 300)}`, secret));
  }
}

function normalizeReference(value: unknown, fallbackIndex: number, baseUrl: string) {
  const item = record(value);
  const fileMeta = record(item.file_meta);
  const rawUrl = [item.url, item.link, item.href, item.webUrl, fileMeta.url]
    .find((candidate) => typeof candidate === "string" && candidate.trim()) as string | undefined;
  let url: string | undefined;
  if (rawUrl) {
    try { url = new URL(rawUrl, baseUrl).toString(); }
    catch { url = rawUrl; }
  }
  return {
    index: numeric(item.index) ?? fallbackIndex + 1,
    title: String(item.title ?? `来源 ${fallbackIndex + 1}`),
    ...(url ? { url } : {}),
    ...(item.article_type ? { articleType: String(item.article_type) } : {}),
    ...(item.snippet ? { snippet: String(item.snippet) } : {})
  };
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function numeric(value: unknown) {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function redact(message: string, secret: string) {
  return message.replaceAll(secret, "[REDACTED]");
}
