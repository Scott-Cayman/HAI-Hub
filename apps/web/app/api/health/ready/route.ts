import { mkdir } from "node:fs/promises";
import { getDb, getWorkerHealth, listApiChannels } from "@agenthub/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  let storage = false;
  let worker = { ready: false, activeCount: 0, lastSeenAt: null as Date | null };
  let channels: Awaited<ReturnType<typeof listApiChannels>> = [];
  try {
    await getDb().execute("select 1");
    database = true;
    [channels, worker] = await Promise.all([listApiChannels(), getWorkerHealth()]);
  } catch {}
  try { await mkdir(process.env.ARTIFACT_STORAGE_PATH ?? `${process.cwd()}/data/artifacts`, { recursive: true }); storage = true; } catch {}
  const ready = database && storage && worker.ready;
  const textChannel = channels.some((item) => item.enabled && item.capabilities.includes("text") && (item.authType === "none" || item.secretConfigured));
  const imageChannel = channels.some((item) => item.enabled && item.capabilities.includes("image") && (item.authType === "none" || item.secretConfigured));
  return Response.json({
    status: ready ? "ready" : "degraded",
    database,
    storage,
    worker: worker.ready,
    activeWorkerCount: worker.activeCount,
    workerLastSeenAt: worker.lastSeenAt,
    runtimeMode: "real",
    textGenerationConfigured: textChannel || Boolean(process.env.OLLAMA_BASE_URL || process.env.OPENAI_TEXT_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY),
    ollamaConfigured: channels.some((item) => item.enabled && item.platform === "ollama") || Boolean(process.env.OLLAMA_BASE_URL),
    imageGenerationConfigured: imageChannel || Boolean(process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY),
    textGenerationVerified: channels.some((item) => item.enabled && item.capabilities.includes("text") && item.lastTestStatus === "success"),
    imageGenerationVerified: channels.some((item) => item.enabled && item.capabilities.includes("image") && item.lastTestStatus === "success"),
    apiChannelCount: channels.length,
    version: "1.3.0"
  }, { status: ready ? 200 : 503 });
}
