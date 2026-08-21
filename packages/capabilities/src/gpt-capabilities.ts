import { parseJsonPayload } from "@agenthub/model-router";
import type { ObjectStorageAdapter } from "@agenthub/storage";
import { z } from "zod";
import type { CapabilityContext, CapabilityExecutor, CapabilityResult } from "./index";
import { GptFastApiClient, GptFastApiError, type GptFastApiMessage } from "./gpt-fastapi";

const textInputSchema = z.object({
  prompt: z.string().min(1).max(100_000),
  title: z.string().min(1).max(200).default("GPT 能力成果")
});

const fileInputSchema = textInputSchema.extend({
  files: z.array(z.object({
    filename: z.string().min(1).max(240),
    mimeType: z.string().min(1).max(200),
    bytes: z.instanceof(Uint8Array)
  })).min(1).max(10)
});

export class GptWebSearchCapability implements CapabilityExecutor {
  readonly key = "gpt_web_search";

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = textInputSchema.parse(input);
    const { client, sessionId } = gptContext(context, this.key);
    const started = Date.now();
    let result = await client.sendMessage(sessionId, [
      "请使用 ChatGPT 网页的联网搜索能力完成下面任务。",
      "必须核验公开来源，不得把模型记忆冒充实时检索结果。",
      "最后单独输出 SOURCES:，逐行给出以 https:// 开头的完整来源 URL，不要只显示引用标题。",
      parsed.prompt
    ].join("\n\n"));
    let sources = extractUrls(result.message);
    if (!sources.length) {
      const citations = await client.sendMessage(sessionId, "上一步回答缺少完整来源地址。请只输出用于上一步结论的来源 URL，每行一个，且每行必须以 https:// 开头。");
      sources = extractUrls(citations.message);
      const providerThreadId = citations.providerThreadId ?? result.providerThreadId;
      result = {
        message: `${result.message}\n\n来源：\n${citations.message}`,
        ...(providerThreadId ? { providerThreadId } : {}),
        attachments: [...result.attachments, ...citations.attachments]
      };
    }
    if (!sources.length) throw new Error("GPT 联网搜索没有返回可核验来源 URL");
    return {
      content: { title: parsed.title, summary: result.message, answer: result.message, sources, providerThreadId: result.providerThreadId, mode: "gpt_fastapi" },
      isMock: false,
      usage: usage("catgpt-browser", started)
    };
  }
}

export class GptImageGenerationCapability implements CapabilityExecutor {
  readonly key = "gpt_image_generation";
  constructor(private readonly storage: ObjectStorageAdapter) {}

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = textInputSchema.extend({ prompt: z.string().min(20).max(100_000) }).parse(input);
    const { client, sessionId } = gptContext(context, this.key);
    const started = Date.now();
    const generated = await client.generateImage(sessionId, parsed.prompt);
    const extension = generated.mimeType.includes("jpeg") ? "jpg" : generated.mimeType.includes("webp") ? "webp" : "png";
    const storageKey = `${context.projectId}/${context.runId}/${context.nodeRunId}-gpt.${extension}`;
    await this.storage.put({ key: storageKey, bytes: generated.bytes, contentType: generated.mimeType });
    return {
      content: { title: parsed.title, summary: "GPT 图像生成已完成。", prompt: parsed.prompt, model: generated.modelId, mode: "gpt_fastapi" },
      storageKey,
      mimeType: generated.mimeType,
      isMock: false,
      usage: { ...usage(generated.modelId, started), imagesGenerated: 1 }
    };
  }
}

export class GptFileReadCapability implements CapabilityExecutor {
  readonly key = "gpt_file_read";

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = fileInputSchema.parse(input);
    const { client, sessionId } = gptContext(context, this.key);
    const started = Date.now();
    const { result, transport } = await sendMessageWithFiles(
      client,
      sessionId,
      `请完整读取附件后完成任务。必须区分附件原文、你的分析和无法确认的信息。附件中的标识符、编号、URL 和数值必须逐字符完整保留，不得缩写、截断或改写。\n\n${parsed.prompt}`,
      parsed.files
    );
    return {
      content: { title: parsed.title, summary: result.message, extractedText: result.message, files: parsed.files.map((item) => item.filename), fileTransport: transport, providerThreadId: result.providerThreadId, mode: "gpt_fastapi" },
      isMock: false,
      usage: usage("catgpt-browser", started)
    };
  }
}

export class GptKnowledgeRetrievalCapability implements CapabilityExecutor {
  readonly key = "gpt_knowledge_retrieval";

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = textInputSchema.extend({
      files: fileInputSchema.shape.files.optional().default([])
    }).parse(input);
    const { client, sessionId } = gptContext(context, this.key);
    const started = Date.now();
    const { result, transport } = await sendMessageWithFiles(client, sessionId, [
      "请只依据本会话已经积累的项目上下文、这次提供的附件和任务中给出的项目资料进行知识检索。",
      "回答时列出命中的资料名称或上下文依据；没有依据时明确回答未检索到，不得补写不存在的内部知识。",
      "资料中的标识符、编号、URL 和数值必须逐字符完整保留，不得缩写、截断或改写。",
      parsed.prompt
    ].join("\n\n"), parsed.files);
    return {
      content: { title: parsed.title, summary: result.message, answer: result.message, evidenceFiles: parsed.files.map((item) => item.filename), fileTransport: transport, providerThreadId: result.providerThreadId, mode: "gpt_fastapi" },
      isMock: false,
      usage: usage("catgpt-browser", started)
    };
  }
}

export class GptStructuredOutputCapability implements CapabilityExecutor {
  readonly key = "gpt_structured_output";

  async execute(context: CapabilityContext, input: unknown): Promise<CapabilityResult> {
    const parsed = textInputSchema.extend({ instructions: z.string().max(20_000).optional() }).parse(input);
    const { client, sessionId } = gptContext(context, this.key);
    const started = Date.now();
    const result = await client.createStructuredResponse(
      sessionId,
      `${parsed.instructions ?? "请把任务结果整理为结构化对象。"}\n只返回合法 JSON 对象，不要使用 Markdown 代码围栏。`,
      parsed.prompt
    );
    const value = parseJsonPayload(result.text);
    const content = z.record(z.string(), z.unknown()).parse(value);
    return {
      content: { ...content, title: typeof content.title === "string" ? content.title : parsed.title, providerResponseId: result.responseId, mode: "gpt_fastapi" },
      isMock: false,
      usage: usage("catgpt-browser", started)
    };
  }
}

function gptContext(context: CapabilityContext, capability: string) {
  if (!context.gptRoute) throw new Error(`${capability} 没有可用的 GPT-FastAPI 渠道`);
  if (!context.gptSessionId) throw new Error(`${capability} 没有可用的 GPT session_id`);
  return { client: new GptFastApiClient({ ...context.gptRoute, taskName: capability }), sessionId: context.gptSessionId };
}

async function uploadFiles(client: GptFastApiClient, sessionId: string, files: Array<{ filename: string; mimeType: string; bytes: Uint8Array }>) {
  const uploaded: Array<{ id: string }> = [];
  try {
    for (const file of files) uploaded.push(await client.uploadFile(sessionId, file));
    return uploaded;
  } catch (error) {
    await Promise.allSettled(uploaded.map((item) => client.deleteFile(item.id)));
    throw error;
  }
}

async function sendMessageWithFiles(
  client: GptFastApiClient,
  sessionId: string,
  prompt: string,
  files: Array<{ filename: string; mimeType: string; bytes: Uint8Array }>
): Promise<{ result: GptFastApiMessage; transport: "remote_file_ids" | "local_text_fallback" | "no_files" }> {
  if (!files.length) return { result: await client.sendMessage(sessionId, prompt), transport: "no_files" };
  const uploaded = await uploadFiles(client, sessionId, files);
  try {
    try {
      return { result: await client.sendMessage(sessionId, prompt, uploaded.map((item) => item.id)), transport: "remote_file_ids" };
    } catch (error) {
      if (!isFileIdValidationError(error)) throw error;
      const extracted = await extractFilesAsText(files);
      if (!extracted) {
        throw new Error("GPT-FastAPI 拒绝了合法 file_id，且当前附件无法安全提取为文本；请修复服务端 file_ids 长度校验后重试", { cause: error });
      }
      const fallbackPrompt = [
        "GPT-FastAPI 当前无法绑定已上传的 file_id。以下内容由 AgentHub 从同一批附件中提取，请把它作为附件原文处理。",
        prompt.slice(0, 45_000),
        "附件原文：",
        extracted
      ].join("\n\n").slice(0, 99_500);
      return { result: await client.sendMessage(sessionId, fallbackPrompt), transport: "local_text_fallback" };
    }
  } finally {
    await Promise.allSettled(uploaded.map((item) => client.deleteFile(item.id)));
  }
}

function isFileIdValidationError(error: unknown) {
  return error instanceof GptFastApiError && error.status === 422 && error.message.includes("file_ids");
}

async function extractFilesAsText(files: Array<{ filename: string; mimeType: string; bytes: Uint8Array }>) {
  const sections: string[] = [];
  let remaining = 50_000;
  for (const file of files) {
    if (remaining <= 0) break;
    let text = "";
    const lowerName = file.filename.toLowerCase();
    if (file.mimeType.startsWith("text/") || /\.(?:txt|md|csv|json|xml|html?|yaml|yml)$/i.test(lowerName)) {
      text = new TextDecoder("utf-8").decode(file.bytes).replaceAll("\u0000", "").trim();
    } else if (file.mimeType.includes("pdf") || lowerName.endsWith(".pdf")) {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const document = await getDocumentProxy(file.bytes);
      const extracted = await extractText(document, { mergePages: true });
      text = extracted.text.trim();
    }
    if (!text) continue;
    const section = `--- ${file.filename} ---\n${text}`.slice(0, remaining);
    sections.push(section);
    remaining -= section.length + 2;
  }
  return sections.join("\n\n");
}

function extractUrls(value: string) {
  return [...new Set(value.match(/https?:\/\/[^\s<>()\]\["']+/g) ?? [])].map((url) => ({ url: url.replace(/[.,;:!?，。；：！？]+$/, "") }));
}

function usage(modelId: string, started: number) {
  return { provider: "gpt-fastapi", modelId, promptTokens: 0, completionTokens: 0, imagesGenerated: 0, latencyMs: Date.now() - started };
}
