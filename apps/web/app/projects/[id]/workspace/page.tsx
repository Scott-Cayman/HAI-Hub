import { Suspense } from "react";
import { ProjectWorkspace } from "@/components/workspace/project-workspace";
export default async function WorkspacePage({params}:{params:Promise<{id:string}>}){const{id}=await params;return <Suspense fallback={<div className="canvas-loading">加载项目空间…</div>}><ProjectWorkspace projectId={id}/></Suspense>}

