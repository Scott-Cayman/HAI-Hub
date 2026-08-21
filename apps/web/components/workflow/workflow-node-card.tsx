"use client";

import {
  Bot,
  AlertCircle,
  ChartNoAxesCombined,
  CheckCircle2,
  CheckSquare2,
  CircleUserRound,
  Clock3,
  ClipboardList,
  FileCheck2,
  GitMerge,
  Image as ImageIcon,
  Sparkles,
  UploadCloud
} from "lucide-react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { DragEvent } from "react";
import type { NodeType } from "@/lib/types";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { HIRE_DRAG_MIME, parseHireDragPayload, type HireDragPayload } from "./hire-drag";

type WorkflowNodeData = {
  [key: string]: unknown;
  label: string;
  nodeType: NodeType;
  employeeName: string;
  employeeAvatar?: string | null | undefined;
  enabled: boolean;
  optional: boolean;
  requiresHumanConfirmation: boolean;
  hasIncomingConnection: boolean;
  hasOutgoingConnection: boolean;
  validationSeverity?: "error" | "warning" | undefined;
  isProjectManagerNode?: boolean | undefined;
  pmRole?: string | undefined;
  pmStatusTone?: "waiting" | "completed" | "review" | undefined;
  pmStatusText?: string | undefined;
  pmLiveStatus?: string | undefined;
  pmTeamSize?: number | undefined;
  reportsToPm?: boolean | undefined;
  hireFallback?: HireDragPayload | null | undefined;
  onHireDrop?: ((nodeId: string, payload: { kind: "employee"; employeeId: string } | { kind: "human" }) => void) | undefined;
  runtimeStatus?: "waiting" | "queued" | "running" | "completed" | "waiting_human" | "failed" | "disabled" | undefined;
  runtimeCurrent?: boolean | undefined;
  index: number;
};
export type WorkflowFlowNode = Node<WorkflowNodeData, "workflowNode">;

function NodeIcon({ data }: { data: WorkflowNodeData }) {
  const props = { size: 26, strokeWidth: 1.8 };
  if (data.index === 0) return <UploadCloud {...props} />;
  if (/视觉|图片/.test(data.label)) return <ImageIcon {...props} />;
  if (/汇报|报告/.test(data.label)) return <ClipboardList {...props} />;
  if (/交付|汇总/.test(data.label)) return <CheckSquare2 {...props} />;
  if (/分析|需求/.test(data.label)) return <ChartNoAxesCombined {...props} />;
  if (data.nodeType === "manager") return <Sparkles {...props} />;
  if (data.nodeType === "human_confirmation") return <CircleUserRound {...props} />;
  if (data.nodeType === "merge") return <GitMerge {...props} />;
  if (data.nodeType === "deliverable") return <FileCheck2 {...props} />;
  return <Bot {...props} />;
}

export function WorkflowNodeCard({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const acceptEmployeeDrop = (event: DragEvent<HTMLElement>) => {
    if (!data.onHireDrop) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
  };
  const handleEmployeeDrop = (event: DragEvent<HTMLElement>) => {
    if (!data.onHireDrop) return;
    event.preventDefault();
    event.stopPropagation();
    const payload = parseHireDragPayload(event.dataTransfer.getData(HIRE_DRAG_MIME)) ?? parseHireDragPayload(event.dataTransfer.getData("text/plain")) ?? data.hireFallback;
    if (payload) data.onHireDrop(id, payload);
  };
  if (data.isProjectManagerNode) {
    const StatusIcon = data.pmStatusTone === "completed" ? CheckCircle2 : data.pmStatusTone === "review" ? AlertCircle : Clock3;
    return (
      <article className={`sequence-pm-node ${selected ? "is-selected" : ""} pm-status-${data.pmStatusTone ?? "waiting"} ${data.runtimeStatus ? `runtime-status-${data.runtimeStatus}` : ""} ${data.runtimeCurrent ? "is-runtime-current" : ""}`} onDragOverCapture={acceptEmployeeDrop} onDropCapture={handleEmployeeDrop}>
        <div className="pm-node-identity">
          <EmployeeAvatar name={data.employeeName} src={data.employeeAvatar} className="pm-node-avatar" />
          <span><small>PROJECT MANAGER</small><strong>{data.employeeName}</strong><em>{data.pmRole ?? "项目统筹与决策"}</em></span>
        </div>
        <div className="pm-node-state"><span><StatusIcon size={15} /><b>{data.pmStatusTone === "completed" ? "已完成" : data.pmStatusTone === "review" ? "需要审核" : "等待中"}</b></span><p>{data.pmStatusText ?? "等待项目团队递交下一项阶段成果"}</p><small className="pm-node-live-status"><Sparkles size={10}/>{data.pmLiveStatus ?? "等待下一项调度"}</small></div>
        <div className="pm-node-team"><span>{data.pmTeamSize ?? 0}</span><small>项目成员</small></div>
        <Handle id="pm-gateway" type="source" position={Position.Bottom} className="sequence-handle pm-gateway-handle" aria-label="PM 汇报与决策连接点" />
      </article>
    );
  }
  return (
    <article className={`sequence-node sequence-tone-${data.index % 5} ${selected ? "is-selected" : ""} ${!data.enabled ? "is-disabled" : ""} ${data.reportsToPm ? "reports-to-pm" : ""} ${data.validationSeverity ? `has-validation-${data.validationSeverity}` : ""} ${data.runtimeStatus ? `runtime-status-${data.runtimeStatus}` : ""} ${data.runtimeCurrent ? "is-runtime-current" : ""}`} onDragOverCapture={acceptEmployeeDrop} onDropCapture={handleEmployeeDrop}>
      <Handle id="in" type="target" position={Position.Left} className={`sequence-handle sequence-target-handle ${data.hasIncomingConnection ? "is-connected" : "is-open"}`} />
      <header>
        <span className="sequence-number">{String(data.index).padStart(2, "0")}</span>
        {data.reportsToPm && <span className="sequence-report-badge">汇报 PM</span>}
        {data.validationSeverity && <i className={`sequence-validation-dot is-${data.validationSeverity}`} title={data.validationSeverity === "error" ? "此环节阻止流程执行" : "此环节需要确认"} />}
        {data.runtimeStatus && <span className={`sequence-runtime-status is-${data.runtimeStatus}`}><i />{runtimeStatusLabel(data.runtimeStatus)}</span>}
        {data.optional && <span className="sequence-optional">可选</span>}
        {data.optional && <i className={`sequence-switch ${data.enabled ? "is-on" : ""}`}><b /></i>}
      </header>
      <span className="sequence-icon"><NodeIcon data={data} /></span>
      <strong>{data.label}</strong>
      <footer>
        <EmployeeAvatar name={data.employeeName} src={data.employeeAvatar} className="sequence-employee-avatar" />
        <span>{data.employeeName}</span>
        {data.requiresHumanConfirmation && <small>需确认</small>}
      </footer>
      <Handle id="out" type="source" position={Position.Right} className={`sequence-handle sequence-source-handle ${data.hasOutgoingConnection ? "is-connected" : "is-open"}`} />
    </article>
  );
}

function runtimeStatusLabel(status: NonNullable<WorkflowNodeData["runtimeStatus"]>) {
  return ({ waiting: "等待中", queued: "准备中", running: "执行中", completed: "已完成", waiting_human: "待确认", failed: "需处理", disabled: "已停用" } as const)[status];
}
