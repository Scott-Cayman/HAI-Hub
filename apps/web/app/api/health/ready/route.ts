import { mkdir } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { getDb, listApiChannels } from "@agenthub/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  let storage = false;
  let channels: Awaited<ReturnType<typeof listApiChannels>> = [];
  try { await getDb().execute(sql`select 1`); database = true; channels = await listApiChannels(); } catch {}
  try { await mkdir(process.env.ARTIFACT_STORAGE_PATH ?? `${process.cwd()}/data/artifacts`, { recursive: true }); storage = true; } catch {}
  const ready = database && storage;
  const textChannel = channels.some((item) => item.enabled && item.capabilities.includes("text") && (item.authType === "none" || item.secretConfigured));
  const imageChannel = channels.some((item) => item.enabled && item.capabilities.includes("image") && (item.authType === "none" || item.secretConfigured));
  return Response.json({
    status: ready ? "ready" : "degraded",
    database,
    storage,
    runtimeMode: process.env.AGENTHUB_RUNTIME_MODE ?? "mock",
    textGenerationConfigured: textChannel || Boolean(process.env.OLLAMA_BASE_URL || process.env.OPENAI_TEXT_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY),
    ollamaConfigured: channels.some((item) => item.enabled && item.platform === "ollama") || Boolean(process.env.OLLAMA_BASE_URL),
    imageGenerationConfigured: imageChannel || Boolean(process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY),
    apiChannelCount: channels.length,
    version: "1.3.0"
  }, { status: ready ? 200 : 503 });
}
