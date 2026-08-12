import { z } from "zod";
import { testApiChannel } from "@/lib/api-channel-test";
import { routeError } from "@/lib/server";

const schema = z.object({ mode: z.enum(["connectivity", "communication"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { mode } = schema.parse(await request.json());
    const result = await testApiChannel((await params).id, mode);
    return Response.json(result);
  } catch (error) { return routeError(error); }
}
