import { ensureModelPolicy, getModelPolicyByKey } from "@agenthub/db";

export type ModelSelection = { modelPolicyKey?: string | undefined; modelProvider?: string | undefined; modelId?: string | undefined };

export async function resolveModelSelection(input: ModelSelection) {
  if (input.modelProvider && input.modelId) {
    if (!['openai', 'anthropic', 'ollama'].includes(input.modelProvider)) throw new Error("不支持的模型渠道");
    return ensureModelPolicy({
      provider: input.modelProvider,
      modelId: input.modelId,
      config: input.modelProvider === "ollama" ? { thinking: false, numPredict: 2048 } : {}
    });
  }
  if (input.modelPolicyKey) return getModelPolicyByKey(input.modelPolicyKey);
  throw new Error("请选择模型渠道和具体模型");
}
