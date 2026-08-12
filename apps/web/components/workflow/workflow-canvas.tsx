"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Background,
  BackgroundVariant,
  MarkerType,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type ReactFlowInstance
} from "@xyflow/react";
import {
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Copy,
  FileImage,
  FileOutput,
  GripVertical,
  LoaderCircle,
  MessageCircleMore,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Upload,
  UserRound,
  UserPlus,
  Waypoints,
  X
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import { StudioAvatar, StudioRail } from "@/components/studio-rail";
import { ProductHeader } from "@/components/app-shell";
import { api } from "@/lib/api";
import { createClientId } from "@/lib/client-id";
import type { EmployeeOption, WorkStageTemplate, WorkflowEdge, WorkflowNode, WorkflowPayload } from "@/lib/types";
import { useWorkflowStore } from "@/stores/workflow-store";
import { NodeInspector } from "./node-inspector";
import { WorkflowNodeCard, type WorkflowFlowNode } from "./workflow-node-card";

const nodeTypes = { workflowNode: WorkflowNodeCard };
type HireDragPayload = { kind: "employee"; employeeId: string } | { kind: "human" };
type CanvasContextMenu = { x: number; y: number; nodeId?: string; insertionIndex: number };

export function WorkflowCanvas({ projectId }: { projectId: string }) {
  const router = useRouter();
  const importRef = useRef<HTMLInputElement>(null);
  const flowRef = useRef<ReactFlowInstance<WorkflowFlowNode, Edge> | null>(null);
  const { definition, history, selectedNodeId, dirty, setDefinition, selectNode, updatePosition, addNode, insertNodeAt, removeNodes, addEdge, removeEdges, undo, markSaved } = useWorkflowStore();
  const [chatOpen, setChatOpen] = useState(false);
  const [managerText, setManagerText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [draggedHire, setDraggedHire] = useState<HireDragPayload | null>(null);
  const [nodeMenuOpen, setNodeMenuOpen] = useState(false);
  const [customNodeName, setCustomNodeName] = useState("");
  const [pendingInsertionIndex, setPendingInsertionIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenu | null>(null);
  const payload = useQuery({ queryKey: ["workflow", projectId], queryFn: () => api<WorkflowPayload>(`/api/projects/${projectId}/workflow`) });
  const stageTemplates = useQuery({ queryKey: ["work-stage-templates"], queryFn: () => api<WorkStageTemplate[]>("/api/work-stage-templates") });

  useEffect(() => {
    if (!payload.data) return;
    const normalized = {
      ...payload.data.definition,
      nodes: payload.data.definition.nodes.map((node, index) => ({
        ...node,
        position: { x: index * 166, y: 46 }
      }))
    };
    setDefinition(normalized);
    selectNode(normalized.nodes[Math.min(3, normalized.nodes.length - 1)]?.id ?? null);
  }, [payload.data, selectNode, setDefinition]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("click", close); window.removeEventListener("scroll", close, true); };
  }, [contextMenu]);

  const employees = useMemo(() => payload.data?.employees ?? [], [payload.data?.employees]);
  const activeEmployees = useMemo(() => employees.filter((employee) => employee.status === "active"), [employees]);
  const nodes = useMemo<WorkflowFlowNode[]>(() => definition?.nodes.map((node, index) => ({
    id: node.id,
    type: "workflowNode",
    position: node.position,
    selected: node.id === selectedNodeId,
    data: {
      label: node.name,
      nodeType: node.nodeType,
      employeeName: employeeName(node, employees),
      employeeAvatar: employees.find((item) => item.id === node.assigneeEmployeeId)?.avatar,
      enabled: node.enabled,
      optional: node.optional,
      requiresHumanConfirmation: node.requiresHumanConfirmation,
      index
    }
  })) ?? [], [definition, employees, selectedNodeId]);
  const edges = useMemo<Edge[]>(() => definition?.edges.map((edge) => ({
    id: edge.id,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    type: "straight",
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, width: 13, height: 13, color: "#5f6fff" },
    className: "sequence-edge",
    style: { stroke: "#6674ff", strokeWidth: 1.5 }
  })) ?? [], [definition]);

  const save = useMutation({
    mutationFn: () => api(`/api/workflows/${payload.data?.workflowId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ definition, expectedVersion: payload.data?.version }) }),
    onSuccess: () => { markSaved(); setNotice("工作流已保存为新版本"); setTimeout(() => setNotice(null), 2200); payload.refetch(); }
  });
  const start = useMutation({
    mutationFn: async () => { if (dirty) await save.mutateAsync(); return api<{ runId: string }>("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, workflowId: payload.data?.workflowId }) }); },
    onSuccess: ({ runId }) => router.push(`/projects/${projectId}/workspace?run=${runId}`)
  });
  const manager = useMutation({
    mutationFn: () => api<{ message: string; proposal?: { node: WorkflowNode; edgeBefore?: WorkflowEdge; edgeAfter?: WorkflowEdge; removeEdgeId?: string } }>(`/api/projects/${projectId}/manager`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: managerText, workflow: definition }) }),
    onSuccess: (result) => { if (result.proposal) { const proposal = result.proposal; if (proposal.removeEdgeId) removeEdges([proposal.removeEdgeId]); addNode(proposal.node); if (proposal.edgeBefore) addEdge(proposal.edgeBefore); if (proposal.edgeAfter) addEdge(proposal.edgeAfter); } setNotice(result.message); setManagerText(""); }
  });

  const onNodesChange = useCallback((changes: NodeChange<Node>[]) => {
    for (const change of changes) {
      if (change.type === "position" && change.position) updatePosition(change.id, change.position);
      if (change.type === "remove") removeNodes([change.id]);
      if (change.type === "select" && change.selected) selectNode(change.id);
    }
  }, [removeNodes, selectNode, updatePosition]);
  const onEdgesChange = useCallback((changes: EdgeChange<Edge>[]) => { const removed = changes.filter((change) => change.type === "remove").map((change) => change.id); if (removed.length) removeEdges(removed); }, [removeEdges]);
  const onConnect = useCallback((connection: Connection) => { if (!connection.source || !connection.target) return; addEdge({ id: `edge-${createClientId()}`, sourceNodeId: connection.source, targetNodeId: connection.target, mappings: [{ sourcePath: "/content", targetPath: "/inputs", required: true }] }); }, [addEdge]);
  const insertHiredNode = useCallback((hire: HireDragPayload, index: number) => {
    const nodeId = `node-${createClientId()}`;
    if (hire.kind === "human") {
      insertNodeAt({
        id: nodeId,
        nodeType: "human_confirmation",
        name: "人工确认",
        description: "由项目负责人检查上游成果，给出通过、修改、重新生成或终止的判断。",
        inputBindings: [],
        requiredCapabilities: [],
        requiresHumanConfirmation: true,
        optional: false,
        enabled: true,
        position: { x: index * 166, y: 46 },
        retryPolicy: { maxAttempts: 1 }
      }, index);
      setNotice("已插入人工确认工作环节，并自动连接前后流程");
      return;
    }
    const employee = employees.find((item) => item.id === hire.employeeId);
    if (!employee) return;
    insertNodeAt({
      id: nodeId,
      nodeType: employee.name.includes("Manager") ? "manager" : "agent_task",
      name: employee.role || `${employee.name}任务`,
      description: employee.description ?? "",
      assigneeEmployeeId: employee.id,
      assigneeEmployeeVersionId: employee.versionId,
      defaultInstruction: `请以${employee.role}的身份完成本环节任务，并输出可供下游继续使用的结构化成果。`,
      inputBindings: [],
      requiredCapabilities: employee.capabilities.map((capability) => capability.key),
      requiresHumanConfirmation: false,
      optional: false,
      enabled: true,
      position: { x: index * 166, y: 46 },
      retryPolicy: { maxAttempts: 2 }
    }, index);
    setNotice(`${employee.name} 已加入工作流，并自动生成「${employee.role}」工作环节`);
  }, [employees, insertNodeAt]);
  const onHireDragStart = (event: DragEvent<HTMLElement>, hire: HireDragPayload) => {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("application/x-agenthub-hire", JSON.stringify(hire));
    event.dataTransfer.setData("text/plain", hire.kind === "human" ? "human-collaborator" : hire.employeeId);
    setDraggedHire(hire);
  };
  const onHireDragEnd = () => setDraggedHire(null);
  const onCanvasDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!draggedHire) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onCanvasDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    let hire = draggedHire;
    const serialized = event.dataTransfer.getData("application/x-agenthub-hire");
    if (serialized) {
      try { hire = JSON.parse(serialized) as HireDragPayload; } catch { hire = draggedHire; }
    }
    if (hire && definition) {
      const flowPosition = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const flowX = flowPosition?.x ?? definition.nodes.length * 166;
      const foundIndex = definition.nodes.findIndex((node) => flowX < node.position.x + 67);
      insertHiredNode(hire, foundIndex < 0 ? definition.nodes.length : foundIndex);
    }
    setDraggedHire(null);
  };
  const nextInsertionIndex = () => {
    if (!definition) return 0;
    if (pendingInsertionIndex !== null) return Math.max(0, Math.min(pendingInsertionIndex, definition.nodes.length));
    const selectedIndex = definition.nodes.findIndex((node) => node.id === selectedNodeId);
    if (selectedIndex >= 0) return definition.nodes[selectedIndex]?.nodeType === "deliverable" ? selectedIndex : selectedIndex + 1;
    const deliverableIndex = definition.nodes.findIndex((node) => node.nodeType === "deliverable");
    return deliverableIndex >= 0 ? deliverableIndex : definition.nodes.length;
  };
  const addTemplateNode = (template: WorkStageTemplate) => {
    const index = nextInsertionIndex();
    const assignee = activeEmployees.find((employee) => employee.id === template.defaultEmployeeId);
    insertNodeAt({
      id: `node-${createClientId()}`,
      nodeType: template.nodeType,
      name: template.name,
      description: template.description,
      assigneeEmployeeId: assignee?.id,
      assigneeEmployeeVersionId: assignee?.versionId,
      defaultInstruction: template.defaultInstruction || (template.nodeType === "human_confirmation" ? "请审核上游成果并给出明确决策。" : `请完成${template.name}，输出结构化成果供下游工作环节使用。`),
      inputBindings: [],
      requiredCapabilities: template.requiredCapabilities,
      requiresHumanConfirmation: template.nodeType === "human_confirmation",
      optional: false,
      enabled: true,
      position: { x: index * 166, y: 46 },
      retryPolicy: { maxAttempts: template.nodeType === "human_confirmation" ? 1 : 2 },
      metadata: { workStageTemplateId: template.id, workStageTemplateKey: template.key }
    }, index);
    setNodeMenuOpen(false);
    setPendingInsertionIndex(null);
    setNotice(`已添加「${template.name}」并自动连接前后流程`);
  };
  const addCustomNode = () => {
    const name = customNodeName.trim();
    if (!name) return;
    const index = nextInsertionIndex();
    insertNodeAt({ id: `node-${createClientId()}`, nodeType: "agent_task", name, description: "请在右侧选择协作员工，并补充任务要求与预期输出。", inputBindings: [], requiredCapabilities: [], requiresHumanConfirmation: false, optional: false, enabled: true, position: { x: index * 166, y: 46 }, retryPolicy: { maxAttempts: 2 } }, index);
    setCustomNodeName("");
    setNodeMenuOpen(false);
    setPendingInsertionIndex(null);
    setNotice(`已添加自定义工作环节「${name}」，请在右侧配置协作员工`);
  };
  const duplicateSelectedNode = () => {
    const sourceIndex = definition?.nodes.findIndex((node) => node.id === selectedNodeId) ?? -1;
    const source = sourceIndex >= 0 ? definition?.nodes[sourceIndex] : undefined;
    if (!source) return;
    const index = source.nodeType === "deliverable" ? sourceIndex : sourceIndex + 1;
    insertNodeAt({ ...source, id: `node-${createClientId()}`, name: `${source.name} 副本`, position: { x: index * 166, y: 46 }, metadata: { ...(source.metadata ?? {}), duplicatedFrom: source.id } }, index);
    setNodeMenuOpen(false);
    setContextMenu(null);
    setNotice(`已复制工作环节「${source.name}」，员工和任务要求已保留`);
  };
  const openStageMenuAt = (insertionIndex: number) => {
    setPendingInsertionIndex(insertionIndex);
    setContextMenu(null);
    setNodeMenuOpen(true);
  };
  const onNodeContextMenu = useCallback((event: ReactMouseEvent, node: Node) => {
    event.preventDefault();
    const sourceIndex = definition?.nodes.findIndex((item) => item.id === node.id) ?? -1;
    selectNode(node.id);
    setNodeMenuOpen(false);
    setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 224), y: Math.min(event.clientY, window.innerHeight - 190), nodeId: node.id, insertionIndex: sourceIndex < 0 ? definition?.nodes.length ?? 0 : sourceIndex + 1 });
  }, [definition, selectNode]);
  const onPaneContextMenu = useCallback((event: MouseEvent | ReactMouseEvent) => {
    event.preventDefault();
    if (!definition) return;
    const flowPosition = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowX = flowPosition?.x ?? definition.nodes.length * 166;
    const foundIndex = definition.nodes.findIndex((node) => flowX < node.position.x + 67);
    const insertionIndex = foundIndex < 0 ? definition.nodes.length : foundIndex;
    selectNode(null);
    setNodeMenuOpen(false);
    setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 224), y: Math.min(event.clientY, window.innerHeight - 190), insertionIndex });
  }, [definition, selectNode]);
  const exportJson = () => { if (!definition) return; const blob = new Blob([JSON.stringify(definition, null, 2)], { type: "application/json" }); const anchor = document.createElement("a"); anchor.href = URL.createObjectURL(blob); anchor.download = `${definition.name}.workflow.json`; anchor.click(); URL.revokeObjectURL(anchor.href); };
  const importJson = async (file?: File) => { if (!file) return; try { setDefinition(JSON.parse(await file.text()) as WorkflowPayload["definition"]); setNotice("JSON 已载入，保存后创建新版本"); } catch { setNotice("无法读取这个工作流文件"); } };

  if (payload.isLoading || !definition) return <div className="canvas-loading"><LoaderCircle className="spin" /><span>正在准备工作流画布…</span></div>;
  if (payload.isError) return <div className="canvas-loading"><strong>工作流加载失败</strong><span>{payload.error.message}</span></div>;
  const selectedWorkflowNode = definition.nodes.find((node) => node.id === selectedNodeId);

  return (
    <div className="studio-screen studio-workflow-screen">
      <StudioRail active="workflow" />
      <div className="studio-surface">
        <ProductHeader active="workflow" />

        <section className="workflow-reference-head">
          <div><p>项目组建 <b>/</b> 工作流配置</p><span>项目以工作环节驱动，按步骤流转、结果自动沉淀，AI 员工在各环节协同产出，帮助团队高效交付。</span></div>
          <div className="workflow-reference-actions">
            <input ref={importRef} type="file" hidden accept="application/json" onChange={(event) => importJson(event.target.files?.[0])} />
            <button type="button" className="reference-ghost" onClick={() => importRef.current?.click()}><Upload size={17} /> 导入流程</button>
            <button type="button" className="reference-ghost"><CircleHelp size={17} /> 使用指南</button>
            <button type="button" className="reference-ghost" onClick={exportJson}><Save size={17} /> 保存模板</button>
            <button type="button" className="reference-primary" disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? <LoaderCircle className="spin" size={17} /> : <>下一步 <ArrowRight size={18} /></>}</button>
          </div>
        </section>

        <div className="reference-workflow-content">
          <main>
            <section className="reference-flow-card">
              <header className="reference-flow-card-head"><div><Waypoints size={20} /><h2>工作流画布</h2></div><div className="flow-card-actions"><span>{dirty ? "有未保存修改" : `V${payload.data?.version} · 已同步`}</span><button type="button" className={nodeMenuOpen ? "is-open" : ""} aria-expanded={nodeMenuOpen} aria-controls="node-add-panel" onClick={() => { setPendingInsertionIndex(null); setNodeMenuOpen((value) => !value); }}><Plus size={14} /> 添加工作环节 <ChevronDown size={13} /></button></div></header>
              {nodeMenuOpen && <aside className="node-add-panel" id="node-add-panel" aria-label="添加工作环节">
                <header><div><span><Plus size={17} /></span><div><strong>添加工作环节</strong><small>将插入到{pendingInsertionIndex !== null ? `第 ${pendingInsertionIndex + 1} 个位置` : selectedWorkflowNode?.nodeType === "deliverable" ? "正式交付之前" : selectedWorkflowNode ? `「${selectedWorkflowNode.name}」之后` : "正式交付之前"}</small></div></div><button type="button" aria-label="关闭添加工作环节面板" onClick={() => { setNodeMenuOpen(false); setPendingInsertionIndex(null); }}><X size={16} /></button></header>
                <section className="node-custom-create"><label htmlFor="custom-node-name">自定义工作环节</label><div><input id="custom-node-name" value={customNodeName} onChange={(event) => setCustomNodeName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addCustomNode(); }} placeholder="例如：第二轮视觉需求整理" /><button type="button" disabled={!customNodeName.trim()} onClick={addCustomNode}>创建</button></div><small>创建后可在右侧配置协作员工、任务要求和预期输出。</small></section>
                <section className="node-template-section"><div><strong>常用工作环节</strong><span>点击即添加</span></div><div className="node-template-grid">{stageTemplates.data?.map((template) => <button type="button" key={template.id} onClick={() => addTemplateNode(template)}><span>{template.requiredCapabilities.includes("web_search") ? <Search size={17} /> : template.requiredCapabilities.includes("image_generation") ? <FileImage size={17} /> : template.nodeType === "manager" ? <ClipboardList size={17} /> : template.nodeType === "human_confirmation" ? <UserRound size={17} /> : <Sparkles size={17} />}</span><div><strong>{template.name}</strong><small>{template.description}</small></div><Plus size={13} /></button>)}</div></section>
                <footer className="node-library-footer"><Link href="/capabilities#work-stage-library"><Settings2 size={14} /> 管理工作环节库 <ChevronRight size={13} /></Link></footer>
              </aside>}
              <div className={`reference-flow-stage ${draggedHire ? "is-employee-dragging" : ""}`} onDragOver={onCanvasDragOver} onDrop={onCanvasDrop}>
                <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={(instance) => { flowRef.current = instance; }} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => { setContextMenu(null); selectNode(node.id); }} onPaneClick={() => setContextMenu(null)} onNodeContextMenu={onNodeContextMenu} onPaneContextMenu={onPaneContextMenu} fitView fitViewOptions={{ padding: .08, maxZoom: 1 }} minZoom={.55} maxZoom={1.2} deleteKeyCode={["Backspace", "Delete"]} proOptions={{ hideAttribution: true }}>
                  <Background variant={BackgroundVariant.Dots} gap={28} size={1} color="#edf0f7" />
                </ReactFlow>
              </div>
              <div className="workflow-principles">
                <div><Waypoints size={25} /><span><strong>流程可配</strong><small>按项目需求自由增减工作环节</small></span></div><ArrowRight size={18} />
                <div><UserRound size={25} /><span><strong>人机协同</strong><small>AI 员工执行，人类把控关键环节</small></span></div><ArrowRight size={18} />
                <div><FileOutput size={25} /><span><strong>结果流转</strong><small>上一步输出自动作为下一步输入</small></span></div>
              </div>
            </section>

            <section className="recommended-employees">
              <header><div><strong>可雇佣员工</strong><span>拖进画布即可自动创建工作环节，并连接前后流程</span></div><small><i /> {activeEmployees.length} 位 AI 员工在线</small></header>
              <div className="employee-hiring-deck">
                {activeEmployees.slice(0, 8).map((employee, index) => (
                  <article
                    className={`hire-employee-card ${draggedHire?.kind === "employee" && draggedHire.employeeId === employee.id ? "is-dragging" : ""}`}
                    draggable
                    tabIndex={0}
                    aria-label={`拖拽 ${employee.name} 到画布创建工作环节`}
                    key={employee.id}
                    onDragStart={(event) => onHireDragStart(event, { kind: "employee", employeeId: employee.id })}
                    onDragEnd={onHireDragEnd}
                    onKeyDown={(event) => { if (event.key === "Enter") insertHiredNode({ kind: "employee", employeeId: employee.id }, definition.nodes.length); }}
                  >
                    <header>
                      <StudioAvatar name={employee.name} avatar={employee.avatar} tone={index} />
                      <div><span>AI EMPLOYEE</span><strong>{employee.name}</strong><small>{employee.role}</small></div>
                      <GripVertical size={15} />
                    </header>
                    <p>{employee.description?.trim() || `${employee.role}，可根据项目要求完成专业分析、结构化产出与团队协作。`}</p>
                    <div className="hire-employee-capabilities">
                      {employee.capabilities.slice(0, 3).map((capability) => <span key={capability.key}>{capability.name}</span>)}
                      {!employee.capabilities.length && <span>等待配置能力</span>}
                    </div>
                    <footer><span><i /> 在岗</span><strong><UserPlus size={13} /> 拖到画布</strong></footer>
                  </article>
                ))}
                <article
                  className={`hire-employee-card hire-human-card ${draggedHire?.kind === "human" ? "is-dragging" : ""}`}
                  draggable
                  tabIndex={0}
                  aria-label="拖拽人机协同员工到画布创建人工确认工作环节"
                  onDragStart={(event) => onHireDragStart(event, { kind: "human" })}
                  onDragEnd={onHireDragEnd}
                  onKeyDown={(event) => { if (event.key === "Enter") insertHiredNode({ kind: "human" }, definition.nodes.length); }}
                >
                  <header><span className="human-hire-avatar"><UserRound size={22} /></span><div><span>HUMAN IN LOOP</span><strong>人机协同员工</strong><small>人工确认 / 决策</small></div><GripVertical size={15} /></header>
                  <p>在关键成果之后暂停流程，由你审核、提出修改意见或确认继续执行。</p>
                  <div className="hire-employee-capabilities"><span>人工审核</span><span>修改反馈</span><span>继续决策</span></div>
                  <footer><span><i /> 随时参与</span><strong><UserPlus size={13} /> 拖到画布</strong></footer>
                </article>
                <Link className="hire-more-card" href="/employees"><span><Bot size={22} /></span><strong>员工中心</strong><small>新增或编辑员工资料</small><em>查看更多 <ArrowRight size={13} /></em></Link>
              </div>
            </section>
          </main>
          <NodeInspector employees={employees} />
        </div>

        <button type="button" className={`reference-manager-assist ${chatOpen ? "is-open" : ""}`} onClick={() => setChatOpen((value) => !value)}><MessageCircleMore size={17} /><span>让 Manager 帮我调整流程</span><ChevronDown size={15} /></button>
        {chatOpen && <div className="reference-manager-chat"><textarea value={managerText} onChange={(event) => setManagerText(event.target.value)} placeholder="例如：在视觉需求后增加一次竞品分析" rows={3} /><button type="button" disabled={!managerText.trim() || manager.isPending} onClick={() => manager.mutate()}>{manager.isPending ? "正在分析…" : <><Sparkles size={15} /> 生成修改建议</>}</button></div>}
        {contextMenu && <div className="workflow-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onClick={(event) => event.stopPropagation()}>
          <header><span>{contextMenu.nodeId ? "工作环节" : "画布操作"}</span><small>右键快捷操作</small></header>
          {contextMenu.nodeId && <button type="button" onClick={duplicateSelectedNode}><Copy size={15} /><span><strong>复制工作环节</strong><small>保留员工、能力与任务要求</small></span></button>}
          <button type="button" onClick={() => openStageMenuAt(contextMenu.insertionIndex)}><Plus size={15} /><span><strong>{contextMenu.nodeId ? "在此后添加工作环节" : "在此处添加工作环节"}</strong><small>选择预设或创建自定义环节</small></span></button>
          {!contextMenu.nodeId && <button type="button" disabled={!history.length} onClick={() => { undo(); setContextMenu(null); setNotice("已撤回上一步画布操作"); }}><RotateCcw size={15} /><span><strong>撤回上一步</strong><small>{history.length ? `还有 ${history.length} 步可撤回` : "当前没有可撤回操作"}</small></span></button>}
          <Link href="/capabilities#work-stage-library"><Settings2 size={15} /><span><strong>管理工作环节库</strong><small>预设负责人、能力与协作规则</small></span></Link>
        </div>}
      </div>
      {(notice || save.isError || start.isError) && <div className={`canvas-toast ${save.isError || start.isError ? "is-error" : ""}`}>{save.isError ? save.error.message : start.isError ? start.error.message : notice}</div>}
    </div>
  );
}

function employeeName(node: WorkflowNode, employees: EmployeeOption[]) {
  if (node.nodeType === "human_confirmation") return "由你完成";
  if (node.nodeType === "deliverable") return "执行经理 Manager";
  return employees.find((item) => item.id === node.assigneeEmployeeId)?.name ?? (node.nodeType === "manager" ? "执行经理 Manager" : "尚未分配");
}
