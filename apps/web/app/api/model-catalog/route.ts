import { listApiChannels, listModelPolicies } from "@agenthub/db";
import { routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

type OllamaTag = {
  name?: string;
  model?: string;
  size?: number;
  details?: { family?: string; families?: string[]; parameter_size?: string; quantization_level?: string };
};

export async function GET() {
  try {
    const [policies, registeredChannels] = await Promise.all([listModelPolicies(), listApiChannels()]);
    const ollamaChannel = registeredChannels.find((item) => item.platform === "ollama" && item.enabled && item.capabilities.includes("text"));
    const openAIChannel = registeredChannels.find((item) => item.platform === "openai" && item.enabled && item.capabilities.includes("text"));
    const anthropicChannel = registeredChannels.find((item) => item.platform === "anthropic" && item.enabled && item.capabilities.includes("text"));
    const ollamaBaseUrl = ollamaChannel?.baseUrl ?? process.env.OLLAMA_BASE_URL?.replace(/\/+$/, "") ?? "";
    let ollamaOnline = false;
    let ollamaVersion: string | null = null;
    let ollamaModels: Array<Record<string, unknown>> = [];
    if (ollamaBaseUrl) {
      try {
        const [tagsResponse, versionResponse] = await Promise.all([
          fetch(`${ollamaBaseUrl}/api/tags`, { signal: AbortSignal.timeout(4_000), cache: "no-store" }),
          fetch(`${ollamaBaseUrl}/api/version`, { signal: AbortSignal.timeout(4_000), cache: "no-store" })
        ]);
        if (!tagsResponse.ok) throw new Error(`Ollama ${tagsResponse.status}`);
        const tags = await tagsResponse.json() as { models?: OllamaTag[] };
        ollamaOnline = true;
        if (versionResponse.ok) ollamaVersion = String(((await versionResponse.json()) as { version?: string }).version ?? "");
        ollamaModels = (tags.models ?? []).map((item) => {
          const id = String(item.model ?? item.name ?? "");
          const family = String(item.details?.family ?? "");
          const selectable = !/(embed|rerank)/i.test(id) && !/(bert)/i.test(family);
          return { id, name: id, selectable, parameterSize: item.details?.parameter_size ?? "", quantization: item.details?.quantization_level ?? "", sizeBytes: item.size ?? 0 };
        }).filter((item) => item.id);
      } catch {
        ollamaModels = [];
      }
    }
    if (!ollamaModels.length) {
      ollamaModels = policies.filter((item) => item.provider === "ollama").map((item) => ({ id: item.modelId, name: item.modelId, selectable: true, parameterSize: String(item.config.parameterSize ?? ""), quantization: String(item.config.quantization ?? "") }));
    }
    const openAIModels = [...new Set([...policies.filter((item) => item.provider === "openai").map((item) => item.modelId), ...(openAIChannel?.defaultModel ? [openAIChannel.defaultModel] : [])])].map((id) => ({ id, name: id, selectable: !/image/i.test(id) }));
    const anthropicModels = [...new Set([...policies.filter((item) => item.provider === "anthropic").map((item) => item.modelId), ...(anthropicChannel?.defaultModel ? [anthropicChannel.defaultModel] : [])])].map((id) => ({ id, name: id, selectable: true }));
    return Response.json({
      channels: [
        { provider: "ollama", name: "Ollama 本地", configured: Boolean(ollamaBaseUrl), online: ollamaOnline, endpoint: ollamaBaseUrl, version: ollamaVersion, models: ollamaModels },
        { provider: "openai", name: openAIChannel?.name ?? "OpenAI 兼容", configured: Boolean(openAIChannel?.secretConfigured ?? process.env.OPENAI_TEXT_API_KEY ?? process.env.OPENAI_API_KEY), online: openAIChannel?.lastTestStatus === "success", endpoint: openAIChannel?.baseUrl ?? process.env.OPENAI_BASE_URL ?? "OpenAI API", version: null, models: openAIModels },
        ...(anthropicChannel ? [{ provider: "anthropic", name: anthropicChannel.name, configured: anthropicChannel.secretConfigured, online: anthropicChannel.lastTestStatus === "success", endpoint: anthropicChannel.baseUrl, version: null, models: anthropicModels }] : [])
      ]
    });
  } catch (error) { return routeError(error); }
}
