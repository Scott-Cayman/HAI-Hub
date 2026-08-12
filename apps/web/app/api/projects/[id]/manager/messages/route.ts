import { z } from "zod";
import { addManagerMessage } from "@agenthub/db";
import { routeError } from "@/lib/server";
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){try{const{id}=await params;const input=z.object({runId:z.string().uuid().nullable().optional(),content:z.string().trim().min(1).max(4000)}).parse(await request.json());await addManagerMessage({projectId:id,runId:input.runId??null,role:"human",content:input.content,messageType:"message",metadata:{}});const reply=await addManagerMessage({projectId:id,runId:input.runId??null,role:"manager",content:"我已记录这条要求。如果当前运行正在等待确认，请使用成果下方的“要求修改”提交，它会成为设计师下一次执行的显式输入。",messageType:"instruction_acknowledged",metadata:{}});return Response.json({id:reply.id,role:reply.role,content:reply.content,createdAt:reply.createdAt,messageType:reply.messageType});}catch(error){return routeError(error)}}

