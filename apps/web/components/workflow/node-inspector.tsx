"use client";

import {
  ArrowDownLeft,
  Bot,
  Box,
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
  const outputName = outputLabel(node.name);
  return (
    <aside className="reference-inspector">
      <header>
        <div><h2>工作环节配置</h2><p>当前选择：第 {String(index + 1).padStart(2, "0")} 步 {node.name}{node.optional ? "（可选）" : ""}</p></div>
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
            <select value={node.assigneeEmployeeId ?? ""} onChange={(event) => { const selected = employees.find((item) => item.id === event.target.value); updateNode(node.id, { assigneeEmployeeId: selected?.id, assigneeEmployeeVersionId: selected?.versionId }); }} disabled={node.nodeType === "human_confirmation" || node.nodeType === "deliverable"}>
              <option value="">项目中暂不指定</option>
              {employees.filter((item) => item.status === "active").map((item) => <option value={item.id} key={item.id}>{item.name} · {item.role}{item.modelId ? ` · ${item.modelId}` : ""}</option>)}
            </select>
            <button type="button">更换</button>
          </div>
        </section>

        <section>
          <h3><FileOutput size={15} /> 预期输出</h3>
          <div className="inspector-output-card"><span><FileOutput size={16} /></span><strong>{outputName}</strong><button type="button">预览示例</button></div>
        </section>

        <section>
          <h3><Database size={15} /> 数据来源</h3>
          <div className="inspector-source-card"><span><Database size={16} /></span><strong>{node.inputBindings.length ? `${node.inputBindings.length} 项上游结构化输入` : "项目 Brief 与上游成果"}</strong><button type="button">配置</button></div>
        </section>

        <section>
          <h3><ArrowDownLeft size={15} /> 下游接收方</h3>
          <div className="inspector-downstream"><Sparkles size={17} /><div><strong>{downstream?.name ?? "流程终点"}</strong><p>{downstream ? `输出将自动同步给第 ${String((definition?.nodes.findIndex((item) => item.id === downstream.id) ?? 0) + 1).padStart(2, "0")} 步` : "成果将在此工作环节正式归档"}</p></div></div>
        </section>

        <section>
          <div className="inspector-section-head"><h3>人类补充要求 <small>项目经理提示</small></h3><button type="button">示例</button></div>
          <textarea rows={4} value={node.customInstruction ?? ""} onChange={(event) => updateNode(node.id, { customInstruction: event.target.value })} placeholder="告诉这位员工本项目中特别需要注意的内容…" />
        </section>

        <section className="node-note">
          <div><Sparkles size={17} /><strong>工作环节说明</strong><span>{node.enabled ? "已开启" : "已关闭"}</span><input type="checkbox" checked={node.enabled} onChange={(event) => updateNode(node.id, { enabled: event.target.checked })} /></div>
          <p>{node.description ?? "此工作环节将使用明确的上游输入执行任务，并把结构化成果自动流转给下一环节。"}</p>
        </section>
      </div>
      <footer><button type="button" onClick={() => removeNodes([node.id])}><Trash2 size={15} /> 移除这个工作环节</button></footer>
    </aside>
  );
}

function outputLabel(name: string) {
  if (/图片|视觉/.test(name)) return `${name}成果`;
  if (/确认/.test(name)) return "人工决策记录";
  if (/交付/.test(name)) return "正式项目交付包";
  return `${name}报告`;
}
