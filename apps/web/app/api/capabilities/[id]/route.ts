import { z } from "zod";
import { toggleCapability } from "@agenthub/db";
import { routeError } from "@/lib/server";
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){try{const{enabled}=z.object({enabled:z.boolean()}).parse(await request.json());return Response.json(await toggleCapability((await params).id,enabled));}catch(error){return routeError(error)}}

