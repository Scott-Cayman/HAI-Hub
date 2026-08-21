import { z } from "zod";
import { testApiChannel } from "@/lib/api-channel-test";
import { routeError } from "@/lib/server";

const schema = z.object({ mode: z.enum(["connectivity", "communication"]), capability: z.enum(["text", "vision", "image", "embedding", "rerank", "audio", "tools", "other", "web_search", "gpt_web_search", "gpt_image_generation", "gpt_file_read", "gpt_knowledge_retrieval", "gpt_structured_output"]).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { mode, capability } = schema.parse(await request.json());
    const result = await testApiChannel((await params).id, mode, capability);
    return Response.json(result);
  } catch (error) { return routeError(error); }
}
