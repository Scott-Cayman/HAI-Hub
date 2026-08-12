import { generateOpenAIImage, type ModelRoute } from "@agenthub/model-router";
import type { ObjectStorageAdapter } from "@agenthub/storage";
import { z } from "zod";

export type CapabilityContext = { projectId: string; runId: string; nodeRunId: string; runtimeMode: "mock" | "real" | "hybrid"; imageRoute?: ModelRoute };
export type CapabilityUsage = {
  provider: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  imagesGenerated: number;
  latencyMs: number;
};
export type CapabilityResult = { content: Record<string, unknown>; storageKey?: string; mimeType?: string; isMock: boolean; usage?: CapabilityUsage };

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

const imageInputSchema = z.object({ prompt: z.string().min(20), title: z.string().default("视觉图片 V1") });

export class ImageGenerationCapability implements CapabilityExecutor {
  readonly key = "image_generation";
  constructor(private readonly storage: ObjectStorageAdapter) {}

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = imageInputSchema.parse(input);
    const useReal = context.runtimeMode !== "mock" && Boolean(context.imageRoute?.config?.apiKey ?? process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY);
    const started = Date.now();
    if (useReal) {
      const generated = await generateOpenAIImage({ prompt: parsed.prompt, size: "1536x1024" }, context.imageRoute);
      const extension = generated.mediaType === "image/jpeg" ? "jpg" : "png";
      const key = `${context.projectId}/${context.runId}/${context.nodeRunId}.${extension}`;
      await this.storage.put({ key, bytes: generated.bytes, contentType: generated.mediaType });
      return {
        content: { prompt: parsed.prompt, model: generated.modelId, mode: "real", title: parsed.title },
        storageKey: key,
        mimeType: generated.mediaType,
        isMock: false,
        usage: { provider: "openai", modelId: generated.modelId, promptTokens: 0, completionTokens: 0, imagesGenerated: 1, latencyMs: Date.now() - started }
      };
    }
    const svg = createRobotTheatreSvg(parsed.title);
    const key = `${context.projectId}/${context.runId}/${context.nodeRunId}.svg`;
    await this.storage.put({ key, bytes: new TextEncoder().encode(svg), contentType: "image/svg+xml" });
    return {
      content: { prompt: parsed.prompt, model: "mock-image-adapter", mode: "mock", title: parsed.title, notice: "未配置 OpenAI API Key，当前为可追溯 Mock Artifact" },
      storageKey: key,
      mimeType: "image/svg+xml",
      isMock: true,
      usage: { provider: "mock", modelId: "mock-image-adapter", promptTokens: 0, completionTokens: 0, imagesGenerated: 1, latencyMs: Date.now() - started }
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
  async execute(_context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const value = z.object({ storageKey: z.string(), text: z.string().optional() }).parse(input);
    return { content: { storageKey: value.storageKey, extractedText: value.text ?? "文件已登记，等待内容解析适配器。" }, isMock: false };
  }
}

function createRobotTheatreSvg(title: string): string {
  const robot = (x: number, accent: string) => `<g transform="translate(${x} 235)"><rect x="0" y="0" width="160" height="150" rx="42" fill="#fff" stroke="#dce4ff" stroke-width="4"/><rect x="24" y="26" width="112" height="66" rx="26" fill="#10172a"/><circle cx="61" cy="59" r="8" fill="${accent}"/><circle cx="99" cy="59" r="8" fill="${accent}"/><path d="M56 113h48" stroke="${accent}" stroke-width="11" stroke-linecap="round"/><path d="M22 140l-35 58M138 140l35 58M55 150l-10 72M105 150l10 72" stroke="#7180a6" stroke-width="14" stroke-linecap="round"/></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024" viewBox="0 0 1536 1024"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f7f8ff"/><stop offset="1" stop-color="#eefaf7"/></linearGradient><radialGradient id="spot"><stop stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#bcc8ff" stop-opacity="0"/></radialGradient></defs><rect width="1536" height="1024" fill="url(#bg)"/><path d="M0 0h1536v190C1230 120 1040 98 768 130 490 96 280 120 0 190z" fill="#202642"/><path d="M0 0v1024h170c-50-280-35-628 28-1024zM1536 0v1024h-170c50-280 35-628-28-1024z" fill="#5967db" opacity=".9"/><ellipse cx="768" cy="510" rx="570" ry="430" fill="url(#spot)"/><path d="M130 780h1276v244H130z" fill="#1f2540"/><path d="M110 820h1316" stroke="#8191ff" stroke-width="6"/><text x="768" y="145" text-anchor="middle" font-family="Manrope, sans-serif" font-weight="700" font-size="48" fill="#fff">${escapeXml(title)}</text>${robot(438, "#58d4b5")}${robot(688, "#6277ff")}${robot(938, "#a176ff")}<text x="768" y="935" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#cdd4ff">AGENTHUB · MOCK VISUAL ARTIFACT</text></svg>`;
}

function escapeXml(value: string): string { return value.replace(/[<>&'\"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", "\"": "&quot;" })[char] ?? char); }
