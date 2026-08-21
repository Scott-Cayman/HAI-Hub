"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { preflightWorkflow, type WorkflowPreflightIssue, type WorkflowPreflightResult } from "@agenthub/agent-os";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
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
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Copy,
  FileImage,
  FileOutput,
  GripVertical,
  LoaderCircle,
  Maximize2,
  MessageCircleMore,
  Minimize2,
  MoveVertical,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  UserPlus,
  Waypoints,
  X
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { StudioAvatar, StudioRail } from "@/components/studio-rail";
import { ProductHeader } from "@/components/app-shell";
import { api } from "@/lib/api";
import { createClientId } from "@/lib/client-id";
import { isActiveRunStatus, projectEntryHref, runStatusLabel } from "@/lib/run-navigation";
import type { EmployeeOption, WorkStageTemplate, WorkflowDefinition, WorkflowEdge, WorkflowNode, WorkflowPayload } from "@/lib/types";
import { useWorkflowStore } from "@/stores/workflow-store";
import { HIRE_DRAG_MIME, parseHireDragPayload, serializeHireDragPayload, type HireDragPayload } from "./hire-drag";
import { NodeInspector } from "./node-inspector";
import { WorkflowEdge as WorkflowCanvasEdge, type WorkflowFlowEdge } from "./workflow-edge";
import { WorkflowNodeCard, type WorkflowFlowNode } from "./workflow-node-card";

const nodeTypes = { workflowNode: WorkflowNodeCard };
const edgeTypes = { workflowEdge: WorkflowCanvasEdge };
type EmployeeDeckCategory = "全部" | EmployeeOption["category"] | "人机协作";
type CanvasContextMenu = {
  left: number;
  top: number;
  insertionIndex: number;
  flowPosition: { x: number; y: number };
  kind: "pane" | "node" | "edge";
  nodeId?: string;
  edgeId?: string;
  submenuSide: "left" | "right";
};

function CanvasOverview({ definition, onFit }: { definition: WorkflowDefinition; onFit: () => void }) {
  const nodeBoxes = definition.nodes.map((node) => {
    const isPm = node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager";
    return { id: node.id, x: node.position.x, y: node.position.y, width: isPm ? 460 : 134, height: isPm ? 116 : 210, isPm, nodeType: node.nodeType };
  });
  const minX = Math.min(...nodeBoxes.map((node) => node.x), 0) - 35;
  const minY = Math.min(...nodeBoxes.map((node) => node.y), 0) - 35;
  const maxX = Math.max(...nodeBoxes.map((node) => node.x + node.width), 460) + 35;
  const maxY = Math.max(...nodeBoxes.map((node) => node.y + node.height), 300) + 35;
  const boxById = new Map(nodeBoxes.map((node) => [node.id, node]));
  return (
    <button type="button" className="canvas-overview" onClick={onFit} aria-label="画布缩略图，点击显示全部内容" title="点击居中显示全部画布">
      <svg viewBox={`${minX} ${minY} ${Math.max(1, maxX - minX)} ${Math.max(1, maxY - minY)}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <g className="canvas-overview-edges">{definition.edges.map((edge) => {
          const source = boxById.get(edge.sourceNodeId);
          const target = boxById.get(edge.targetNodeId);
          if (!source || !target) return null;
          return <line key={edge.id} x1={source.x + source.width / 2} y1={source.y + source.height / 2} x2={target.x + target.width / 2} y2={target.y + target.height / 2} />;
        })}</g>
        <g className="canvas-overview-nodes">{nodeBoxes.map((node) => <rect key={node.id} className={node.isPm ? "is-pm" : node.nodeType === "human_confirmation" ? "is-review" : node.nodeType === "deliverable" ? "is-delivery" : "is-task"} x={node.x} y={node.y} width={node.width} height={node.height} rx={node.isPm ? 18 : 11} />)}</g>
      </svg>
      <span>全局画布</span>
    </button>
  );
}

export function WorkflowCanvas({ projectId }: { projectId: string }) {
  const router = useRouter();
  const importRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const pointerHireRef = useRef<{ hire: HireDragPayload; startX: number; startY: number; moved: boolean } | null>(null);
  const nativeHireDropHandledRef = useRef(false);
  const flowRef = useRef<ReactFlowInstance<WorkflowFlowNode, WorkflowFlowEdge> | null>(null);
  const { definition, history, selectedNodeId, dirty, setDefinition, selectNode, updateNode, updateWorkflowMetadata, updatePosition, addNode, insertNodeAt, removeNodes, addEdge, reconnectEdge, removeEdges, checkpoint, undo, markSaved } = useWorkflowStore();
  const [chatOpen, setChatOpen] = useState(false);
  const [managerText, setManagerText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [draggedHire, setDraggedHire] = useState<HireDragPayload | null>(null);
  const [nodeMenuOpen, setNodeMenuOpen] = useState(false);
  const [customNodeName, setCustomNodeName] = useState("");
  const [pendingInsertionIndex, setPendingInsertionIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenu | null>(null);
  const [contextStageOpen, setContextStageOpen] = useState(false);
  const [contextHireOpen, setContextHireOpen] = useState(false);
  const [contextCustomName, setContextCustomName] = useState("");
  const [employeeDeckCategory, setEmployeeDeckCategory] = useState<EmployeeDeckCategory>("全部");
  const [contextEmployeeCategory, setContextEmployeeCategory] = useState<EmployeeOption["category"]>("策划");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [canvasHeight, setCanvasHeight] = useState(520);
  const [canvasFullscreen, setCanvasFullscreen] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [preflightAttempted, setPreflightAttempted] = useState(false);
  const payload = useQuery({ queryKey: ["workflow", projectId], queryFn: () => api<WorkflowPayload>(`/api/projects/${projectId}/workflow`) });
  const stageTemplates = useQuery({ queryKey: ["work-stage-templates"], queryFn: () => api<WorkStageTemplate[]>("/api/work-stage-templates") });
  const activeRun = payload.data?.latestRun && isActiveRunStatus(payload.data.latestRun.status) ? payload.data.latestRun : null;
  const activeRunHref = activeRun ? projectEntryHref(projectId, activeRun.id) : null;

  useEffect(() => {
    if (!payload.data) return;
    setDefinition(payload.data.definition);
    selectNode(payload.data.definition.nodes[Math.min(3, payload.data.definition.nodes.length - 1)]?.id ?? null);
  }, [payload.data, selectNode, setDefinition]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => { setContextMenu(null); setContextStageOpen(false); setContextHireOpen(false); };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => { window.removeEventListener("keydown", closeOnEscape); };
  }, [contextMenu]);

  useEffect(() => {
    if (!canvasFullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setCanvasFullscreen(false); };
    window.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => flowRef.current?.fitView({ padding: .14, duration: 260 }));
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onKeyDown); };
  }, [canvasFullscreen]);

  const employees = useMemo(() => payload.data?.employees ?? [], [payload.data?.employees]);
  const activeEmployees = useMemo(() => employees.filter((employee) => employee.status === "active"), [employees]);
  const deckEmployees = useMemo(() => employeeDeckCategory === "全部" ? activeEmployees : employeeDeckCategory === "人机协作" ? [] : activeEmployees.filter((employee) => employee.category === employeeDeckCategory), [activeEmployees, employeeDeckCategory]);
  const replaceEmployeeOnNode = useCallback((nodeId: string, hire: HireDragPayload) => {
    const node = definition?.nodes.find((item) => item.id === nodeId);
    if (!node) return;
    if (hire.kind === "human") {
      setNotice("人机协同员工会创建独立的「审稿会」，不能替换 AI 员工");
      return;
    }
    const employee = employees.find((item) => item.id === hire.employeeId);
    if (!employee) return;
    const isPmSlot = node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager";
    if (isPmSlot) {
      if (!employee.isProjectManager) {
        setNotice("顶部是项目 PM 席位，只能由 PM 类员工替换");
        return;
      }
      updateNode(node.id, {
        assigneeEmployeeId: employee.id,
        assigneeEmployeeVersionId: employee.versionId,
        description: `${employee.name}负责理解 Brief、组建项目组、接收汇报并推动关键决策。`,
        metadata: { ...(node.metadata ?? {}), projectManagerName: employee.name, projectManagerRole: employee.role, pmStatus: "waiting", pmStatusText: "等待项目团队递交下一项阶段成果" }
      });
      updateWorkflowMetadata({ projectManagerEmployeeId: employee.id, projectManagerEmployeeVersionId: employee.versionId, projectManagerName: employee.name });
      setNotice(`本项目 PM 已更换为「${employee.name}」`);
      return;
    }
    if (employee.isProjectManager) {
      setNotice("PM 只能拖到画布顶部的 PM 席位进行替换");
      return;
    }
    if (node.nodeType === "human_confirmation" || node.nodeType === "deliverable") {
      setNotice(node.nodeType === "human_confirmation" ? "审稿会由人类参与，不能指派 AI 员工" : "正式交付是归档环节，不能直接替换员工");
      return;
    }
    const previous = employees.find((item) => item.id === node.assigneeEmployeeId)?.name;
    updateNode(node.id, { assigneeEmployeeId: employee.id, assigneeEmployeeVersionId: employee.versionId, metadata: { ...(node.metadata ?? {}), assigneeName: employee.name, employeeCategory: employee.category } });
    setNotice(previous ? `「${employee.name}」已替换「${previous}」，工作任务保持为「${node.name}」` : `「${employee.name}」已接手「${node.name}」`);
  }, [definition, employees, updateNode, updateWorkflowMetadata]);
  const handleNodeHireDrop = useCallback((nodeId: string, hire: HireDragPayload) => {
    nativeHireDropHandledRef.current = true;
    replaceEmployeeOnNode(nodeId, hire);
  }, [replaceEmployeeOnNode]);
  const preflight = useMemo<WorkflowPreflightResult>(() => preflightWorkflow(definition, { employees: employees.map((employee) => ({ id: employee.id, versionId: employee.versionId, status: employee.status, capabilityKeys: employee.capabilities.map((capability) => capability.key) })) }), [definition, employees]);
  const nodeValidation = useMemo(() => {
    const result = new Map<string, "error" | "warning">();
    if (!preflightAttempted && !preflightOpen) return result;
    for (const issue of preflight.issues) for (const nodeId of issue.nodeIds) if (issue.severity === "error" || !result.has(nodeId)) result.set(nodeId, issue.severity);
    return result;
  }, [preflight, preflightAttempted, preflightOpen]);
  const edgeValidation = useMemo(() => {
    const result = new Map<string, "error" | "warning">();
    if (!preflightAttempted && !preflightOpen) return result;
    for (const issue of preflight.issues) for (const edgeId of issue.edgeIds) if (issue.severity === "error" || !result.has(edgeId)) result.set(edgeId, issue.severity);
    return result;
  }, [preflight, preflightAttempted, preflightOpen]);
  const nodes = useMemo<WorkflowFlowNode[]>(() => {
    const workerNodes = definition?.nodes.filter((node) => !(node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager")) ?? [];
    const workerIndex = new Map(workerNodes.map((node, index) => [node.id, index + 1]));
    const teamSize = new Set(workerNodes.flatMap((node) => node.assigneeEmployeeId ? [node.assigneeEmployeeId] : [])).size;
    return definition?.nodes.map((node) => {
    const assigned = employees.find((item) => item.id === node.assigneeEmployeeId);
    const isPmNode = node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager";
    return ({
    id: node.id,
    type: "workflowNode",
    position: node.position,
    selected: node.id === selectedNodeId,
    data: {
      label: node.name,
      nodeType: node.nodeType,
      employeeName: employeeName(node, employees),
      employeeAvatar: assigned?.avatar,
      enabled: node.enabled,
      optional: node.optional,
      requiresHumanConfirmation: node.requiresHumanConfirmation,
      hasIncomingConnection: definition.edges.some((edge) => edge.targetNodeId === node.id),
      hasOutgoingConnection: definition.edges.some((edge) => edge.sourceNodeId === node.id),
      validationSeverity: nodeValidation.get(node.id),
      isProjectManagerNode: isPmNode,
      pmRole: assigned?.role.replace(/^Project Manager\s*·?\s*/, "") || "项目统筹与决策",
      pmStatusTone: node.metadata?.pmStatus === "completed" ? "completed" : node.metadata?.pmStatus === "review" ? "review" : "waiting",
      pmStatusText: typeof node.metadata?.pmStatusText === "string" ? node.metadata.pmStatusText : "等待项目团队递交下一项阶段成果",
      pmTeamSize: teamSize,
      reportsToPm: node.metadata?.reportsToPm === true,
      hireFallback: draggedHire,
      onHireDrop: handleNodeHireDrop,
      index: isPmNode ? 0 : workerIndex.get(node.id) ?? 1
    }
  }); }) ?? [];
  }, [definition, draggedHire, employees, handleNodeHireDrop, nodeValidation, selectedNodeId]);
  const edges = useMemo<WorkflowFlowEdge[]>(() => {
    const projectManagerId = definition?.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager")?.id;
    const workflowEdges: WorkflowFlowEdge[] = definition?.edges.map((edge) => {
    const validationSeverity = edgeValidation.get(edge.id);
    const color = validationSeverity === "error" ? "#d95858" : validationSeverity === "warning" ? "#d79335" : "#6674ff";
    return {
    id: edge.id,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    sourceHandle: edge.sourceNodeId === projectManagerId ? "pm-gateway" : "out",
    targetHandle: edge.targetNodeId === projectManagerId ? "pm-gateway" : "in",
    type: "workflowEdge",
    selected: edge.id === selectedEdgeId,
    reconnectable: edge.id === selectedEdgeId,
    deletable: true,
    focusable: true,
    interactionWidth: 18,
    animated: false,
    markerEnd: { type: MarkerType.ArrowClosed, width: 9, height: 9, color },
    className: `sequence-edge ${validationSeverity ? `has-validation-${validationSeverity}` : ""}`,
    style: { stroke: color, strokeWidth: validationSeverity ? 1.9 : 1.35 },
    data: { color, kind: "handoff", flowDuration: 2.15 }
  }; }) ?? [];
    const pmNode = definition?.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager");
    if (!pmNode) return workflowEdges;
    const controlEdges: WorkflowFlowEdge[] = [];
    for (const node of definition?.nodes.filter((item) => item.metadata?.reportsToPm === true) ?? []) {
      const decisionTarget = typeof node.metadata?.pmDecisionTargetNodeId === "string" ? node.metadata.pmDecisionTargetNodeId : undefined;
      const reviewRequired = decisionTarget && definition?.nodes.find((item) => item.id === decisionTarget)?.nodeType === "human_confirmation";
      const color = reviewRequired ? "#d88c3d" : "#52a77d";
      controlEdges.push({ id: `pm-control-report-${node.id}`, source: node.id, target: pmNode.id, sourceHandle: "out", targetHandle: "pm-gateway", type: "workflowEdge", reconnectable: false, deletable: false, focusable: false, interactionWidth: 0, animated: false, markerEnd: { type: MarkerType.ArrowClosed, width: 8, height: 8, color }, className: "pm-control-edge is-report", style: { stroke: color, strokeWidth: 1.25, strokeDasharray: "4 7" }, data: { color, kind: "pm-report", flowDuration: 2.7 } });
      if (decisionTarget && definition?.nodes.some((item) => item.id === decisionTarget)) controlEdges.push({ id: `pm-control-dispatch-${node.id}`, source: pmNode.id, target: decisionTarget, sourceHandle: "pm-gateway", targetHandle: "in", type: "workflowEdge", reconnectable: false, deletable: false, focusable: false, interactionWidth: 0, animated: false, markerEnd: { type: MarkerType.ArrowClosed, width: 8, height: 8, color }, className: "pm-control-edge is-dispatch", style: { stroke: color, strokeWidth: 1.25, strokeDasharray: "4 7" }, data: { color, kind: "pm-dispatch", flowDuration: 2.7 } });
    }
    return [...workflowEdges, ...controlEdges];
  }, [definition, edgeValidation, selectedEdgeId]);

  const save = useMutation({
    mutationFn: () => api(`/api/workflows/${payload.data?.workflowId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ definition, expectedVersion: payload.data?.version }) }),
    onSuccess: () => { markSaved(); setNotice("工作流已保存为新版本"); setTimeout(() => setNotice(null), 2200); payload.refetch(); }
  });
  const start = useMutation({
    mutationFn: async () => { if (dirty) await save.mutateAsync(); return api<{ runId: string }>("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, workflowId: payload.data?.workflowId }) }); },
    onSuccess: ({ runId }) => router.push(`/projects/${projectId}/workspace?run=${runId}`)
  });
  const focusPreflightIssue = useCallback((issue: WorkflowPreflightIssue) => {
    const nodeId = issue.nodeIds[0];
    const edgeId = issue.edgeIds[0];
    if (nodeId) {
      selectNode(nodeId);
      setSelectedEdgeId(null);
      requestAnimationFrame(() => flowRef.current?.fitView({ nodes: [{ id: nodeId }], padding: .85, duration: 260, maxZoom: 1.15 }));
    } else if (edgeId) {
      selectNode(null);
      setSelectedEdgeId(edgeId);
    }
  }, [selectNode]);
  const requestExecution = useCallback(() => {
    if (activeRunHref) {
      router.push(activeRunHref);
      return;
    }
    setPreflightAttempted(true);
    if (!preflight.executable || preflight.summary.warnings > 0) {
      setPreflightOpen(true);
      const firstIssue = preflight.issues[0];
      if (firstIssue) focusPreflightIssue(firstIssue);
      return;
    }
    start.mutate();
  }, [activeRunHref, focusPreflightIssue, preflight, router, setPreflightAttempted, setPreflightOpen, start]);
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
  const onEdgesChange = useCallback((changes: EdgeChange<Edge>[]) => {
    const removed = changes.filter((change) => change.type === "remove").map((change) => change.id);
    for (const change of changes) if (change.type === "select" && change.selected) setSelectedEdgeId(change.id);
    if (removed.length) { removeEdges(removed); setSelectedEdgeId((current) => current && removed.includes(current) ? null : current); }
  }, [removeEdges]);
  const isValidConnection = useCallback((connection: Connection | Edge) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return false;
    const pmNodeId = definition?.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager")?.id;
    const sourceUsesExpectedPort = connection.source === pmNodeId ? connection.sourceHandle === "pm-gateway" : connection.sourceHandle === "out";
    const targetUsesExpectedPort = connection.target === pmNodeId ? connection.targetHandle === "pm-gateway" : connection.targetHandle === "in";
    return sourceUsesExpectedPort && targetUsesExpectedPort;
  }, [definition]);
  const onConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    addEdge({ id: `edge-${createClientId()}`, sourceNodeId: connection.source, targetNodeId: connection.target, mappings: [{ sourcePath: "/content", targetPath: "/inputs", required: true }] });
    setNotice("已建立新的工作流连接");
  }, [addEdge]);
  const onReconnect = useCallback((oldEdge: Edge, connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    reconnectEdge(oldEdge.id, { sourceNodeId: connection.source, targetNodeId: connection.target });
    setSelectedEdgeId(oldEdge.id);
    setNotice("原连接已断开，并完成端点重接");
  }, [reconnectEdge]);
  const deleteSelectedEdge = useCallback((edgeId?: string) => {
    const id = edgeId ?? selectedEdgeId;
    if (!id) return;
    removeEdges([id]);
    setSelectedEdgeId(null);
    setContextMenu(null);
    setNotice("连接已删除");
  }, [removeEdges, selectedEdgeId]);
  const arrangeCanvas = useCallback(() => {
    if (!definition) return;
    const pmNode = definition.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager");
    const taskNodes = definition.nodes.filter((node) => node.id !== pmNode?.id);
    const gap = 210;
    const rowWidth = Math.max(460, taskNodes.length ? (taskNodes.length - 1) * gap + 134 : 460);
    checkpoint();
    if (pmNode) updatePosition(pmNode.id, { x: Math.max(0, (rowWidth - 460) / 2), y: 18 });
    taskNodes.forEach((node, index) => updatePosition(node.id, { x: index * gap, y: 270 }));
    setContextMenu(null);
    setSelectedEdgeId(null);
    setNotice("画布已整理：PM 置顶，工作环节对齐为单一水平主干");
    requestAnimationFrame(() => flowRef.current?.fitView({ padding: .16, duration: 320, maxZoom: 1.05 }));
  }, [checkpoint, definition, updatePosition]);
  const insertHiredNode = useCallback((hire: HireDragPayload, index: number, position?: { x: number; y: number }) => {
    const nodeId = `node-${createClientId()}`;
    if (hire.kind === "human") {
      insertNodeAt({
        id: nodeId,
        nodeType: "human_confirmation",
        name: "审稿会",
        description: "由人类与 PM 检查上游成果，给出通过、补充意见、退回修改、重新生成或由 PM 决定的判断。",
        inputBindings: [],
        requiredCapabilities: [],
        requiresHumanConfirmation: true,
        optional: false,
        enabled: true,
        position: position ?? { x: Math.max(0, (index - 1) * 280), y: 270 },
        retryPolicy: { maxAttempts: 1 }
      }, index, position ? { preserveLayout: true } : undefined);
      setNotice("已插入「审稿会」，并自动连接前后工作环节");
      return;
    }
    const employee = employees.find((item) => item.id === hire.employeeId);
    if (!employee) return;
    if (employee.isProjectManager) {
      setNotice("PM 只能拖到画布顶部的 PM 席位进行替换");
      return;
    }
    insertNodeAt({
      id: nodeId,
      nodeType: "agent_task",
      name: employee.defaultTask || employee.role || `${employee.name}任务`,
      description: employee.description ?? "",
      assigneeEmployeeId: employee.id,
      assigneeEmployeeVersionId: employee.versionId,
      defaultInstruction: `请以${employee.role}的身份完成本环节任务，并输出可供下游继续使用的结构化成果。`,
      inputBindings: [],
      requiredCapabilities: employee.capabilities.map((capability) => capability.key),
      requiresHumanConfirmation: false,
      optional: false,
      enabled: true,
      position: position ?? { x: Math.max(0, (index - 1) * 280), y: 270 },
      retryPolicy: { maxAttempts: 2 },
      metadata: { assigneeName: employee.name, employeeCategory: employee.category, reportProtocol: true }
    }, index, position ? { preserveLayout: true } : undefined);
    setNotice(`${employee.name} 已加入项目，并自动领取「${employee.defaultTask || employee.role}」工作任务`);
  }, [employees, insertNodeAt]);
  const insertHireAtClientPoint = useCallback((hire: HireDragPayload, clientX: number, clientY: number) => {
    if (!definition) return;
    if (hire.kind === "employee" && employees.find((item) => item.id === hire.employeeId)?.isProjectManager) {
      setNotice("请把 PM 拖到画布顶部的 PM 席位进行替换");
      return;
    }
    const flowPosition = flowRef.current?.screenToFlowPosition({ x: clientX, y: clientY });
    const flowX = flowPosition?.x ?? definition.nodes.length * 280;
    const taskNodes = definition.nodes.filter((node) => !(node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager"));
    const foundTask = taskNodes.find((node) => flowX < node.position.x + 105);
    const foundIndex = foundTask ? definition.nodes.findIndex((node) => node.id === foundTask.id) : definition.nodes.length;
    const position = flowPosition ? { x: Math.max(0, flowPosition.x - 105), y: Math.max(210, flowPosition.y - 82) } : undefined;
    insertHiredNode(hire, foundIndex, position);
  }, [definition, employees, insertHiredNode]);
  const onHireDragStart = (event: DragEvent<HTMLElement>, hire: HireDragPayload) => {
    nativeHireDropHandledRef.current = false;
    event.dataTransfer.effectAllowed = "copy";
    const serialized = serializeHireDragPayload(hire);
    event.dataTransfer.setData(HIRE_DRAG_MIME, serialized);
    event.dataTransfer.setData("text/plain", serialized);
    setDraggedHire(hire);
  };
  const onHireDragEnd = () => setDraggedHire(null);
  const onCanvasDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onCanvasDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const hire = parseHireDragPayload(event.dataTransfer.getData(HIRE_DRAG_MIME)) ?? parseHireDragPayload(event.dataTransfer.getData("text/plain")) ?? draggedHire;
    if (hire) {
      nativeHireDropHandledRef.current = true;
      insertHireAtClientPoint(hire, event.clientX, event.clientY);
    }
    setDraggedHire(null);
  };
  const beginHirePointer = (event: ReactPointerEvent<HTMLElement>, hire: HireDragPayload) => {
    if (event.button !== 0) return;
    nativeHireDropHandledRef.current = false;
    pointerHireRef.current = { hire, startX: event.clientX, startY: event.clientY, moved: false };
  };
  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const active = pointerHireRef.current;
      if (!active) return;
      if (!active.moved && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) >= 8) {
        active.moved = true;
        setDraggedHire(active.hire);
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      const active = pointerHireRef.current;
      pointerHireRef.current = null;
      if (!active?.moved) return;
      if (nativeHireDropHandledRef.current) {
        nativeHireDropHandledRef.current = false;
        setDraggedHire(null);
        return;
      }
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const flowNode = hit?.closest<HTMLElement>(".react-flow__node");
      const nodeId = flowNode?.dataset.id;
      if (nodeId) replaceEmployeeOnNode(nodeId, active.hire);
      else {
        const bounds = stageRef.current?.getBoundingClientRect();
        if (bounds && event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
          insertHireAtClientPoint(active.hire, event.clientX, event.clientY);
        }
      }
      setDraggedHire(null);
    };
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    return () => {
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
    };
  }, [insertHireAtClientPoint, replaceEmployeeOnNode]);
  const nextInsertionIndex = () => {
    if (!definition) return 0;
    if (pendingInsertionIndex !== null) return Math.max(0, Math.min(pendingInsertionIndex, definition.nodes.length));
    const selectedIndex = definition.nodes.findIndex((node) => node.id === selectedNodeId);
    if (selectedIndex >= 0) return definition.nodes[selectedIndex]?.nodeType === "deliverable" ? selectedIndex : selectedIndex + 1;
    const deliverableIndex = definition.nodes.findIndex((node) => node.nodeType === "deliverable");
    return deliverableIndex >= 0 ? deliverableIndex : definition.nodes.length;
  };
  const addTemplateNode = (template: WorkStageTemplate, placement?: { index: number; position: { x: number; y: number } }) => {
    const index = placement?.index ?? nextInsertionIndex();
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
      position: placement?.position ?? { x: Math.max(0, (index - 1) * 280), y: 270 },
      retryPolicy: { maxAttempts: template.nodeType === "human_confirmation" ? 1 : 2 },
      metadata: { workStageTemplateId: template.id, workStageTemplateKey: template.key }
    }, index, { preserveLayout: true });
    setNodeMenuOpen(false);
    setPendingInsertionIndex(null);
    setContextMenu(null);
    setContextStageOpen(false);
    setNotice(`已添加「${template.name}」并自动连接前后流程`);
  };
  const addCustomNode = (placement?: { name: string; index: number; position: { x: number; y: number } }) => {
    const name = (placement?.name ?? customNodeName).trim();
    if (!name) return;
    const index = placement?.index ?? nextInsertionIndex();
    insertNodeAt({ id: `node-${createClientId()}`, nodeType: "agent_task", name, description: "请在右侧选择协作员工，并补充本次任务、特别关注与交付标准。", inputBindings: [], requiredCapabilities: [], requiresHumanConfirmation: false, optional: false, enabled: true, position: placement?.position ?? { x: Math.max(0, (index - 1) * 280), y: 270 }, retryPolicy: { maxAttempts: 2 }, metadata: { reportProtocol: true } }, index, { preserveLayout: true });
    setCustomNodeName("");
    setContextCustomName("");
    setNodeMenuOpen(false);
    setPendingInsertionIndex(null);
    setContextMenu(null);
    setContextStageOpen(false);
    setNotice(`已添加自定义工作环节「${name}」，请在右侧配置协作员工`);
  };
  const duplicateSelectedNode = () => {
    const sourceIndex = definition?.nodes.findIndex((node) => node.id === selectedNodeId) ?? -1;
    const source = sourceIndex >= 0 ? definition?.nodes[sourceIndex] : undefined;
    if (!source) return;
    const index = source.nodeType === "deliverable" ? sourceIndex : sourceIndex + 1;
    const contextPosition = contextMenu?.nodeId === source.id ? { x: contextMenu.flowPosition.x + 22, y: contextMenu.flowPosition.y + 22 } : undefined;
    insertNodeAt({ ...source, id: `node-${createClientId()}`, name: `${source.name} 副本`, position: contextPosition ?? { x: source.position.x + 34, y: source.position.y + 34 }, metadata: { ...(source.metadata ?? {}), duplicatedFrom: source.id } }, index, { preserveLayout: true });
    setNodeMenuOpen(false);
    setContextMenu(null);
    setNotice(`已复制工作环节「${source.name}」，员工和任务要求已保留`);
  };
  const openStageMenuAt = () => { setContextHireOpen(false); setContextStageOpen((value) => !value); };
  const openHireMenuAt = () => { setContextStageOpen(false); setContextHireOpen((value) => !value); };
  const contextPlacement = (menu: CanvasContextMenu) => ({ index: menu.insertionIndex, position: { x: Math.max(0, menu.flowPosition.x - 105), y: Math.max(210, menu.flowPosition.y - 82) } });
  const hireEmployeeFromContext = (employee: EmployeeOption, menu: CanvasContextMenu) => {
    if (employee.isProjectManager) {
      const pmNode = definition?.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager");
      if (pmNode) replaceEmployeeOnNode(pmNode.id, { kind: "employee", employeeId: employee.id });
    } else insertHiredNode({ kind: "employee", employeeId: employee.id }, menu.insertionIndex, contextPlacement(menu).position);
    setContextMenu(null);
    setContextHireOpen(false);
  };
  const createContextMenu = useCallback((event: ReactMouseEvent | MouseEvent, input: Omit<CanvasContextMenu, "left" | "top" | "submenuSide">) => {
    const bounds = stageRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const menuWidth = 310;
    const menuHeight = input.kind === "node" ? 320 : 280;
    const localX = event.clientX - bounds.left;
    const localY = event.clientY - bounds.top;
    setContextStageOpen(false);
    setContextHireOpen(false);
    setContextCustomName("");
    setContextMenu({
      ...input,
      left: Math.max(8, Math.min(localX, bounds.width - menuWidth - 8)),
      top: Math.max(8, Math.min(localY, bounds.height - menuHeight - 8)),
      submenuSide: localX > bounds.width - 470 ? "left" : "right"
    });
  }, []);
  const onNodeContextMenu = useCallback((event: ReactMouseEvent, node: Node) => {
    event.preventDefault();
    event.stopPropagation();
    const sourceIndex = definition?.nodes.findIndex((item) => item.id === node.id) ?? -1;
    selectNode(node.id);
    setSelectedEdgeId(null);
    setNodeMenuOpen(false);
    const flowPosition = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? node.position;
    createContextMenu(event, { kind: "node", nodeId: node.id, flowPosition, insertionIndex: sourceIndex < 0 ? definition?.nodes.length ?? 0 : sourceIndex + 1 });
  }, [createContextMenu, definition, selectNode]);
  const onPaneContextMenu = useCallback((event: MouseEvent | ReactMouseEvent) => {
    event.preventDefault();
    if (!definition) return;
    const flowPosition = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const flowX = flowPosition?.x ?? definition.nodes.length * 280;
    const taskNodes = definition.nodes.filter((node) => !(node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager"));
    const foundTask = taskNodes.find((node) => flowX < node.position.x + 105);
    const insertionIndex = foundTask ? definition.nodes.findIndex((node) => node.id === foundTask.id) : definition.nodes.length;
    selectNode(null);
    setSelectedEdgeId(null);
    setNodeMenuOpen(false);
    createContextMenu(event, { kind: "pane", flowPosition: flowPosition ?? { x: flowX, y: 270 }, insertionIndex });
  }, [createContextMenu, definition, selectNode]);
  const onEdgeContextMenu = useCallback((event: ReactMouseEvent, edge: Edge) => {
    event.preventDefault();
    event.stopPropagation();
    if (edge.id.startsWith("pm-control-")) { setNotice("这是 PM 汇报关系，由工作环节的汇报设置控制"); return; }
    setSelectedEdgeId(edge.id);
    selectNode(null);
    setNodeMenuOpen(false);
    const flowPosition = flowRef.current?.screenToFlowPosition({ x: event.clientX, y: event.clientY }) ?? { x: 0, y: 0 };
    createContextMenu(event, { kind: "edge", edgeId: edge.id, flowPosition, insertionIndex: definition?.nodes.length ?? 0 });
  }, [createContextMenu, definition?.nodes.length, selectNode]);
  const beginCanvasResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (canvasFullscreen) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = canvasHeight;
    const onMove = (moveEvent: PointerEvent) => setCanvasHeight(Math.max(280, Math.min(760, startHeight + moveEvent.clientY - startY)));
    const onEnd = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onEnd); requestAnimationFrame(() => flowRef.current?.fitView({ padding: .12, duration: 180 })); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
  };
  const toggleFullscreen = () => {
    setCanvasFullscreen((value) => !value);
    setContextMenu(null);
  };
  const exportJson = () => { if (!definition) return; const blob = new Blob([JSON.stringify(definition, null, 2)], { type: "application/json" }); const anchor = document.createElement("a"); anchor.href = URL.createObjectURL(blob); anchor.download = `${definition.name}.workflow.json`; anchor.click(); URL.revokeObjectURL(anchor.href); };
  const importJson = async (file?: File) => { if (!file) return; try { setDefinition(JSON.parse(await file.text()) as WorkflowPayload["definition"]); setNotice("JSON 已载入，保存后创建新版本"); } catch { setNotice("无法读取这个工作流文件"); } };

  if (payload.isLoading || !definition) return <div className="canvas-loading"><LoaderCircle className="spin" /><span>正在准备工作流画布…</span></div>;
  if (payload.isError) return <div className="canvas-loading"><strong>工作流加载失败</strong><span>{payload.error.message}</span></div>;
  const selectedWorkflowNode = definition.nodes.find((node) => node.id === selectedNodeId);
  const contextWorkflowNode = contextMenu?.nodeId ? definition.nodes.find((node) => node.id === contextMenu.nodeId) : undefined;
  const contextIsPm = contextWorkflowNode?.nodeType === "manager" && contextWorkflowNode.metadata?.systemLayer === "project_manager";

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
            <button type="button" className="reference-ghost" onClick={() => setNotice("画布空白处右键可新建环节；拖动连接点建立流转；从下方人才库拖入员工可新增或替换执行人。执行前系统会自动检查闭环、循环和输入输出契约。") }><CircleHelp size={17} /> 使用指南</button>
            <button type="button" className="reference-ghost" onClick={exportJson}><Save size={17} /> 保存模板</button>
            {activeRun && activeRunHref ? <Link className="reference-primary reference-run-return" href={activeRunHref}><span className="run-return-live-dot" /><span><small>{runStatusLabel(activeRun.status)}</small>返回执行现场</span><ArrowRight size={18} /></Link> : <button type="button" className="reference-primary" disabled={start.isPending} onClick={requestExecution}>{start.isPending ? <LoaderCircle className="spin" size={17} /> : <><ShieldCheck size={17} /> 检查并执行 <ArrowRight size={18} /></>}</button>}
          </div>
        </section>

        <div className="reference-workflow-content">
          <main>
            <section className={`reference-flow-card ${canvasFullscreen ? "is-canvas-fullscreen" : ""}`}>
              <header className="reference-flow-card-head"><div><Waypoints size={20} /><h2>工作流画布</h2><small>正交连线 · 动态显示流向 · PM 单一网关</small></div><div className="flow-card-actions"><button type="button" className={`workflow-health-chip ${preflight.executable ? preflight.summary.warnings ? "has-warning" : "is-ready" : "has-error"}`} onClick={() => setPreflightOpen(true)}>{preflight.executable ? preflight.summary.warnings ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}{preflight.executable ? preflight.summary.warnings ? `${preflight.summary.warnings} 项建议` : "流程可执行" : `${preflight.summary.errors} 项阻断`}</button><span>{dirty ? "有未保存修改" : `V${payload.data?.version} · 已同步`}</span><button type="button" className="canvas-arrange-button" onClick={arrangeCanvas}><Waypoints size={14} /> 自动整理</button><button type="button" className="canvas-fullscreen-button" onClick={toggleFullscreen}>{canvasFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {canvasFullscreen ? "退出全屏" : "全屏"}</button><button type="button" className={nodeMenuOpen ? "is-open" : ""} aria-expanded={nodeMenuOpen} aria-controls="node-add-panel" onClick={() => { setPendingInsertionIndex(null); setNodeMenuOpen((value) => !value); }}><Plus size={14} /> 添加工作环节 <ChevronDown size={13} /></button></div></header>
              {nodeMenuOpen && <aside className="node-add-panel" id="node-add-panel" aria-label="添加工作环节">
                <header><div><span><Plus size={17} /></span><div><strong>添加工作环节</strong><small>将插入到{pendingInsertionIndex !== null ? `第 ${pendingInsertionIndex + 1} 个位置` : selectedWorkflowNode?.nodeType === "deliverable" ? "正式交付之前" : selectedWorkflowNode ? `「${selectedWorkflowNode.name}」之后` : "正式交付之前"}</small></div></div><button type="button" aria-label="关闭添加工作环节面板" onClick={() => { setNodeMenuOpen(false); setPendingInsertionIndex(null); }}><X size={16} /></button></header>
                <section className="node-custom-create"><label htmlFor="custom-node-name">自定义工作环节</label><div><input id="custom-node-name" value={customNodeName} onChange={(event) => setCustomNodeName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addCustomNode(); }} placeholder="例如：第二轮视觉需求整理" /><button type="button" disabled={!customNodeName.trim()} onClick={() => addCustomNode()}>创建</button></div><small>创建后可在右侧配置协作员工、任务要求和预期输出。</small></section>
                <section className="node-template-section"><div><strong>常用工作环节</strong><span>点击即添加</span></div><div className="node-template-grid">{stageTemplates.data?.filter((template) => template.nodeType !== "manager").map((template) => <button type="button" key={template.id} onClick={() => addTemplateNode(template)}><span>{template.requiredCapabilities.includes("web_search") ? <Search size={17} /> : template.requiredCapabilities.includes("image_generation") ? <FileImage size={17} /> : template.nodeType === "human_confirmation" ? <UserRound size={17} /> : <Sparkles size={17} />}</span><div><strong>{template.name}</strong><small>{template.description}</small></div><Plus size={13} /></button>)}</div></section>
                <footer className="node-library-footer"><Link href="/capabilities#work-stage-library"><Settings2 size={14} /> 管理工作环节库 <ChevronRight size={13} /></Link></footer>
              </aside>}
              <div ref={stageRef} className={`reference-flow-stage ${draggedHire ? "is-employee-dragging" : ""}`} style={canvasFullscreen ? undefined : { height: canvasHeight }} onDragOverCapture={onCanvasDragOver} onDropCapture={(event) => { if ((event.target as Element).closest(".react-flow__node")) return; onCanvasDrop(event); }}>
                <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} connectionMode={ConnectionMode.Loose} isValidConnection={isValidConnection} onInit={(instance) => { flowRef.current = instance; }} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onReconnect={onReconnect} onNodeDragStart={() => checkpoint()} onNodeClick={(_, node) => { setContextMenu(null); setSelectedEdgeId(null); selectNode(node.id); }} onEdgeClick={(_, edge) => { setContextMenu(null); if (edge.id.startsWith("pm-control-")) { setNotice("流动虚线表示员工向 PM 汇报，以及 PM 下达审核决定"); return; } selectNode(null); setSelectedEdgeId(edge.id); }} onPaneClick={() => { setContextMenu(null); setSelectedEdgeId(null); }} onNodeContextMenu={onNodeContextMenu} onEdgeContextMenu={onEdgeContextMenu} onPaneContextMenu={onPaneContextMenu} edgesReconnectable reconnectRadius={10} fitView fitViewOptions={{ padding: .12, maxZoom: 1 }} minZoom={.35} maxZoom={1.8} deleteKeyCode={["Backspace", "Delete"]} proOptions={{ hideAttribution: true }}>
                  <Background variant={BackgroundVariant.Dots} gap={28} size={1} color="#edf0f7" />
                  <Controls position="bottom-left" showInteractive={false} fitViewOptions={{ padding: .12 }} />
                </ReactFlow>
                {(canvasFullscreen || canvasHeight >= 430) && <CanvasOverview definition={definition} onFit={() => flowRef.current?.fitView({ padding: .14, duration: 260, maxZoom: 1.05 })} />}
                {selectedEdgeId && <div className="edge-selection-toolbar"><span><i /> 已选中连接</span><small>拖动两端圆点可重新连接</small><button type="button" onClick={() => deleteSelectedEdge()}><Trash2 size={13} /> 删除</button></div>}
                {contextMenu && <button type="button" className="workflow-context-dismiss" aria-label="关闭画布快捷菜单" onPointerDown={() => { setContextMenu(null); setContextStageOpen(false); setContextHireOpen(false); }} />}
                {contextMenu && <div ref={contextMenuRef} className={`workflow-context-menu ${contextHireOpen || contextStageOpen ? "is-expanded" : ""}`} style={{ left: contextMenu.left, top: contextMenu.top }} role="menu" aria-label="画布快捷操作" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}>
                  <header><span>{contextHireOpen ? "雇佣员工" : contextStageOpen ? "选择工作环节" : contextMenu.kind === "node" ? contextIsPm ? "项目 PM" : "工作环节" : contextMenu.kind === "edge" ? "工作流连接" : "画布操作"}</span><small>{contextHireOpen || contextStageOpen ? "将在当前右键位置创建" : "右键快捷操作"}</small></header>
                  {!contextHireOpen && !contextStageOpen && <>
                    {contextMenu.kind === "node" && !contextIsPm && <button type="button" onClick={duplicateSelectedNode}><Copy size={15} /><span><strong>复制工作环节</strong><small>保留员工、能力与任务要求</small></span></button>}
                    {contextMenu.kind !== "edge" && <button type="button" onClick={() => { if (contextIsPm) setContextEmployeeCategory("PM"); openHireMenuAt(); }}><UserPlus size={15} /><span><strong>{contextIsPm ? "更换本项目 PM" : "雇佣员工并创建环节"}</strong><small>{contextIsPm ? "只能从 PM 类员工中替换" : "按岗位分类选择，自动领取默认工作"}</small></span><ChevronRight size={13} /></button>}
                    {contextMenu.kind !== "edge" && !contextIsPm && <button type="button" onClick={() => { insertHiredNode({ kind: "human" }, contextMenu.insertionIndex, contextPlacement(contextMenu).position); setContextMenu(null); }}><UserRound size={15} /><span><strong>添加审稿会</strong><small>由人类与 PM 共同完成关键判断</small></span><Plus size={13} /></button>}
                    {contextMenu.kind !== "edge" && !contextIsPm && <button type="button" className={contextStageOpen ? "is-active" : ""} onClick={openStageMenuAt}><Plus size={15} /><span><strong>{contextMenu.kind === "node" ? "在此后添加工作环节" : "添加空白或预设工作环节"}</strong><small>从环节库选择或自定义名称</small></span><ChevronRight size={13} /></button>}
                    {contextMenu.kind === "pane" && <button type="button" disabled={!history.length} onClick={() => { undo(); setContextMenu(null); setNotice("已撤回上一步画布操作"); }}><RotateCcw size={15} /><span><strong>撤回上一步</strong><small>{history.length ? `还有 ${history.length} 步可撤回` : "当前没有可撤回操作"}</small></span></button>}
                    {contextMenu.kind === "node" && !contextIsPm && <button type="button" className="is-danger" onClick={() => { if (contextMenu.nodeId) removeNodes([contextMenu.nodeId]); setContextMenu(null); }}><Trash2 size={15} /><span><strong>删除工作环节</strong><small>同时删除与它相连的连接</small></span></button>}
                    {contextMenu.kind === "edge" && <button type="button" className="is-danger" onClick={() => deleteSelectedEdge(contextMenu.edgeId)}><Trash2 size={15} /><span><strong>删除这条连接</strong><small>两个工作环节将不再流转</small></span></button>}
                  </>}
                  {contextHireOpen && contextMenu.kind !== "edge" && <div className="context-inline-panel">
                    <div className="context-category-tabs">{(["PM", "策划", "分析研究", "设计创作", "交付支持"] as EmployeeOption["category"][]).map((category) => <button type="button" className={contextEmployeeCategory === category ? "is-active" : ""} key={category} onClick={() => setContextEmployeeCategory(category)}>{category}</button>)}</div>
                    <div className="context-employee-list">{activeEmployees.filter((employee) => employee.category === contextEmployeeCategory).map((employee) => <button type="button" key={employee.id} onClick={() => hireEmployeeFromContext(employee, contextMenu)}><StudioAvatar name={employee.name} avatar={employee.avatar} tone={activeEmployees.indexOf(employee)} /><span><strong>{employee.name}</strong><small>{employee.isProjectManager ? "替换顶部 PM" : `创建「${employee.defaultTask}」`}</small></span><Plus size={13} /></button>)}</div>
                    <button type="button" className="context-back-button" onClick={() => setContextHireOpen(false)}><ChevronRight size={13} /> 返回画布操作</button>
                  </div>}
                  {contextStageOpen && contextMenu.kind !== "edge" && <div className="context-inline-panel">
                    <div className="context-stage-templates">{stageTemplates.data?.filter((template) => template.nodeType !== "manager").map((template) => <button type="button" key={template.id} onClick={() => addTemplateNode(template, contextPlacement(contextMenu))}><span>{template.requiredCapabilities.includes("image_generation") ? <FileImage size={15} /> : template.nodeType === "human_confirmation" ? <UserRound size={15} /> : <Sparkles size={15} />}</span><div><strong>{template.name}</strong><small>{template.defaultEmployee?.name ?? "项目中指定员工"}</small></div><Plus size={12} /></button>)}</div>
                    <footer><input value={contextCustomName} onChange={(event) => setContextCustomName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && contextCustomName.trim()) addCustomNode({ name: contextCustomName, ...contextPlacement(contextMenu) }); }} placeholder="输入自定义工作环节名称" /><button type="button" disabled={!contextCustomName.trim()} onClick={() => addCustomNode({ name: contextCustomName, ...contextPlacement(contextMenu) })}>创建</button></footer>
                    <button type="button" className="context-back-button" onClick={() => setContextStageOpen(false)}><ChevronRight size={13} /> 返回画布操作</button>
                  </div>}
                </div>}
              </div>
              {!canvasFullscreen && <button type="button" className="canvas-resize-rail" onPointerDown={beginCanvasResize} aria-label="拖动调整画布高度"><MoveVertical size={14} /><span>拖动调整画布高度</span></button>}
              <div className="workflow-principles">
                <div><Waypoints size={25} /><span><strong>流程可配</strong><small>按项目需求自由增减工作环节</small></span></div><ArrowRight size={18} />
                <div><UserRound size={25} /><span><strong>人机协同</strong><small>AI 员工执行，人类把控关键环节</small></span></div><ArrowRight size={18} />
                <div><FileOutput size={25} /><span><strong>结果流转</strong><small>上一步输出自动作为下一步输入</small></span></div>
              </div>
            </section>

            <section className="recommended-employees">
              <header><div><strong>项目人才库</strong><span>拖到画布空白处领取默认工作；拖到已有任务卡上即可替换执行员工</span></div><small><MoveVertical size={13} /><i /> {activeEmployees.length} 位可调度</small></header>
              <nav className="employee-deck-categories" aria-label="员工分类">
                {(["全部", "PM", "策划", "分析研究", "设计创作", "交付支持", "人机协作"] as EmployeeDeckCategory[]).map((category) => <button type="button" className={employeeDeckCategory === category ? "is-active" : ""} key={category} onClick={() => setEmployeeDeckCategory(category)}>{category}<span>{category === "全部" ? activeEmployees.length + 1 : category === "人机协作" ? 1 : activeEmployees.filter((employee) => employee.category === category).length}</span></button>)}
              </nav>
              <div className="employee-hiring-deck">
                {deckEmployees.map((employee, index) => (
                  <article
                    className={`hire-employee-card ${employee.isProjectManager ? "hire-pm-card" : ""} ${draggedHire?.kind === "employee" && draggedHire.employeeId === employee.id ? "is-dragging" : ""}`}
                    draggable
                    tabIndex={0}
                    aria-label={employee.isProjectManager ? `拖拽 ${employee.name} 到顶部替换项目 PM` : `拖拽 ${employee.name} 到画布创建工作环节，或拖到现有环节替换员工`}
                    key={employee.id}
                    onDragStart={(event) => onHireDragStart(event, { kind: "employee", employeeId: employee.id })}
                    onDragEnd={onHireDragEnd}
                    onPointerDown={(event) => beginHirePointer(event, { kind: "employee", employeeId: employee.id })}
                    onKeyDown={(event) => { if (event.key !== "Enter") return; const pmNode = definition.nodes.find((node) => node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager"); if (employee.isProjectManager && pmNode) replaceEmployeeOnNode(pmNode.id, { kind: "employee", employeeId: employee.id }); else insertHiredNode({ kind: "employee", employeeId: employee.id }, definition.nodes.length); }}
                  >
                    <header>
                      <StudioAvatar name={employee.name} avatar={employee.avatar} tone={index} />
                      <div><span>{employee.category}</span><strong>{employee.name}</strong><small>{employee.role.replace(/^Project Manager\s*·?\s*/, "")}</small></div>
                      <GripVertical size={15} />
                    </header>
                    <p>{employee.description?.trim() || `${employee.role}，可根据项目要求完成专业分析、结构化产出与团队协作。`}</p>
                    <div className="hire-default-assignment"><small>{employee.isProjectManager ? "项目职责" : "默认工作"}</small><strong>{employee.defaultTask}</strong></div>
                    <div className="hire-employee-capabilities">
                      {employee.capabilities.slice(0, 3).map((capability) => <span key={capability.key}>{capability.name}</span>)}
                      {!employee.capabilities.length && <span>等待配置能力</span>}
                    </div>
                    <footer><span><i /> 在岗</span><strong><UserPlus size={13} /> {employee.isProjectManager ? "拖到顶部替换" : "拖入或替换"}</strong></footer>
                  </article>
                ))}
                {(employeeDeckCategory === "全部" || employeeDeckCategory === "人机协作") && <article
                  className={`hire-employee-card hire-human-card ${draggedHire?.kind === "human" ? "is-dragging" : ""}`}
                  draggable
                  tabIndex={0}
                  aria-label="拖拽人机协同员工到画布创建审稿会"
                  onDragStart={(event) => onHireDragStart(event, { kind: "human" })}
                  onDragEnd={onHireDragEnd}
                  onPointerDown={(event) => beginHirePointer(event, { kind: "human" })}
                  onKeyDown={(event) => { if (event.key === "Enter") insertHiredNode({ kind: "human" }, definition.nodes.length); }}
                >
                  <header><span className="human-hire-avatar"><UserRound size={22} /></span><div><span>人机协作</span><strong>审稿会</strong><small>人工确认 / PM 判断</small></div><GripVertical size={15} /></header>
                  <p>在关键成果之后暂停流程，由你与 PM 查看推荐意见并决定通过、补充或退回。</p>
                  <div className="hire-default-assignment"><small>默认工作</small><strong>项目审稿会</strong></div>
                  <div className="hire-employee-capabilities"><span>人工审核</span><span>修改反馈</span><span>继续决策</span></div>
                  <footer><span><i /> 随时参与</span><strong><UserPlus size={13} /> 向上拖动</strong></footer>
                </article>}
                <Link className="hire-more-card" href="/employees"><span><Bot size={22} /></span><strong>员工中心</strong><small>新增或编辑员工资料</small><em>查看更多 <ArrowRight size={13} /></em></Link>
              </div>
            </section>
          </main>
          <NodeInspector employees={employees} />
        </div>

        <button type="button" className={`reference-manager-assist ${chatOpen ? "is-open" : ""}`} onClick={() => setChatOpen((value) => !value)}><MessageCircleMore size={17} /><span>让 PM 帮我调整流程</span><ChevronDown size={15} /></button>
        {chatOpen && <div className="reference-manager-chat"><textarea value={managerText} onChange={(event) => setManagerText(event.target.value)} placeholder="例如：在视觉需求后增加一次竞品分析" rows={3} /><button type="button" disabled={!managerText.trim() || manager.isPending} onClick={() => manager.mutate()}>{manager.isPending ? "正在分析…" : <><Sparkles size={15} /> 生成修改建议</>}</button></div>}
        {preflightOpen && <aside className="workflow-preflight-panel" aria-label="工作流执行预检">
          <header><span className={preflight.executable ? "is-ready" : "has-error"}>{preflight.executable ? <ShieldCheck size={22} /> : <AlertTriangle size={22} />}</span><div><small>EXECUTION PREFLIGHT</small><h2>{preflight.executable ? preflight.summary.warnings ? "流程可执行，但需要确认" : "流程已经闭环" : "流程暂时无法执行"}</h2><p>{preflight.summary.errors} 项阻断 · {preflight.summary.warnings} 项建议</p></div><button type="button" onClick={() => setPreflightOpen(false)} aria-label="关闭预检"><X size={18} /></button></header>
          <div className="workflow-preflight-overview"><div><strong>{definition.nodes.filter((node) => node.enabled).length}</strong><span>启用环节</span></div><div><strong>{definition.edges.length}</strong><span>工作连接</span></div><div className={preflight.summary.errors ? "has-error" : "is-ready"}><strong>{preflight.summary.errors || "✓"}</strong><span>执行阻断</span></div></div>
          <div className="workflow-preflight-list">{preflight.issues.length ? preflight.issues.map((issue, index) => <button type="button" className={`preflight-issue is-${issue.severity}`} key={`${issue.code}-${index}`} onClick={() => focusPreflightIssue(issue)}><span>{issue.severity === "error" ? <AlertTriangle size={16} /> : <CircleHelp size={16} />}</span><div><header><strong>{issue.title}</strong><i>{issue.severity === "error" ? "阻止执行" : "建议确认"}</i></header><p>{issue.message}</p><small>{issue.suggestion}</small></div><ChevronRight size={15} /></button>) : <div className="preflight-empty"><CheckCircle2 size={34} /><strong>结构与数据链路全部通过</strong><p>所有启用环节都能够抵达最终交付，员工能力和上下游数据契约匹配。</p></div>}</div>
          <footer><button type="button" className="reference-ghost" onClick={() => setPreflightOpen(false)}>返回画布修改</button>{activeRun && activeRunHref ? <Link className="reference-primary" href={activeRunHref}><span className="run-return-live-dot" />{runStatusLabel(activeRun.status)} · 返回执行现场</Link> : <button type="button" className="reference-primary" disabled={!preflight.executable || start.isPending} onClick={() => start.mutate()}>{start.isPending ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />}{preflight.summary.warnings ? "确认风险并执行" : "通过预检，开始执行"}</button>}</footer>
        </aside>}
      </div>
      {(notice || save.isError || start.isError) && <div className={`canvas-toast ${save.isError || start.isError ? "is-error" : ""}`}>{save.isError ? save.error.message : start.isError ? start.error.message : notice}</div>}
    </div>
  );
}

function employeeName(node: WorkflowNode, employees: EmployeeOption[]) {
  if (node.nodeType === "human_confirmation") return "由你完成";
  if (node.nodeType === "deliverable") return "本项目 PM";
  return employees.find((item) => item.id === node.assigneeEmployeeId)?.name ?? (node.nodeType === "manager" ? "项目 PM" : "尚未分配");
}
