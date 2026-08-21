import { getDb, getWorkerHealth, listApiChannels } from "@agenthub/db";

export async function GET() {
  try {
    await getDb().execute("select 1");
    const [channels, worker] = await Promise.all([listApiChannels(), getWorkerHealth()]);
    const isConfigured = (capability: string) => channels.some((item) => item.enabled && item.capabilities.includes(capability) && (item.authType === "none" || item.secretConfigured));
    return Response.json({
      status: worker.ready ? "ok" : "degraded",
      database: "ready",
      worker,
      runtimeMode: "real",
      textProviderConfigured: isConfigured("text") || Boolean(process.env.OLLAMA_BASE_URL || process.env.OPENAI_TEXT_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY),
      imageProviderConfigured: isConfigured("image") || Boolean(process.env.OPENAI_IMAGE_API_KEY ?? process.env.OPENAI_API_KEY),
      textProviderVerified: channels.some((item) => item.enabled && item.capabilities.includes("text") && item.lastTestStatus === "success"),
      imageProviderVerified: channels.some((item) => item.enabled && item.capabilities.includes("image") && item.lastTestStatus === "success")
    }, { status: worker.ready ? 200 : 503 });
  } catch (error) {
    return Response.json({ status: "error", message: error instanceof Error ? error.message : "Database unavailable" }, { status: 503 });
  }
}
