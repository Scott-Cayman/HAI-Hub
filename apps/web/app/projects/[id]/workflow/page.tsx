import { WorkflowCanvas } from "@/components/workflow/workflow-canvas";
export default async function WorkflowPage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <WorkflowCanvas projectId={id} />; }

