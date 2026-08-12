"use client";

import {
  Bot,
  ChartNoAxesCombined,
  CheckSquare2,
  CircleUserRound,
  ClipboardList,
  FileCheck2,
  GitMerge,
  Image as ImageIcon,
  Sparkles,
  UploadCloud
} from "lucide-react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import type { NodeType } from "@/lib/types";
import { EmployeeAvatar } from "@/components/employee-avatar";

export type WorkflowNodeData = {
  [key: string]: unknown;
  label: string;
  nodeType: NodeType;
  employeeName: string;
  employeeAvatar?: string | null | undefined;
  enabled: boolean;
  optional: boolean;
  requiresHumanConfirmation: boolean;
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

export function WorkflowNodeCard({ data, selected }: NodeProps<WorkflowFlowNode>) {
  return (
    <article className={`sequence-node sequence-tone-${data.index % 5} ${selected ? "is-selected" : ""} ${!data.enabled ? "is-disabled" : ""}`}>
      <Handle type="target" position={Position.Left} className="sequence-handle" />
      <header>
        <span className="sequence-number">{String(data.index + 1).padStart(2, "0")}</span>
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
      <Handle type="source" position={Position.Right} className="sequence-handle" />
    </article>
  );
}
