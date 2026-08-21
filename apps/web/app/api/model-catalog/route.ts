import { listApiChannels, listModelPolicies } from "@agenthub/db";
import { routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

type OllamaTag = {
  name?: string;
  model?: string;
  size?: number;
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
};

export async function GET() {
  try {
    const [policies, registeredChannels] = await Promise.all([listModelPolicies(), listApiChannels()]);
    const textChannels = registeredChannels.filter((item) => item.enabled && item.capabilities.includes("text") && ["openai", "ollama", "anthropic"].includes(item.platform));
    const registeredImageChannels = registeredChannels.filter((item) => item.enabled && item.capabilities.includes("image") && item.platform === "openai");
    const channels = await Promise.all(textChannels.map(async (channel) => {
      if (channel.platform === "ollama") return ollamaCatalog(channel, policies);
      return {
        id: channel.id,
        provider: channel.platform,
        name: channel.name,
        configured: channel.authType === "none" || channel.secretConfigured,
        online: channel.lastTestStatus === "success",
        endpoint: channel.baseUrl,
        version: null,
        models: configuredModels(channel, policies).map((id) => modelOption(id, channel.config)),
        capabilities: channel.capabilities
      };
    }));
    const imageChannels = registeredImageChannels.map((channel) => ({
      id: channel.id,
      provider: channel.platform,
      name: channel.name,
      configured: channel.authType === "none" || channel.secretConfigured,
      online: channel.lastTestStatus === "success",
      endpoint: channel.baseUrl,
      version: null,
      models: configuredImageModels(channel).map((id) => ({ id, name: id, selectable: true })),
      capabilities: channel.capabilities
    }));
    return Response.json({ channels, imageChannels });
  } catch (error) { return routeError(error); }
}

async function ollamaCatalog(channel: Awaited<ReturnType<typeof listApiChannels>>[number], policies: Awaited<ReturnType<typeof listModelPolicies>>) {
  let online = false;
  let version: string | null = null;
  let models: Array<Record<string, unknown>> = [];
  try {
    const [tagsResponse, versionResponse] = await Promise.all([
      fetch(`${channel.baseUrl}/api/tags`, { signal: AbortSignal.timeout(4_000), cache: "no-store" }),
      fetch(`${channel.baseUrl}/api/version`, { signal: AbortSignal.timeout(4_000), cache: "no-store" })
    ]);
    if (!tagsResponse.ok) throw new Error(`Ollama ${tagsResponse.status}`);
    const tags = await tagsResponse.json() as { models?: OllamaTag[] };
    online = true;
    if (versionResponse.ok) version = String(((await versionResponse.json()) as { version?: string }).version ?? "");
    models = (tags.models ?? []).map((item) => {
      const id = String(item.model ?? item.name ?? "");
      return { id, name: id, selectable: !/(embed|rerank)/i.test(id) && !/bert/i.test(String(item.details?.family ?? "")), parameterSize: item.details?.parameter_size ?? "", quantization: item.details?.quantization_level ?? "", sizeBytes: item.size ?? 0 };
    }).filter((item) => item.id);
  } catch { /* Keep the configured policy list visible while Ollama is offline. */ }
  if (!models.length) models = configuredModels(channel, policies).map((id) => modelOption(id, channel.config));
  return { id: channel.id, provider: "ollama", name: channel.name, configured: true, online, endpoint: channel.baseUrl, version, models, capabilities: channel.capabilities };
}

function configuredModels(channel: Awaited<ReturnType<typeof listApiChannels>>[number], policies: Awaited<ReturnType<typeof listModelPolicies>>) {
  const models = isRecord(channel.config.models) ? channel.config.models : {};
  const discovered = Array.isArray(channel.config.discoveredModels) ? channel.config.discoveredModels.filter((item): item is string => typeof item === "string") : [];
  const channelPolicies = policies.filter((item) => item.provider === channel.platform && (item.config.channelId === channel.id || (!item.config.channelId && channel.isDefault))).map((item) => item.modelId);
  return [...new Set([typeof models.text === "string" ? models.text : "", typeof models.vision === "string" ? models.vision : "", channel.defaultModel ?? "", ...discovered, ...channelPolicies].filter(Boolean))];
}

function configuredImageModels(channel: Awaited<ReturnType<typeof listApiChannels>>[number]) {
  const models = isRecord(channel.config.models) ? channel.config.models : {};
  const discovered = Array.isArray(channel.config.discoveredModels) ? channel.config.discoveredModels.filter((item): item is string => typeof item === "string" && /(image|sora)/i.test(item)) : [];
  return [...new Set([typeof models.image === "string" ? models.image : "", channel.defaultModel ?? "", ...discovered].filter(Boolean))];
}

function modelOption(id: string, config: Record<string, unknown>) {
  const metadata = isRecord(config.modelMetadata) && isRecord(config.modelMetadata[id]) ? config.modelMetadata[id] : {};
  const contextWindow = numeric(metadata.contextWindow ?? config.contextWindow);
  const maxOutputTokens = numeric(metadata.maxOutputTokens ?? config.maxOutputTokens);
  return {
    id,
    name: id,
    selectable: !/(image|embedding|rerank|tts|whisper)/i.test(id),
    parameterSize: typeof metadata.parameterSize === "string" ? metadata.parameterSize : "",
    quantization: typeof metadata.quantization === "string" ? metadata.quantization : "",
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {})
  };
}

function numeric(value: unknown) { return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined; }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
