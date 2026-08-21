"use client";

import {
  ArrowDownLeft,
  Bot,
  Box,
  ClipboardList,
  Database,
  FileOutput,
  Settings2,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import Link from "next/link";
import type { EmployeeOption } from "@/lib/types";
import { useWorkflowStore } from "@/stores/workflow-store";
import { StudioAvatar } from "@/components/studio-rail";

export function NodeInspector({ employees }: { employees: EmployeeOption[] }) {
  const { definition, selectedNodeId, selectNode, updateNode, removeNodes } = useWorkflowStore();
  const node = definition?.nodes.find((item) => item.id === selectedNodeId);
  if (!node) {
    return (
      <aside className="reference-inspector is-empty">
        <div><Box size={25} /><h3>选择一个工作环节</h3><p>点击画布中的步骤卡，配置协作员工、输入输出和补充要求。</p></div>
      </aside>
    );
  }
  const index = definition?.nodes.findIndex((item) => item.id === node.id) ?? 0;
  const downstreamId = definition?.edges.find((edge) => edge.sourceNodeId === node.id)?.targetNodeId;
  const downstream = definition?.nodes.find((item) => item.id === downstreamId);
  const employee = employees.find((item) => item.id === node.assigneeEmployeeId);
  const isProjectManagerNode = node.nodeType === "manager" && node.metadata?.systemLayer === "project_manager";
  const outputName = outputLabel(node.name);
  const inputContract = contractValue(node.metadata, "inputArtifactType");
  const outputContract = contractValue(node.metadata, "outputArtifactType");
  const patchContract = (key: "inputArtifactType" | "outputArtifactType", value: string) => {
    const metadata = { ...(node.metadata ?? {}) };
    if (value === "auto") delete metadata[key];
    else metadata[key] = value;
    updateNode(node.id, { metadata });
  };
  return (
    <aside className="reference-inspector">
      <header>
        <div><h2>{isProjectManagerNode ? "项目 PM 配置" : "工作环节配置"}</h2><p>{isProjectManagerNode ? "项目级统筹层 · 只接受 PM 类员工" : `当前选择：${node.name}${node.optional ? "（可选）" : ""}`}</p></div>
        <button type="button" onClick={() => selectNode(null)} aria-label="关闭配置"><X size={18} /></button>
      </header>
      <div className="reference-inspector-scroll">
        <label className="reference-field-title">工作环节名称
          <input value={node.name} onChange={(event) => updateNode(node.id, { name: event.target.value })} />
        </label>

        <section>
          <div className="inspector-section-head"><h3><Bot size={15} /> 协作员工</h3>{employee && <Link href={`/employees/${employee.id}`}><Settings2 size={13} /> 配置员工</Link>}</div>
          <div className="employee-picker">
            <StudioAvatar name={employee?.name ?? "未"} avatar={employee?.avatar} tone={index} />
            <select id={`employee-select-${node.id}`} value={node.assigneeEmployeeId ?? ""} onChange={(event) => { const selected = employees.find((item) => item.id === event.target.value); updateNode(node.id, { assigneeEmployeeId: selected?.id, assigneeEmployeeVersionId: selected?.versionId, ...(isProjectManagerNode && selected ? { description: `${selected.name}负责理解 Brief、组建项目组、接收汇报并推动关键决策。`, metadata: { ...(node.metadata ?? {}), projectManagerName: selected.name, projectManagerRole: selected.role } } : {}) }); }} disabled={node.nodeType === "human_confirmation" || node.nodeType === "deliverable"}>
              <option value="">项目中暂不指定</option>
              {employees.filter((item) => item.status === "active" && (isProjectManagerNode ? item.isProjectManager : !item.isProjectManager)).map((item) => <option value={item.id} key={item.id}>{item.name} · {item.role}{item.modelId ? ` · ${item.modelId}` : ""}</option>)}
            </select>
            <button type="button" disabled={node.nodeType === "human_confirmation" || node.nodeType === "deliverable"} onClick={() => document.getElementById(`employee-select-${node.id}`)?.focus()}>更换</button>
          </div>
        </section>

        {!isProjectManagerNode && node.nodeType !== "human_confirmation" && node.nodeType !== "deliverable" && <section className="task-card-config">
          <div className="inspector-section-head"><h3><ClipboardList size={15} /> 本次任务</h3><small>员工的项目任务单</small></div>
          <label>任务目标<textarea rows={3} value={node.defaultInstruction ?? ""} onChange={(event) => updateNode(node.id, { defaultInstruction: event.target.value })} placeholder="说明这位员工在本项目里要完成什么…" /></label>
          <label className="pm-report-toggle"><span><strong>完成后向 PM 汇报</strong><small>生成统一汇报摘要，并在画布显示虚线汇报关系</small></span><input type="checkbox" checked={node.metadata?.reportsToPm === true} onChange={(event) => updateNode(node.id, { metadata: { ...(node.metadata ?? {}), reportsToPm: event.target.checked, reportProtocol: event.target.checked } })} /></label>
        </section>}

        <section>
          <h3><FileOutput size={15} /> 预期输出</h3>
          <div className="inspector-output-card"><span><FileOutput size={16} /></span><strong>{outputName}</strong><select aria-label="输出成果类型" value={outputContract} onChange={(event) => patchContract("outputArtifactType", event.target.value)}>{contractOptions(inferredOutputContract(node)).map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></div>
        </section>

        <section>
          <h3><Database size={15} /> 数据来源</h3>
          <div className="inspector-source-card"><span><Database size={16} /></span><strong>{node.inputBindings.length ? `${node.inputBindings.length} 项上游结构化输入` : "项目 Brief 与上游成果"}</strong><select aria-label="需要的输入类型" value={inputContract} onChange={(event) => patchContract("inputArtifactType", event.target.value)}>{contractOptions(inferredInputContract(node)).map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></div>
        </section>

        <section>
          <h3><ArrowDownLeft size={15} /> 下游接收方</h3>
          <div className="inspector-downstream"><Sparkles size={17} /><div><strong>{downstream?.name ?? "流程终点"}</strong><p>{downstream ? `输出将自动同步给第 ${String((definition?.nodes.findIndex((item) => item.id === downstream.id) ?? 0) + 1).padStart(2, "0")} 步` : "成果将在此工作环节正式归档"}</p></div></div>
        </section>

        <section>
          <div className="inspector-section-head"><h3>本次特别关注 <small>人类补充要求</small></h3><button type="button" onClick={() => updateNode(node.id, { customInstruction: "请优先核对上游数据来源；输出时列明结论、依据、风险与下一步建议，不确定的信息必须明确标注。" })}>示例</button></div>
          <textarea rows={4} value={node.customInstruction ?? ""} onChange={(event) => updateNode(node.id, { customInstruction: event.target.value })} placeholder="告诉这位员工本项目中特别需要注意的内容…" />
        </section>

        <section className="node-note">
          <div><Sparkles size={17} /><strong>工作环节说明</strong><span>{node.enabled ? "已开启" : "已关闭"}</span><input type="checkbox" checked={node.enabled} onChange={(event) => updateNode(node.id, { enabled: event.target.checked })} /></div>
          <p>{node.description ?? "此工作环节将使用明确的上游输入执行任务，并把结构化成果自动流转给下一环节。"}</p>
        </section>
      </div>
      <footer>{isProjectManagerNode ? <p className="pm-protected-note">PM 是本项目的统筹层，不能删除；可从下方 PM 卡片拖入替换。</p> : <button type="button" onClick={() => removeNodes([node.id])}><Trash2 size={15} /> 移除这个工作环节</button>}</footer>
    </aside>
  );
}

function outputLabel(name: string) {
  if (/图片|视觉/.test(name)) return `${name}成果`;
  if (/确认/.test(name)) return "人工决策记录";
  if (/交付/.test(name)) return "正式项目交付包";
  return `${name}报告`;
}

const contractLabels: Record<string, string> = {
  any: "任意成果",
  text: "文本",
  structured_data: "结构化数据",
  image: "图片",
  document: "文档",
  decision: "人工决策",
  deliverable: "正式交付包"
};

function contractValue(metadata: Record<string, unknown> | undefined, key: string) {
  const value = metadata?.[key];
  return typeof value === "string" && value in contractLabels ? value : "auto";
}

function contractOptions(inferred: string) {
  return [
    { value: "auto", label: `自动判断 · ${contractLabels[inferred]}` },
    ...Object.entries(contractLabels).map(([value, label]) => ({ value, label }))
  ];
}

function inferredInputContract(node: { nodeType: string; requiredCapabilities: string[] }) {
  if (["human_confirmation", "deliverable", "manager"].includes(node.nodeType)) return "any";
  if (node.requiredCapabilities.includes("image_generation")) return "structured_data";
  return "any";
}

function inferredOutputContract(node: { nodeType: string; requiredCapabilities: string[] }) {
  if (node.nodeType === "human_confirmation") return "decision";
  if (node.nodeType === "deliverable") return "deliverable";
  if (node.requiredCapabilities.includes("image_generation")) return "image";
  return "structured_data";
}
