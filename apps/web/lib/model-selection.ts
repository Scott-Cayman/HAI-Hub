import { ensureModelPolicy, getApiChannel, getModelPolicyByKey } from "@agenthub/db";

export type ModelSelection = { modelPolicyKey?: string | undefined; modelProvider?: string | undefined; modelId?: string | undefined; modelChannelId?: string | undefined; imageModelProvider?: string | undefined; imageModelId?: string | undefined; imageModelChannelId?: string | undefined };

export async function resolveModelSelection(input: ModelSelection) {
  if (input.modelProvider && input.modelId) {
    if (!['openai', 'anthropic', 'ollama'].includes(input.modelProvider)) throw new Error("不支持的模型渠道");
    const channel = input.modelChannelId ? await getApiChannel(input.modelChannelId) : undefined;
    if (input.modelChannelId && (!channel || !channel.enabled || channel.platform !== input.modelProvider || !channel.capabilities.includes("text"))) throw new Error("所选文本模型渠道不存在或不可用");
    const imageChannel = input.imageModelChannelId ? await getApiChannel(input.imageModelChannelId) : undefined;
    if (input.imageModelChannelId && (!imageChannel || !imageChannel.enabled || imageChannel.platform !== (input.imageModelProvider ?? "openai") || !imageChannel.capabilities.includes("image"))) throw new Error("所选图片生成渠道不存在或不可用");
    if (input.imageModelChannelId && !input.imageModelId?.trim()) throw new Error("请选择图片生成模型");
    return ensureModelPolicy({
      provider: input.modelProvider,
      modelId: input.modelId,
      ...(channel ? { name: `${channel.name} · ${input.modelId}` } : {}),
      config: {
        ...(input.modelProvider === "ollama" ? { thinking: false, numPredict: 2048 } : { structuredAttempts: 3 }),
        ...(channel ? { channelId: channel.id } : {}),
        ...(imageChannel && input.imageModelId ? { imageChannelId: imageChannel.id, imageModelProvider: imageChannel.platform, imageModelId: input.imageModelId } : {})
      }
    });
  }
  if (input.modelPolicyKey) return getModelPolicyByKey(input.modelPolicyKey);
  throw new Error("请选择模型渠道和具体模型");
}
