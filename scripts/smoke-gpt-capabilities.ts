import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  GptFastApiClient,
  GptFileReadCapability,
  GptImageGenerationCapability,
  GptKnowledgeRetrievalCapability,
  GptStructuredOutputCapability,
  GptWebSearchCapability,
  type GptFastApiRoute
} from "../packages/capabilities/src/index.ts";
import { LocalObjectStorageAdapter } from "../packages/storage/src/index.ts";

const apiKey = process.env.GPT_FASTAPI_TOKEN?.trim();
if (!apiKey) throw new Error("请通过 GPT_FASTAPI_TOKEN 环境变量提供 Project Token");

const route: GptFastApiRoute = {
  channelId: "smoke-test",
  baseUrl: process.env.GPT_FASTAPI_BASE_URL?.trim() || "http://192.168.10.48:3061",
  apiKey,
  ...(process.env.GPT_FASTAPI_AGENT_ID?.trim() ? { agentId: process.env.GPT_FASTAPI_AGENT_ID.trim() } : {}),
  taskMachine: "agenthub-smoke-test",
  timeoutMs: Number(process.env.GPT_FASTAPI_TIMEOUT_MS ?? 300_000),
  imageTimeoutMs: Number(process.env.GPT_FASTAPI_IMAGE_TIMEOUT_MS ?? 720_000)
};
const client = new GptFastApiClient(route);
const tempRoot = join("/tmp", `agenthub-gpt-smoke-${process.pid}`);
const storage = new LocalObjectStorageAdapter(tempRoot);
const sessionIds: string[] = [];
const result: Record<string, unknown> = {};
const contextBase = { projectId: "smoke-project", runId: "smoke-run", nodeRunId: "smoke-node", runtimeMode: "real" as const, gptRoute: route };
const requested = new Set((process.env.GPT_SMOKE_ONLY?.trim() || "gpt_web_search,gpt_image_generation,gpt_file_read,gpt_knowledge_retrieval,gpt_structured_output").split(",").map((value) => value.trim()).filter(Boolean));

async function createSession(capability: string) {
  const session = await client.createSession({ title: `AgentHub ${capability} smoke test` });
  sessionIds.push(session.id);
  return session.id;
}

function starting(capability: string) {
  console.error(`[GPT smoke] starting ${capability}`);
}

function passed(capability: string) {
  console.error(`[GPT smoke] passed ${capability}`);
}

try {
  const identity = await client.getIdentity();
  const pool = await client.getPoolStatus();
  result.connection = {
    projectId: identity.project_id,
    multiAgent: identity.multi_agent,
    capacity: pool.capacity
  };

  if (requested.has("gpt_web_search")) {
    starting("gpt_web_search");
    const webSession = await createSession("gpt-web-search");
    const web = await new GptWebSearchCapability().execute(
      { ...contextBase, gptSessionId: webSession },
      { title: "GPT 联网搜索验收", prompt: "请联网检索 OpenAI 官方网站，简要说明 ChatGPT 是什么，并在末尾列出至少两个完整、可访问的来源 URL。" }
    );
    result.gptWebSearch = { ok: Array.isArray(web.content.sources) && web.content.sources.length >= 1 };
    passed("gpt_web_search");
  }

  if (requested.has("gpt_image_generation")) {
    starting("gpt_image_generation");
    const imageSession = await createSession("gpt-image-generation");
    const image = await new GptImageGenerationCapability(storage).execute(
      { ...contextBase, gptSessionId: imageSession },
      { title: "GPT 图像生成验收", prompt: "一张极简白底图标：中央是蓝色圆形，圆形内有白色字母 G，正方形构图，无其他文字。" }
    );
    const imageMetadata = image.storageKey ? await storage.metadata(image.storageKey) : undefined;
    result.gptImageGeneration = { ok: Boolean(image.storageKey && imageMetadata?.size), bytes: imageMetadata?.size ?? 0, mimeType: image.mimeType };
    passed("gpt_image_generation");
  }

  if (requested.has("gpt_file_read")) {
    starting("gpt_file_read");
    const fileSession = await createSession("gpt-file-read");
    const fileMarker = "AGENTHUB_FILE_READ_MARKER_20260814";
    const fileRead = await new GptFileReadCapability().execute(
      { ...contextBase, gptSessionId: fileSession },
      { title: "GPT 文件读取验收", prompt: "读取附件并只返回其中的 marker。", files: [{ filename: "marker.txt", mimeType: "text/plain", bytes: new TextEncoder().encode(`marker=${fileMarker}`) }] }
    );
    result.gptFileRead = { ok: String(fileRead.content.extractedText).includes(fileMarker), fileTransport: fileRead.content.fileTransport };
    passed("gpt_file_read");
  }

  if (requested.has("gpt_knowledge_retrieval")) {
    starting("gpt_knowledge_retrieval");
    const knowledgeSession = await createSession("gpt-knowledge-retrieval");
    const knowledgeMarker = "AGENTHUB_KNOWLEDGE_MARKER_814";
    const knowledge = await new GptKnowledgeRetrievalCapability().execute(
      { ...contextBase, gptSessionId: knowledgeSession },
      { title: "GPT 知识检索验收", prompt: "从提供的项目资料中检索 campaign_code，只返回检索到的值。", files: [{ filename: "project-knowledge.txt", mimeType: "text/plain", bytes: new TextEncoder().encode(`campaign_code=${knowledgeMarker}`) }] }
    );
    result.gptKnowledgeRetrieval = { ok: String(knowledge.content.answer).includes(knowledgeMarker), fileTransport: knowledge.content.fileTransport };
    passed("gpt_knowledge_retrieval");
  }

  if (requested.has("gpt_structured_output")) {
    starting("gpt_structured_output");
    const structuredSession = await createSession("gpt-structured-output");
    const structured = await new GptStructuredOutputCapability().execute(
      { ...contextBase, gptSessionId: structuredSession },
      { title: "GPT 结构化输出验收", instructions: "输出包含 status 字符串与 count 数字的 JSON 对象。", prompt: "status 为 ok，count 为 5。" }
    );
    result.gptStructuredOutput = { ok: structured.content.status === "ok" && Number(structured.content.count) === 5 };
    passed("gpt_structured_output");
  }

  if (Object.entries(result).some(([key, value]) => key !== "connection" && (!value || typeof value !== "object" || !("ok" in value) || !(value as { ok: boolean }).ok))) {
    throw new Error(`GPT 能力冒烟验收未全部通过：${JSON.stringify(result)}`);
  }
  console.log(JSON.stringify(result));
} finally {
  await Promise.allSettled(sessionIds.map((sessionId) => client.deleteSession(sessionId)));
  await rm(tempRoot, { recursive: true, force: true });
}
