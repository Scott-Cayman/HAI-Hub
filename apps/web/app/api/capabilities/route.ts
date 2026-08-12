import { listCapabilities } from "@agenthub/db";
import { routeError } from "@/lib/server";
export const dynamic="force-dynamic";
export async function GET(){try{return Response.json(await listCapabilities())}catch(error){return routeError(error)}}

