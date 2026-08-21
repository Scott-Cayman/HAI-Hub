import { getApiChannel, removeApiChannel, updateApiChannel } from "@agenthub/db";
import { z } from "zod";
import { jsonNotFound, routeError } from "@/lib/server";

const patchSchema = z.object({
  key: z.string().trim().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  name: z.string().trim().min(2).max(80).optional(),
  platform: z.enum(["openai", "ollama", "anthropic", "gpt_fastapi", "metaso", "custom"]).optional(),
  capabilities: z.array(z.enum(["text", "vision", "image", "embedding", "rerank", "audio", "tools", "other", "web_search", "gpt_web_search", "gpt_image_generation", "gpt_file_read", "gpt_knowledge_retrieval", "gpt_structured_output"])).min(1).optional(),
  baseUrl: z.url().refine((value) => /^https?:\/\//i.test(value), "只支持 HTTP 或 HTTPS").optional(),
  authType: z.enum(["none", "bearer", "x-api-key", "api-key-header"]).optional(),
  authHeaderName: z.string().trim().max(80).optional().nullable(),
  apiKey: z.string().trim().max(4096).optional().nullable(),
  clearApiKey: z.boolean().optional(),
  defaultModel: z.string().trim().max(160).optional().nullable(),
  config: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional()
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const item = await getApiChannel((await params).id); return item ? Response.json(item) : jsonNotFound("API 渠道"); }
  catch (error) { return routeError(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const item = await updateApiChannel((await params).id, patchSchema.parse(await request.json())); return item ? Response.json(item) : jsonNotFound("API 渠道"); }
  catch (error) { return routeError(error); }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return await removeApiChannel((await params).id) ? new Response(null, { status: 204 }) : jsonNotFound("API 渠道"); }
  catch (error) { return routeError(error); }
}
