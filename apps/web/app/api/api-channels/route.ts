import { createApiChannel, listApiChannels } from "@agenthub/db";
import { z } from "zod";
import { routeError } from "@/lib/server";

export const dynamic = "force-dynamic";

const channelSchema = z.object({
  key: z.string().trim().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(80),
  platform: z.enum(["openai", "ollama", "anthropic", "gpt_fastapi", "metaso", "custom"]),
  capabilities: z.array(z.enum(["text", "vision", "image", "embedding", "rerank", "audio", "tools", "other", "web_search", "gpt_web_search", "gpt_image_generation", "gpt_file_read", "gpt_knowledge_retrieval", "gpt_structured_output"])).min(1),
  baseUrl: z.url().refine((value) => /^https?:\/\//i.test(value), "只支持 HTTP 或 HTTPS"),
  authType: z.enum(["none", "bearer", "x-api-key", "api-key-header"]),
  authHeaderName: z.string().trim().max(80).optional().nullable(),
  apiKey: z.string().trim().max(4096).optional().nullable(),
  defaultModel: z.string().trim().max(160).optional().nullable(),
  config: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional()
});

export async function GET() {
  try { return Response.json({ channels: await listApiChannels() }); }
  catch (error) { return routeError(error); }
}

export async function POST(request: Request) {
  try { return Response.json(await createApiChannel(channelSchema.parse(await request.json())), { status: 201 }); }
  catch (error) { return routeError(error); }
}
