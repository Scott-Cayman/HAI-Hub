"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Blocks, Bot, Check, ChevronLeft, CircleDot, Cpu, FileJson, History, ImagePlus, Link2, LoaderCircle, Save, Server, Settings2, Sparkles, Trash2, Wifi, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Employee } from "@/app/employees/page";
import { EmployeeAvatar } from "@/components/employee-avatar";

type Capability = { id: string; key: string; name: string; description: string; enabled: boolean; riskLevel: string };
type ModelOption = { id: string; name: string; selectable: boolean; parameterSize?: string; quantization?: string };
type ModelChannel = { provider: string; name: string; configured: boolean; online: boolean; endpoint: string; version?: string | null; models: ModelOption[] };
type ModelCatalog = { channels: ModelChannel[] };
type EmployeeForm = { name: string; role: string; description: string; avatar: string; rolePrompt: string; modelPolicyKey: string; modelProvider: string; modelId: string; outputRequirements: string; status: string; capabilityIds: string[] };
const emptyForm: EmployeeForm = { name: "", role: "", description: "", avatar: "", rolePrompt: "", modelPolicyKey: "", modelProvider: "ollama", modelId: "gemma4:26b", outputRequirements: "使用结构化 Markdown，结论清晰并标注假设。", status: "draft", capabilityIds: [] };
const tabs = [{ key: "basic", label: "基本信息", icon: Bot }, { key: "prompt", label: "角色提示词", icon: Sparkles }, { key: "capabilities", label: "能力", icon: Blocks }, { key: "model", label: "模型", icon: Settings2 }, { key: "io", label: "输入输出", icon: FileJson }, { key: "versions", label: "版本", icon: History }] as const;

export function EmployeeEditor({ id }: { id?: string }) {
  const router = useRouter(); const queryClient = useQueryClient();
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("basic");
  const [form, setForm] = useState<EmployeeForm>(emptyForm);
  const employee = useQuery({ queryKey: ["employee", id], queryFn: () => api<Employee & { rolePrompt: string; outputRequirements: string; capabilityIds: string[] }>(`/api/employees/${id}`), enabled: !!id });
  const capabilities = useQuery({ queryKey: ["capabilities"], queryFn: () => api<Capability[]>("/api/capabilities") });
  const modelCatalog = useQuery({ queryKey: ["model-catalog"], queryFn: () => api<ModelCatalog>("/api/model-catalog"), refetchInterval: 30_000 });
  useEffect(() => {
    if (!employee.data) return;
    // Query completion is the external synchronization point for the editable draft.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({ name: employee.data.name, role: employee.data.role, description: employee.data.description, avatar: employee.data.avatar ?? "", rolePrompt: employee.data.rolePrompt, modelPolicyKey: employee.data.modelPolicyKey, modelProvider: employee.data.modelProvider, modelId: employee.data.modelId, outputRequirements: employee.data.outputRequirements, status: employee.data.status, capabilityIds: employee.data.capabilityIds });
  }, [employee.data]);
  const update = <K extends keyof EmployeeForm>(key: K, value: EmployeeForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const save = useMutation({
    mutationFn: () => api<Employee>(id ? `/api/employees/${id}/versions` : "/api/employees", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) }),
    onSuccess: (result) => { queryClient.invalidateQueries({ queryKey: ["employees"] }); router.push(`/employees/${result.id}`); }
  });
  const avatarUpload = useMutation({
    mutationFn: (file: File) => { const body = new FormData(); body.set("file", file); return api<{ url: string }>("/api/avatars", { method: "POST", body }); },
    onSuccess: ({ url }) => update("avatar", url)
  });
  const channels = modelCatalog.data?.channels ?? [];
  const selectedChannel = channels.find((channel) => channel.provider === form.modelProvider);
  const selectedModel = selectedChannel?.models.find((model) => model.id === form.modelId);
  const selectChannel = (channel: ModelChannel) => setForm((current) => ({ ...current, modelProvider: channel.provider, modelId: channel.models.find((model) => model.selectable)?.id ?? "", modelPolicyKey: "" }));
  return (
    <div className="employee-editor-page">
      <header className="editor-header"><Link href="/employees" className="back-link"><ChevronLeft size={16} /> 员工中心</Link><div><span className="eyebrow">{id ? "ITERATE EMPLOYEE" : "HIRE EMPLOYEE"}</span><h1>{id ? `迭代 ${employee.data?.name ?? "员工"} 的能力` : "招聘 AI 员工"}</h1></div><button className="button button-primary button-sm" disabled={!form.name || !form.role || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} {id ? "发布新版本" : "保存员工"}</button></header>
      <div className="editor-layout">
        <aside className="editor-tabs">{tabs.map(({ key, label, icon: Icon }) => <button className={tab === key ? "is-active" : ""} onClick={() => setTab(key)} key={key}><Icon size={16} />{label}{tab === key && <i />}</button>)}</aside>
        <main className="editor-panel surface">
          {employee.isLoading && <div className="loading-shimmer" />}
          {tab === "basic" && <section className="editor-section"><div className="section-title"><span className="section-icon"><Bot size={19} /></span><div><h2>这位员工是谁？</h2><p>员工是一个可持续迭代的岗位角色，不是某个模型名称。</p></div></div><div className="form-grid"><label>员工名称<input value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="例如：策划师 A" /></label><label>岗位<input value={form.role} onChange={(event) => update("role", event.target.value)} placeholder="例如：叙事型整合营销策划" /></label><label className="span-2">简介<textarea rows={4} value={form.description} onChange={(event) => update("description", event.target.value)} placeholder="说明职责边界与擅长的任务" /></label><label>状态<select value={form.status} onChange={(event) => update("status", event.target.value)}><option value="draft">草稿</option><option value="active">在岗</option><option value="inactive">停用</option><option value="archived">归档</option></select></label></div></section>}
          {tab === "basic" && <section className="editor-section avatar-config-section"><div className="section-title"><span className="section-icon icon-blue"><ImagePlus size={19} /></span><div><h2>员工头像</h2><p>上传图片或填写公网图片地址；保存后会同步显示在画布与工作台。</p></div></div><div className="avatar-config"><EmployeeAvatar name={form.name || "AI"} src={form.avatar} className="avatar-config-preview" /><div className="avatar-config-controls"><label><span><Link2 size={13} /> 图片 URL</span><input value={form.avatar} onChange={(event) => update("avatar", event.target.value)} placeholder="https://… 或上传本地图片" /></label><div><label className="button button-secondary button-sm avatar-upload-button"><ImagePlus size={15} /> {avatarUpload.isPending ? "上传中…" : "上传图片"}<input type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={avatarUpload.isPending} onChange={(event) => { const file = event.target.files?.[0]; if (file) avatarUpload.mutate(file); event.currentTarget.value = ""; }} /></label><button type="button" className="button button-quiet button-sm" disabled={!form.avatar} onClick={() => update("avatar", "")}><Trash2 size={14} /> 移除头像</button></div>{avatarUpload.isError && <small className="form-error">{avatarUpload.error.message}</small>}</div></div></section>}
          {tab === "prompt" && <section className="editor-section"><div className="section-title"><span className="section-icon icon-lilac"><Sparkles size={19} /></span><div><h2>角色提示词</h2><p>说明目标、职责边界、判断标准与必须交付的结构。</p></div></div><label className="prompt-editor"><span>Role Prompt</span><textarea rows={18} value={form.rolePrompt} onChange={(event) => update("rolePrompt", event.target.value)} placeholder="你是一位……\n\n你的职责是……\n\n不要……" /><small>{form.rolePrompt.length} 字</small></label></section>}
          {tab === "capabilities" && <section className="editor-section"><div className="section-title"><span className="section-icon icon-blue"><Blocks size={19} /></span><div><h2>分配能力</h2><p>只有开启的能力才能在员工执行任务时被调用。</p></div></div><div className="capability-picker">{capabilities.data?.map((capability) => { const selected = form.capabilityIds.includes(capability.id); return <button key={capability.id} className={selected ? "is-selected" : ""} onClick={() => update("capabilityIds", selected ? form.capabilityIds.filter((id) => id !== capability.id) : [...form.capabilityIds, capability.id])}><span><CircleDot size={17} /><div><strong>{capability.name}</strong><small>{capability.description}</small></div></span><i>{selected && <Check size={13} />}</i></button>; })}</div></section>}
          {tab === "model" && <section className="editor-section"><div className="section-title"><span className="section-icon icon-peach"><Settings2 size={19} /></span><div><h2>模型与渠道</h2><p>这项选择会随员工版本固化；不同员工可以使用不同渠道和模型。</p></div></div>{modelCatalog.isLoading ? <div className="loading-shimmer model-loading" /> : <><div className="model-channel-grid">{channels.map((channel) => <button type="button" className={form.modelProvider === channel.provider ? "is-selected" : ""} key={channel.provider} onClick={() => selectChannel(channel)}><span className="model-channel-icon">{channel.provider === "ollama" ? <Server size={19} /> : <Cpu size={19} />}</span><span><strong>{channel.name}</strong><small>{channel.endpoint || "尚未配置服务地址"}</small></span><i className={channel.online ? "is-online" : "is-offline"}>{channel.online ? <Wifi size={13} /> : <WifiOff size={13} />}{channel.online ? "已连接" : "未连接"}</i></button>)}</div><div className="model-browser"><div className="model-browser-heading"><div><span>SELECTED CHANNEL</span><h3>{selectedChannel?.name ?? "选择渠道"}</h3></div><small>{selectedChannel?.version ? `Ollama ${selectedChannel.version}` : selectedChannel?.configured ? "服务已配置" : "需要服务端配置"}</small></div><div className="model-option-list">{selectedChannel?.models.map((model) => <button type="button" disabled={!model.selectable} className={form.modelId === model.id ? "is-selected" : ""} key={model.id} onClick={() => setForm((current) => ({ ...current, modelId: model.id, modelPolicyKey: "" }))}><span><strong>{model.name}</strong><small>{model.selectable ? [model.parameterSize, model.quantization].filter(Boolean).join(" · ") || "可用于员工文本任务" : "嵌入或重排模型，不适合作为员工主模型"}</small></span><i>{form.modelId === model.id && <Check size={13} />}</i></button>)}</div>{selectedModel && <footer className="model-selection-summary"><span><CircleDot size={14} /> 当前员工将使用</span><strong>{selectedChannel?.name} / {selectedModel.name}</strong></footer>}</div></>}</section>}
          {tab === "io" && <section className="editor-section"><div className="section-title"><span className="section-icon"><FileJson size={19} /></span><div><h2>输入与输出</h2><p>为这个岗位约定清晰、可被下游消费的成果格式。</p></div></div><label className="prompt-editor"><span>默认输出要求</span><textarea rows={12} value={form.outputRequirements} onChange={(event) => update("outputRequirements", event.target.value)} /></label></section>}
          {tab === "versions" && <section className="editor-section"><div className="section-title"><span className="section-icon"><History size={19} /></span><div><h2>版本记录</h2><p>历史项目继续引用当时的员工配置快照。</p></div></div><div className="version-timeline"><article><span>v{employee.data?.version ?? 1}</span><div><strong>当前版本</strong><p>模型、能力、提示词与输出要求已快照。</p></div><i>当前</i></article></div></section>}
          {save.isError && <p className="form-error">{save.error.message}</p>}
        </main>
        <aside className="employee-preview"><p className="eyebrow">EMPLOYEE CARD</p><EmployeeAvatar name={form.name || "AI"} src={form.avatar} className="preview-avatar" /><h3>{form.name || "未命名员工"}</h3><span>{form.role || "选择一个清晰岗位"}</span><p>{form.description || "员工简介会帮助项目负责人快速判断该把什么工作交给这位同事。"}</p><footer><i className={form.status === "active" ? "dot-green" : ""} /> {form.status === "active" ? "在岗，可参与项目" : "尚未启用"}</footer></aside>
      </div>
    </div>
  );
}
