"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Blocks, Bot, FileSearch, FileText, Image, Layers3, Pencil, Plus, Save, Search, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { ProductPage } from "@/components/app-shell";
import { api } from "@/lib/api";
import type { WorkStageTemplate } from "@/lib/types";

type Capability = { id: string; key: string; name: string; description: string; providerType: string; enabled: boolean; riskLevel: string; employeeCount: number };
type Employee = { id: string; name: string; role: string; status: string };
type StageDraft = {
  id?: string;
  name: string;
  description: string;
  nodeType: WorkStageTemplate["nodeType"];
  defaultEmployeeId: string | null;
  requiredCapabilities: string[];
  defaultInstruction: string;
  requiresHumanConfirmation: boolean;
  enabled: boolean;
  sortOrder: number;
};
const iconMap = {
  gpt_workspace: Blocks,
  web_search: Search,
  image_generation: Image,
  file_read: FileText,
  knowledge_retrieval: FileSearch,
  structured_output: Sparkles,
  gpt_web_search: Search,
  gpt_image_generation: Image,
  gpt_file_read: FileText,
  gpt_knowledge_retrieval: FileSearch,
  gpt_structured_output: Sparkles
};
const emptyStage: StageDraft = { name: "", description: "", nodeType: "agent_task", defaultEmployeeId: null, requiredCapabilities: [], defaultInstruction: "", requiresHumanConfirmation: false, enabled: true, sortOrder: 100 };

export default function CapabilitiesPage() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<StageDraft | null>(null);
  const capabilities = useQuery({ queryKey: ["capabilities"], queryFn: () => api<Capability[]>("/api/capabilities") });
  const employees = useQuery({ queryKey: ["employees"], queryFn: () => api<Employee[]>("/api/employees") });
  const stages = useQuery({ queryKey: ["work-stage-templates", "all"], queryFn: () => api<WorkStageTemplate[]>("/api/work-stage-templates?includeDisabled=true") });
  const toggle = useMutation({ mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api(`/api/capabilities/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) }), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["capabilities"] }) });
  const saveStage = useMutation({
    mutationFn: (value: StageDraft) => api(value.id ? `/api/work-stage-templates/${value.id}` : "/api/work-stage-templates", { method: value.id ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) }),
    onSuccess: () => { setDraft(null); queryClient.invalidateQueries({ queryKey: ["work-stage-templates"] }); }
  });
  const deleteStage = useMutation({ mutationFn: (id: string) => api(`/api/work-stage-templates/${id}`, { method: "DELETE" }), onSuccess: () => { setDraft(null); queryClient.invalidateQueries({ queryKey: ["work-stage-templates"] }); } });
  const activeEmployees = employees.data?.filter((employee) => employee.status === "active") ?? [];

  return <ProductPage><div className="page-wrap capability-registry-page">
    <header className="page-heading"><div><p className="eyebrow">WORK SYSTEM REGISTRY</p><h1>能力与工作环节</h1><p>能力定义员工会什么；工作环节定义项目里做什么、默认由谁负责，以及成果如何进入下一步。</p></div><span className="status-pill"><ShieldCheck size={14} /> 配置变更均记录审计</span></header>

    <section className="stage-registry surface" id="work-stage-library">
      <header><div><span className="icon-tile icon-mint"><Layers3 size={20} /></span><div><p>WORK STAGE LIBRARY</p><h2>工作环节库</h2><small>预设标准工作方法，供所有项目画布直接调用。</small></div></div><button type="button" onClick={() => setDraft({ ...emptyStage, sortOrder: (stages.data?.length ?? 0) * 10 + 10 })}><Plus size={16} /> 新建工作环节</button></header>
      <div className="stage-registry-layout">
        <div className="stage-template-list">
          {stages.isLoading && <div className="loading-shimmer" />}
          {stages.data?.map((stage, index) => <article key={stage.id} className={!stage.enabled ? "is-disabled" : ""}>
            <span className={`stage-order stage-type-${stage.nodeType}`}>{String(index + 1).padStart(2, "0")}</span>
            <div><header><strong>{stage.name}</strong><i>{stage.nodeType === "human_confirmation" ? "人工协作" : stage.nodeType === "manager" ? "PM 协调" : "AI 执行"}</i></header><p>{stage.description}</p><footer><span><Bot size={12} /> {stage.defaultEmployee?.name ?? "由项目指定员工"}</span><span>{stage.requiredCapabilities.length} 项能力</span><span>{stage.requiresHumanConfirmation ? "需人工确认" : "自动流转"}</span></footer></div>
            <button type="button" aria-label={`编辑${stage.name}`} onClick={() => setDraft({ id: stage.id, name: stage.name, description: stage.description, nodeType: stage.nodeType, defaultEmployeeId: stage.defaultEmployeeId ?? null, requiredCapabilities: stage.requiredCapabilities, defaultInstruction: stage.defaultInstruction, requiresHumanConfirmation: stage.requiresHumanConfirmation, enabled: stage.enabled, sortOrder: stage.sortOrder })}><Pencil size={15} /></button>
          </article>)}
        </div>
        <aside className={`stage-editor ${draft ? "is-editing" : ""}`}>
          {!draft ? <div className="stage-editor-empty"><Layers3 size={27} /><strong>选择一个工作环节</strong><p>可以配置默认员工、任务要求、所需能力与人工确认规则。画布会实时使用启用中的环节。</p></div> : <StageEditor draft={draft} capabilities={capabilities.data ?? []} employees={activeEmployees} pending={saveStage.isPending} onChange={(value) => setDraft(value)} onCancel={() => setDraft(null)} onSave={() => saveStage.mutate(draft)} {...(draft.id ? { onDelete: () => { if (window.confirm(`确认删除“${draft.name}”吗？现有项目中的环节不会受影响。`)) deleteStage.mutate(draft.id!); } } : {})} />}
        </aside>
      </div>
    </section>

    <section className="capability-registry-section">
      <div className="capability-overview"><div><span className="icon-tile icon-mint"><Blocks size={20} /></span><strong>{capabilities.data?.filter((item) => item.enabled).length ?? 0}</strong><p>项底层能力已启用</p></div><p>员工版本绑定具体能力，工作环节只声明执行这一步所需的能力。停用能力不会改写历史运行。</p></div>
      <div className="capability-table surface">{capabilities.data?.map((capability) => { const Icon = iconMap[capability.key as keyof typeof iconMap] ?? Blocks; return <article key={capability.id}><span className="capability-icon"><Icon size={20} /></span><div className="capability-name"><strong>{capability.name}</strong><code>{capability.key}</code></div><p>{capability.description}</p><span className="provider-badge">{providerLabel(capability.providerType)}</span><span className={`risk-badge risk-${capability.riskLevel}`}>{riskLabel(capability.riskLevel)}</span><span className="employee-count">{capability.employeeCount} 位员工</span><button className={`switch ${capability.enabled ? "is-on" : ""}`} onClick={() => toggle.mutate({ id: capability.id, enabled: !capability.enabled })} aria-label={`${capability.enabled ? "停用" : "启用"}${capability.name}`}><i /></button></article>; })}</div>
    </section>
  </div></ProductPage>;
}

function StageEditor({ draft, capabilities, employees, pending, onChange, onCancel, onSave, onDelete }: { draft: StageDraft; capabilities: Capability[]; employees: Employee[]; pending: boolean; onChange: (value: StageDraft) => void; onCancel: () => void; onSave: () => void; onDelete?: () => void }) {
  const patch = (value: Partial<StageDraft>) => onChange({ ...draft, ...value });
  return <div className="stage-editor-form">
    <header><div><p>{draft.id ? "EDIT WORK STAGE" : "NEW WORK STAGE"}</p><h3>{draft.id ? "编辑工作环节" : "新建工作环节"}</h3></div><button type="button" onClick={onCancel}>取消</button></header>
    <label>环节名称<input value={draft.name} onChange={(event) => patch({ name: event.target.value })} placeholder="例如：第二轮视觉需求整理" /></label>
    <label>环节说明<textarea rows={2} value={draft.description} onChange={(event) => patch({ description: event.target.value })} placeholder="说明这个环节要解决什么问题" /></label>
    <div className="stage-editor-pair"><label>执行方式<select value={draft.nodeType} onChange={(event) => { const nodeType = event.target.value as StageDraft["nodeType"]; patch({ nodeType, requiresHumanConfirmation: nodeType === "human_confirmation", defaultEmployeeId: nodeType === "human_confirmation" ? null : draft.defaultEmployeeId }); }}><option value="agent_task">AI 员工执行</option><option value="manager">PM 协调</option><option value="human_confirmation">人工协作</option></select></label><label>默认负责人<select value={draft.defaultEmployeeId ?? ""} disabled={draft.nodeType === "human_confirmation"} onChange={(event) => patch({ defaultEmployeeId: event.target.value || null })}><option value="">项目中再指定</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.role}</option>)}</select></label></div>
    <fieldset><legend>执行所需能力</legend><div className="stage-capability-options">{capabilities.filter((capability) => capability.enabled).map((capability) => <label key={capability.key}><input type="checkbox" checked={draft.requiredCapabilities.includes(capability.key)} onChange={(event) => patch({ requiredCapabilities: event.target.checked ? [...draft.requiredCapabilities, capability.key] : draft.requiredCapabilities.filter((key) => key !== capability.key) })} /><span>{capability.name}</span></label>)}</div></fieldset>
    <label>默认任务要求<textarea rows={4} value={draft.defaultInstruction} onChange={(event) => patch({ defaultInstruction: event.target.value })} placeholder="告诉员工这一环节的标准完成要求和输出规范" /></label>
    <div className="stage-editor-flags"><label><input type="checkbox" checked={draft.requiresHumanConfirmation} onChange={(event) => patch({ requiresHumanConfirmation: event.target.checked })} /><span><strong>完成后需要人工确认</strong><small>员工完成后暂停流程，等待负责人判断。</small></span></label><label><input type="checkbox" checked={draft.enabled} onChange={(event) => patch({ enabled: event.target.checked })} /><span><strong>在项目画布中启用</strong><small>停用后不再出现在常用工作环节中。</small></span></label></div>
    <footer>{onDelete ? <button type="button" className="stage-delete" onClick={onDelete}><Trash2 size={14} /> 删除预设</button> : <span />}<button type="button" className="stage-save" disabled={pending || draft.name.trim().length < 2} onClick={onSave}><Save size={14} /> {pending ? "保存中…" : "保存工作环节"}</button></footer>
  </div>;
}

function providerLabel(value: string) { return ({ model_native: "模型原生", tool: "工具", internal: "内部服务", mcp: "MCP" } as Record<string, string>)[value] ?? value; }
function riskLabel(value: string) { return ({ read: "只读", write: "写入", external_action: "外部操作", sensitive_action: "敏感操作" } as Record<string, string>)[value] ?? value; }
