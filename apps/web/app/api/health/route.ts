import { getDb } from "@agenthub/db";
import { sql } from "drizzle-orm";

export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return Response.json({ status: "ok", database: "ready", runtimeMode: process.env.AGENTHUB_RUNTIME_MODE ?? "mock", textProviderReady: Boolean(process.env.OLLAMA_BASE_URL || process.env.OPENAI_TEXT_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY), ollamaReady: Boolean(process.env.OLLAMA_BASE_URL), imageProviderReady: Boolean(process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY) });
  } catch (error) {
    return Response.json({ status: "error", message: error instanceof Error ? error.message : "Database unavailable" }, { status: 503 });
  }
}
