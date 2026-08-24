"use client";

import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow
} from "@xyflow/react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  Clock3,
  FileText,
  Image as ImageIcon,
  ListChecks,
  PackageCheck,
  Sparkles,
  UserRound
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { WorkflowEdge, type WorkflowFlowEdge } from "@/components/workflow/workflow-edge";
import { WorkflowNodeCard, type WorkflowFlowNode } from "@/components/workflow/workflow-node-card";
import { resolvePmCommunication } from "@/components/workspace/workflow-activity";
import type { Artifact, EmployeeOption, NodeRunStatus, RunEvent, RunSnapshot, WorkflowDefinition, WorkflowNode } from "@/lib/types";

type Props = {
  definition: WorkflowDefinition;
  employees: EmployeeOption[];
  snapshot: RunSnapshot | undefined;
  events: RunEvent[];
  statusByNode: Record<string, NodeRunStatus>;
  onOpenArtifact: (artifact: Artifact) => void;
  onOpenDelivery: () => void;
};

const nodeTypes = { workflowNode: WorkflowNodeCard };
const edgeTypes = { workflowEdge: WorkflowEdge };

export function LiveWorkflowFactory({ definition, employees, snapshot, events, statusByNode, onOpenArtifact, onOpenDelivery }: Props) {
  const soloMode = definition.metadata?.mode === "employee_solo";
  const enabledNodes = useMemo(() => definition.nodes.filter((node) => node.enabled), [definition.nodes]);
  const [manualNodeId, setManualNodeId] = useState<string | null>(null);
  const [detailsPreference, setDetailsPreference] = useState<boolean | null>(null);
  const detailsOpen = detailsPreference ?? snapshot?.status !== "completed";
  const selectedNodeId = manualNodeId ?? snapshot?.currentNodeId ?? enabledNodes[0]?.id ?? null;
  const selectedNode = enabledNodes.find((node) => node.id === selectedNodeId) ?? enabledNodes[0];
  const managerNode = enabledNodes.find((node) => node.nodeType === "manager");
  const reportNodes = enabledNodes.filter((node) => node.id !== managerNode?.id && node.metadata?.reportsToPm === true);
  const pmCommunication = resolvePmCommunication({ events, currentNodeId: snapshot?.currentNodeId ?? null, reportNodeIds: reportNodes.map((node) => node.id) });
  const latestPmModelEvent = [...events].reverse().find((event) => (event.nodeId === managerNode?.id || event.nodeId === "__pm_plan__") && (event.eventType === "MODEL_STREAM" || event.eventType === "MODEL_STATUS"));
  const pmLiveStatus = snapshot?.status === "completed" ? "实时过程已归档" : latestPmModelEvent?.eventType === "MODEL_STREAM" ? "正在生成与组织结果" : latestPmModelEvent ? "模型正在工作" : "等待下一项调度";

  const nodes = useMemo<WorkflowFlowNode[]>(() => enabledNodes.map((node, index) => {
    const employee = employees.find((item) => item.id === node.assigneeEmployeeId);
    const status = statusByNode[node.id] ?? "waiting";
    const manager = node.nodeType === "manager";
    return {
      id: node.id,
      type: "workflowNode",
      position: node.position,
      draggable: false,
      selectable: true,
      selected: selectedNodeId === node.id,
      data: {
        label: node.name,
        nodeType: node.nodeType,
        employeeName: employee?.name ?? roleLabel(node),
        employeeAvatar: employee?.avatar,
        enabled: node.enabled,
        optional: node.optional,
        requiresHumanConfirmation: node.requiresHumanConfirmation,
        hasIncomingConnection: definition.edges.some((edge) => edge.targetNodeId === node.id),
        hasOutgoingConnection: definition.edges.some((edge) => edge.sourceNodeId === node.id),
        isProjectManagerNode: manager,
        pmRole: employee?.role ?? "项目统筹与决策",
        pmStatusTone: status === "completed" ? "completed" : status === "failed" || status === "waiting_human" ? "review" : "waiting",
        pmStatusText: `${managerStatusText(snapshot?.status, status)} · 点击查看 PM 台账`,
        pmLiveStatus,
        pmTeamSize: Math.max(0, new Set(enabledNodes.map((item) => item.assigneeEmployeeId).filter(Boolean)).size - 1),
        reportsToPm: node.metadata?.reportsToPm === true,
        runtimeStatus: status,
        runtimeCurrent: snapshot?.currentNodeId === node.id || status === "running" || status === "waiting_human",
        index: manager ? 0 : index
      }
    };
  }), [definition.edges, employees, enabledNodes, pmLiveStatus, selectedNodeId, snapshot?.currentNodeId, snapshot?.status, statusByNode]);

  const edges = useMemo<WorkflowFlowEdge[]>(() => {
    const regular = definition.edges.flatMap((edge) => {
      if (!enabledNodes.some((node) => node.id === edge.sourceNodeId) || !enabledNodes.some((node) => node.id === edge.targetNodeId)) return [];
      const source = statusByNode[edge.sourceNodeId] ?? "waiting";
      const target = statusByNode[edge.targetNodeId] ?? "waiting";
      const completed = source === "completed" && target === "completed";
      const active = source === "completed" && ["queued", "running", "waiting_human", "completed"].includes(target) || source === "running";
      const muted = Boolean(pmCommunication);
      const color = completed ? "#35a87f" : active ? "#526cf0" : "#b6c0cc";
      return [{
        id: edge.id,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
        sourceHandle: "out",
        targetHandle: "in",
        type: "workflowEdge" as const,
        animated: false,
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 9, height: 9, color },
        className: `runtime-workflow-edge ${active ? "is-active" : ""} ${completed ? "is-complete" : ""} ${muted ? "is-muted" : ""}`,
        style: { stroke: color, strokeWidth: completed || active ? 1.8 : 1.25 },
        data: { color, kind: "handoff" as const, flowDuration: active ? 1.7 : 2.8 }
      }];
    });
    if (!managerNode) return regular;
    const control = reportNodes.map((node) => {
      const focused = pmCommunication?.nodeId === node.id;
      const dispatching = focused && pmCommunication?.direction === "pm-to-employee";
      const color = focused ? "#28a97c" : "#9aa8b5";
      return {
        id: `runtime-pm-${node.id}`,
        source: dispatching ? managerNode.id : node.id,
        target: dispatching ? node.id : managerNode.id,
        sourceHandle: dispatching ? "pm-gateway" : "out",
        targetHandle: dispatching ? "in" : "pm-gateway",
        type: "workflowEdge" as const,
        animated: false,
        selectable: false,
        focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 8, height: 8, color },
        className: `runtime-workflow-edge pm-control-edge ${focused ? "is-focused is-active" : pmCommunication ? "is-muted" : "is-idle-control"}`,
        style: { stroke: color, strokeWidth: focused ? 2.25 : 1.15, strokeDasharray: focused ? "3 6" : "4 8" },
        data: { color, kind: dispatching ? "pm-dispatch" as const : "pm-report" as const, flowDuration: focused ? 1.25 : 2.8 }
      };
    });
    return [...regular, ...control];
  }, [definition.edges, enabledNodes, managerNode, pmCommunication, reportNodes, statusByNode]);

  const selectedRuns = snapshot?.nodeRuns.filter((item) => item.nodeId === selectedNode?.id || (selectedNode?.nodeType === "manager" && item.nodeId === "__pm_plan__")) ?? [];
  const selectedRunIds = new Set(selectedRuns.map((item) => item.id));
  const generatedArtifacts = (snapshot?.artifacts ?? []).filter((artifact) => artifact.nodeRunId && selectedRunIds.has(artifact.nodeRunId)).reverse();
  const deliveryArtifact = selectedNode?.nodeType === "deliverable" ? generatedArtifacts.find((artifact) => artifact.artifactType === "deliverable") : undefined;
  const deliveryArtifactIds = deliveryArtifact ? deliveryItems(deliveryArtifact).map((item) => item.artifactId) : [];
  const artifactById = new Map((snapshot?.artifacts ?? []).map((artifact) => [artifact.id, artifact]));
  const selectedArtifacts = deliveryArtifactIds.length ? deliveryArtifactIds.map((id) => artifactById.get(id)).filter((artifact): artifact is Artifact => !!artifact) : generatedArtifacts;
  const selectedEvents = events.filter((event) => event.nodeId === selectedNode?.id || (selectedNode?.nodeType === "manager" && event.nodeId === "__pm_plan__"));
  const lastAttemptIndex = selectedEvents.reduce((found, event, index) => event.eventType === "MODEL_STATUS" && ["started", "repairing"].includes(String(event.payload.status)) ? index : found, -1);
  const selectedStream = selectedEvents.slice(lastAttemptIndex + 1).filter((event) => event.eventType === "MODEL_STREAM");
  const thinkingText = selectedStream.filter((event) => event.payload.streamType === "thinking").map((event) => String(event.payload.delta ?? "")).join("").slice(-2400);
  const outputText = selectedStream.filter((event) => event.payload.streamType === "output").map((event) => String(event.payload.delta ?? "")).join("").slice(0, 4200);
  const selectedEmployee = employees.find((employee) => employee.id === selectedNode?.assigneeEmployeeId);
  const selectedStatus = selectedNode ? statusByNode[selectedNode.id] ?? "waiting" : "waiting";
  const activeCount = Object.values(statusByNode).filter((status) => status === "running" || status === "waiting_human").length;
  const latestSelectedRun = selectedRuns[selectedRuns.length - 1];
  const latestRunEvents = latestSelectedRun ? selectedEvents.filter((event) => event.nodeRunId === latestSelectedRun.id) : selectedEvents;
  const latestModelStarted = [...latestRunEvents].reverse().find((event) => event.eventType === "MODEL_STATUS" && event.payload.status === "started");
  const latestBatch = [...latestRunEvents].reverse().find((event) => event.eventType === "MODEL_STATUS" && ["batch_started", "batch_expanding", "batch_completed"].includes(String(event.payload.status)));
  const latestFailure = [...latestRunEvents].reverse().find((event) => event.eventType === "NODE_FAILED");
  const latestActivity = latestRunEvents[latestRunEvents.length - 1];
  const hasFirstByte = latestRunEvents.some((event) => event.eventType === "MODEL_STREAM");
  const startedEvent = latestRunEvents.find((event) => event.eventType === "NODE_STARTED") ?? latestModelStarted;
  const [runtimeClock, setRuntimeClock] = useState(() => Date.now());
  useEffect(() => {
    if (selectedStatus !== "running") return;
    const timer = window.setInterval(() => setRuntimeClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [latestSelectedRun?.id, selectedStatus]);
  const elapsed = startedEvent ? formatElapsed(Math.max(0, runtimeClock - new Date(startedEvent.createdAt).getTime())) : "刚刚";
  const runtimeModel = latestModelStarted ? displayModel(String(latestModelStarted.payload.modelId ?? "")) : "";
  const batchProgress = latestBatch ? `批次 ${Number(latestBatch.payload.batchIndex ?? 1)}/${Number(latestBatch.payload.batchTotal ?? 1)} · ${String(latestBatch.payload.batchLabel ?? "内容生成")}` : "正在准备本批次";
  const projectTasks = snapshot?.tasks.filter((task) => task.taskKey !== "workflow") ?? [];
  const acceptedTasks = projectTasks.filter((task) => task.acceptanceStatus === "accepted").length;

  return (
    <section className={`project-factory-panel is-${snapshot?.status ?? "draft"} ${detailsOpen ? "is-details-open" : "is-details-collapsed"}`}>
      <header>
        <div><p>LIVE WORKFLOW</p><h2>工作流实时画布</h2><span>{soloMode ? "当前员工独立执行，任务成果会直接流入交付结果" : "沿用配置画布，节点状态、成果流转和 PM 汇报连线实时更新"}</span></div>
        <div className={`project-factory-state is-${snapshot?.status ?? "draft"}`}><i />{factoryState(snapshot?.status, activeCount)}</div>
      </header>
      <div className="project-factory-canvas runtime-flow-stage">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesReconnectable={false}
          elementsSelectable
          onNodeClick={(_, node) => {
            setManualNodeId(node.id);
            const selected = enabledNodes.find((item) => item.id === node.id);
            if (selected?.nodeType === "deliverable") {
              setDetailsPreference(false);
              onOpenDelivery();
              return;
            }
            setDetailsPreference(true);
          }}
          fitView
          fitViewOptions={{ padding: .2, minZoom: .36, maxZoom: 1.05 }}
          minZoom={.3}
          maxZoom={1.45}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={28} size={1} color="#dfe7e3" />
          <Controls position="bottom-left" showInteractive={false} fitViewOptions={{ padding: .2, maxZoom: 1.05 }} />
        </ReactFlow>
        {!enabledNodes.length && <div className="project-factory-empty"><Bot size={25}/><strong>工作流还没有可执行环节</strong></div>}
      </div>
      {selectedNode && (
        <div className={`project-stage-inspector is-${selectedStatus} ${selectedNode.nodeType === "manager" ? "is-manager-stage" : ""} ${detailsOpen ? "is-open" : "is-collapsed"}`}>
          <header><span>{nodeIcon(selectedNode)}</span><div><small>SELECTED STAGE</small><strong>{selectedNode.name}</strong><p>{selectedEmployee?.name ?? roleLabel(selectedNode)} · {nodeStatus(selectedStatus)}</p></div><i /><button type="button" className="project-stage-drawer-toggle" onClick={() => setDetailsPreference(!detailsOpen)} aria-label={detailsOpen ? "收起阶段详情" : "向上展开阶段详情"}>{detailsOpen ? <ChevronDown size={14}/> : <ChevronUp size={14}/>}<b>{detailsOpen ? "收起" : "展开详情"}</b></button></header>
          {detailsOpen && selectedNode.nodeType === "manager" && <div className="project-pm-task-drawer">
            <header><span><ListChecks size={17}/></span><div><strong>PM Task 台账</strong><small>点击 PM 节点即可查看任务下放、验收与当前状态</small></div><b>{acceptedTasks} / {projectTasks.length} 已验收</b></header>
            <section className="project-pm-live-process"><header><Sparkles size={13}/><strong>PM 实时工作过程</strong><span>{pmLiveStatus}</span></header>{thinkingText || outputText ? <p>{streamPreview(outputText || thinkingText)}</p> : <p>PM 的模型调用、分析与调度过程会在执行时显示在这里。</p>}</section>
            <div>{projectTasks.map((task, index) => {
              const status = task.acceptanceStatus === "accepted" ? "completed" : task.acceptanceStatus === "rejected" ? "failed" : task.status === "waiting_human" ? "waiting_human" : task.status === "in_progress" || task.status === "submitted" ? "running" : "waiting";
              return <article className={`is-${status}`} key={task.id} title={task.acceptanceNote ?? task.objective}><span>{status === "completed" ? <Check size={13}/> : index + 1}</span><div><strong>{task.title}</strong><small>{task.assignee ? `${task.assignee} · ` : ""}{taskAcceptanceLabel(task.acceptanceStatus, task.status)}</small></div></article>;
            })}{!projectTasks.length && <p>项目启动后，PM 会在这里建立并验收每一项 Task。</p>}</div>
          </div>}
          {detailsOpen && selectedNode.nodeType !== "manager" && <><div className="project-stage-live-output">
            {selectedStatus === "running" && <div className="project-stage-runtime-meta"><span>{runtimeModel || "模型准备中"}</span><span>{batchProgress}</span><span>第 {latestSelectedRun?.attempt ?? 1} 次执行</span><span>已运行 {elapsed}</span></div>}
            {thinkingText && <section><label><Sparkles size={12}/> 正在分析</label><p>{thinkingText}</p></section>}
            {outputText && <section><label><Sparkles size={12}/> 实时输出</label><p>{streamPreview(outputText)}</p></section>}
            {!thinkingText && !outputText && selectedStatus === "running" && <div className="project-stage-pending"><Sparkles size={17}/><span><strong>{latestModelStarted ? hasFirstByte ? "模型正在持续生成" : "模型请求已发出，等待首段输出" : "正在整理上游输入"}</strong><small>{latestActivity ? `最近活动 ${formatElapsed(Math.max(0, runtimeClock - new Date(latestActivity.createdAt).getTime()))}前` : "运行事件到达后会自动更新"}</small></span></div>}
            {!thinkingText && !outputText && selectedStatus === "waiting_human" && <div className="project-stage-pending is-review"><CircleAlert size={17}/><span><strong>正在等待你的确认</strong><small>请在上方确认区决定是否继续流转</small></span></div>}
            {!thinkingText && !outputText && ["waiting", "queued"].includes(selectedStatus) && <div className="project-stage-pending is-waiting"><Clock3 size={17}/><span><strong>等待上游交付</strong><small>{soloMode ? "前置步骤完成后会自动进入本任务" : "前置环节验收后，PM 会自动下放本任务"}</small></span></div>}
            {!thinkingText && !outputText && selectedStatus === "completed" && <div className="project-stage-pending is-complete"><Check size={17}/><span><strong>本环节已完成</strong><small>{selectedArtifacts.length ? `已沉淀 ${selectedArtifacts.length} 份可预览成果` : "执行记录已归档"}</small></span></div>}
            {selectedStatus === "failed" && <div className="project-stage-pending is-error"><CircleAlert size={17}/><span><strong>{failureHeading(String(latestFailure?.payload.error ?? snapshot?.error ?? ""))}</strong><small>{friendlyRuntimeError(String(latestFailure?.payload.error ?? snapshot?.error ?? ""))}</small></span></div>}
          </div>
          <div className="project-stage-artifacts">
            <header><strong>{selectedNode.nodeType === "deliverable" && deliveryArtifactIds.length ? "正式交付清单" : "环节交付物"}</strong><span>{selectedArtifacts.length}</span></header>
            <div>{selectedArtifacts.map((artifact) => <button type="button" onClick={() => onOpenArtifact(artifact)} key={artifact.id}>{artifact.artifactType === "image" ? <img src={`/api/artifacts/${artifact.id}/content`} alt=""/> : <span><FileText size={16}/></span>}<div><strong>{artifact.title}</strong><small>V{artifact.version} · 点击预览</small></div><ChevronRight size={14}/></button>)}{!selectedArtifacts.length && <p>当前环节还没有可展示的交付物。</p>}</div>
          </div>
          </>}
        </div>
      )}
    </section>
  );
}

function deliveryItems(artifact: Artifact) {
  const items = artifact.content?.items;
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is { artifactId: string } => !!item && typeof item === "object" && typeof (item as { artifactId?: unknown }).artifactId === "string");
}

function nodeIcon(node: WorkflowNode) {
  if (node.nodeType === "manager") return <Bot size={16}/>;
  if (node.nodeType === "human_confirmation") return <UserRound size={16}/>;
  if (node.nodeType === "deliverable") return <PackageCheck size={16}/>;
  if (/视觉|图片/.test(node.name)) return <ImageIcon size={16}/>;
  return <Sparkles size={16}/>;
}
function roleLabel(node: WorkflowNode) { return node.nodeType === "human_confirmation" ? "由你确认" : node.nodeType === "deliverable" ? "项目正式归档" : node.nodeType === "manager" ? "项目 PM" : "等待指派员工"; }
function nodeStatus(status: string) { return ({ waiting: "等待中", queued: "准备中", running: "执行中", waiting_human: "待确认", completed: "已完成", failed: "需处理", disabled: "已停用" } as Record<string, string>)[status] ?? status; }
function managerStatusText(runStatus: string | undefined, nodeStatusValue: NodeRunStatus) { if (runStatus === "failed") return "运行已安全停止，等待调整后重新执行"; if (runStatus === "completed") return "项目任务与正式交付已全部完成"; if (nodeStatusValue === "running") return "正在统筹任务下放、验收与下一步决策"; return "等待项目团队递交下一项阶段成果"; }
function taskAcceptanceLabel(acceptance: string, status: string) { if (acceptance === "accepted") return "PM 已验收"; if (acceptance === "rejected") return "PM 已退回"; if (acceptance === "human_required") return "等你确认"; if (status === "submitted") return "已递交，PM 验收中"; if (status === "in_progress") return "PM 已下放"; return "等待下放"; }
function factoryState(status: string | undefined, activeCount: number) { if (!status) return "等待启动"; if (status === "completed") return "全部完成"; if (status === "failed") return "运行异常"; if (status === "pausing") return "正在保存检查点"; if (status === "paused") return "执行已暂停"; if (status === "waiting_human") return "等待确认"; return activeCount > 0 ? `${activeCount} 个环节运作中` : "正在调度"; }
function formatElapsed(milliseconds: number) { const seconds = Math.floor(milliseconds / 1_000); if (seconds < 60) return `${seconds} 秒`; const minutes = Math.floor(seconds / 60); const rest = seconds % 60; if (minutes < 60) return `${minutes} 分 ${rest} 秒`; return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`; }
function displayModel(modelId: string) { if (/deepseek-v4-flash/i.test(modelId)) return "DeepSeek V4 Flash"; return modelId || "模型准备中"; }
function failureHeading(value: string) { if (/合法 JSON|结构化结果|结构校验/i.test(value)) return "本批次结构校验未通过"; if (/timeout|超时|请求时限|aborted/i.test(value)) return "本批次未能按时完成"; return "本批次执行未完成"; }
function friendlyRuntimeError(value: string) { if (/timeout|超时|请求时限|aborted/i.test(value)) return "模型超过当前请求时限，系统已保留上游成果和检查点，可从失败位置继续。"; return value || "系统已保留检查点，可从失败位置继续。"; }
function streamPreview(value: string) {
  const text = value.trim();
  if (!text) return "模型正在组织结构化成果。";
  if (!text.startsWith("{") && !text.startsWith("[")) return text.replace(/^#{1,4}\s+/gm, "").replace(/\*\*([^*]+)\*\*/g, "$1");
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "结构化成果已生成，正在整理为可视化内容。";
    const record = parsed as Record<string, unknown>;
    if (typeof record.summary === "string") return record.summary;
    const understanding = record.projectUnderstanding;
    if (understanding && typeof understanding === "object" && !Array.isArray(understanding)) {
      const background = (understanding as Record<string, unknown>).background;
      const count = Array.isArray(record.tasks) ? record.tasks.length : 0;
      return `${typeof background === "string" ? background : "PM 已完成项目理解。"}${count ? ` 已拆解 ${count} 项执行任务，并为每项设置验收标准。` : ""}`;
    }
    return "结构化成果已生成，点击交付物即可查看完整内容。";
  } catch {
    return "模型正在生成并校验结构化成果；完整结果通过校验后会自动转换为可读内容。";
  }
}
