import { generateOpenAIImage, type ModelRoute } from "@agenthub/model-router";
import type { ObjectStorageAdapter } from "@agenthub/storage";
import { z } from "zod";
import type { GptFastApiRoute } from "./gpt-fastapi";
import type { MetaSoSearchRoute } from "./metaso";

export type CapabilityContext = {
  projectId: string;
  runId: string;
  nodeRunId: string;
  runtimeMode: "real";
  imageRoute?: ModelRoute;
  webSearchRoute?: MetaSoSearchRoute;
  gptRoute?: GptFastApiRoute;
  gptSessionId?: string;
};
export type CapabilityUsage = {
  provider: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  imagesGenerated: number;
  latencyMs: number;
};
export type CapabilityResult = { content: Record<string, unknown>; storageKey?: string; mimeType?: string; isMock: false; usage?: CapabilityUsage };

export interface CapabilityExecutor {
  key: string;
  execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult>;
}

export class CapabilityRegistry {
  private readonly executors = new Map<string, CapabilityExecutor>();

  constructor(executors: CapabilityExecutor[] = []) {
    for (const executor of executors) this.register(executor);
  }

  register(executor: CapabilityExecutor): void {
    if (this.executors.has(executor.key)) throw new Error(`能力重复注册：${executor.key}`);
    this.executors.set(executor.key, executor);
  }

  keys(): string[] {
    return [...this.executors.keys()].sort();
  }

  async execute(
    key: string,
    context: CapabilityContext,
    input: unknown
  ): Promise<CapabilityResult> {
    const executor = this.executors.get(key);
    if (!executor) throw new Error(`能力执行器未注册：${key}`);
    return executor.execute(context, input);
  }
}

const imageInputSchema = z.object({
  prompt: z.string().min(20),
  title: z.string().default("视觉图片 V1"),
  size: z.enum(["1536x1024", "1024x1024", "1024x1536"]).default("1536x1024"),
  storageSuffix: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/i).max(80).optional()
});

export class ImageGenerationCapability implements CapabilityExecutor {
  readonly key = "image_generation";
  constructor(private readonly storage: ObjectStorageAdapter) {}

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = imageInputSchema.parse(input);
    const configured = Boolean(context.imageRoute?.config?.apiKey ?? process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY);
    if (!configured) throw new Error("图片生成没有可用的真实渠道，请先在控制台配置并验证图片 API");
    const started = Date.now();
    const generated = await generateOpenAIImage({ prompt: parsed.prompt, size: parsed.size }, context.imageRoute);
    const extension = generated.mediaType === "image/jpeg" ? "jpg" : generated.mediaType === "image/webp" ? "webp" : "png";
    const suffix = parsed.storageSuffix ? `-${parsed.storageSuffix}` : "";
    const key = `${context.projectId}/${context.runId}/${context.nodeRunId}${suffix}.${extension}`;
    await this.storage.put({ key, bytes: generated.bytes, contentType: generated.mediaType });
    return {
      content: { prompt: parsed.prompt, model: generated.modelId, mode: "real", title: parsed.title },
      storageKey: key,
      mimeType: generated.mediaType,
      isMock: false,
      usage: { provider: "openai", modelId: generated.modelId, promptTokens: 0, completionTokens: 0, imagesGenerated: 1, latencyMs: Date.now() - started }
    };
  }
}

export class StructuredOutputCapability implements CapabilityExecutor {
  readonly key = "structured_output";
  async execute(_context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const value = z.record(z.string(), z.unknown()).parse(input);
    return { content: value, isMock: false };
  }
}

export class FileReadCapability implements CapabilityExecutor {
  readonly key = "file_read";
  constructor(private readonly storage?: ObjectStorageAdapter) {}

  async execute(_context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const value = z.object({ storageKey: z.string(), text: z.string().optional() }).parse(input);
    let text = value.text?.trim() ?? "";
    let mimeType: string | undefined;
    if (!text && this.storage) {
      const file = await this.storage.get(value.storageKey);
      mimeType = file.contentType;
      if (file.contentType.includes("pdf") || value.storageKey.toLowerCase().endsWith(".pdf")) {
        const { extractText, getDocumentProxy } = await import("unpdf");
        const document = await getDocumentProxy(file.bytes);
        const extracted = await extractText(document, { mergePages: true });
        text = extracted.text.replace(/\s+/g, " ").trim();
      } else if (file.contentType.startsWith("text/") || /\.(?:txt|md|csv|json|xml|html?|yaml|yml)$/i.test(value.storageKey)) {
        text = new TextDecoder("utf-8").decode(file.bytes).replaceAll("\u0000", "").trim();
      }
    }
    if (!text) throw new Error("文件读取没有提取到可用文本；当前支持 PDF、TXT、Markdown、CSV、JSON、XML、HTML 和 YAML");
    return { content: { storageKey: value.storageKey, extractedText: text.slice(0, 50_000), ...(mimeType ? { mimeType } : {}) }, isMock: false };
  }
}

export * from "./gpt-fastapi";
export * from "./gpt-capabilities";
export * from "./gpt-mcp";
export * from "./metaso";
