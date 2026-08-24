"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, LoaderCircle, Paperclip, Play, Plus, Search, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProductPage } from "@/components/app-shell";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { api } from "@/lib/api";
import { DOCUMENT_ACCEPT, documentParseStatus, parseDocument } from "@/lib/document-parsing-client";

export type Employee = {
  id: string; name: string; role: string; description: string; status: "draft" | "active" | "inactive" | "archived";
  avatar?: string | null; modelPolicyKey: string; modelProvider: string; modelId: string; modelChannelId?: string; imageModelProvider?: string; imageModelId?: string; imageModelChannelId?: string; modelPolicyName: string; defaultTask: string; category: "PM" | "策划" | "分析研究" | "设计创作" | "交付支持"; isProjectManager: boolean; capabilities: { key: string; name: string }[]; version: number; updatedAt: string;
};

export default function EmployeesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [soloEmployee, setSoloEmployee] = useState<Employee | null>(null);
  const [soloInstruction, setSoloInstruction] = useState("");
  const [soloCapabilities, setSoloCapabilities] = useState<string[]>([]);
  const [soloFile, setSoloFile] = useState<File | null>(null);
  const [soloNotice, setSoloNotice] = useState("");
  const employees = useQuery({ queryKey: ["employees"], queryFn: () => api<Employee[]>("/api/employees") });
  const duplicate = useMutation({
    mutationFn: (id: string) => api<Employee>(`/api/employees/${id}/duplicate`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["employees"] })
  });
  const soloRun = useMutation({
    mutationFn: async () => {
      if (!soloEmployee) throw new Error("请选择一位员工");
      let parseJobId: string | undefined;
      if (soloFile) {
        const job = await parseDocument(soloFile, (state) => setSoloNotice(`${soloFile.name} · ${documentParseStatus(state)}`));
        parseJobId = job.id;
      }
      setSoloNotice("正在创建单员工工作空间…");
      return api<{ workspaceUrl: string }>(`/api/employees/${soloEmployee.id}/solo-runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instruction: soloInstruction, capabilityKeys: soloCapabilities, parseJobId })
      });
    },
    onSuccess: ({ workspaceUrl }) => router.push(workspaceUrl),
    onError: (error) => setSoloNotice(error.message)
  });
  const directory = employees.data?.filter((item) => item.status !== "archived") ?? [];
  const filtered = directory.filter((item) => `${item.name}${item.role}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <ProductPage>
      <div className="page-wrap">
        <header className="page-heading">
          <div><p className="eyebrow">AI EMPLOYEE DIRECTORY</p><h1>AI 员工中心</h1><p>招聘、配置并迭代每一位数字同事。</p></div>
          <Link className="button button-primary" href="/employees/new"><Plus size={17} /> 招聘 AI 员工</Link>
        </header>
        <div className="employee-toolbar surface">
          <label className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索员工或岗位" /></label>
          <div className="employee-summary"><span><i className="dot-green" /> {directory.filter((item) => item.status === "active").length} 位在岗</span><span>{directory.length} 位员工</span></div>
        </div>
        {employees.isLoading && <div className="loading-shimmer" />}
        {employees.isError && <div className="surface empty-state"><div><h3>员工列表加载失败</h3><p>{employees.error.message}</p></div></div>}
        {!employees.isLoading && !employees.isError && (
          <div className="employee-grid">
            {filtered.map((employee, index) => (
              <article className="employee-card surface" key={employee.id}>
                <div className="employee-card-top">
                  <Link className="employee-avatar-link" href={`/employees/${employee.id}`}><EmployeeAvatar name={employee.name} src={employee.avatar} className={`employee-avatar avatar-tone-${index % 5}`} /></Link>
                  <span className={`employee-status status-${employee.status}`}><i /> {employee.status === "active" ? "在岗" : employee.status === "draft" ? "草稿" : employee.status === "inactive" ? "已停用" : "已归档"}</span>
                </div>
                <Link href={`/employees/${employee.id}`}><h2>{employee.name}</h2><p className="employee-role">{employee.role}</p></Link>
                <p className="employee-description">{employee.description}</p>
                <span className="employee-card-default-task">默认工作 · {employee.defaultTask}</span>
                <div className="capability-chips">{employee.capabilities.slice(0, 3).map((capability) => <span key={capability.key}>{capability.name}</span>)}{employee.capabilities.length > 3 && <span>+{employee.capabilities.length - 3}</span>}</div>
                <footer>
                  <span>v{employee.version} · {employee.modelProvider === "ollama" ? "本地" : employee.modelProvider} / {employee.modelId || policyLabel(employee.modelPolicyKey)}</span>
                  <div>
                    <button type="button" className="employee-solo-trigger" disabled={employee.status !== "active"} onClick={() => openSoloRun(employee)}><Play size={13} /> 单独执行</button>
                    <button type="button" onClick={() => duplicate.mutate(employee.id)} disabled={duplicate.isPending}><Copy size={13} /> 复制</button>
                  </div>
                </footer>
              </article>
            ))}
            <Link href="/employees/new" className="hire-card"><span><Plus size={22} /></span><strong>招聘新员工</strong><p>用角色、能力和模型策略定义一位新同事。</p></Link>
          </div>
        )}
      </div>
      {soloEmployee && (
        <div className="employee-solo-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !soloRun.isPending) closeSoloRun(); }}>
          <section className="employee-solo-dialog" role="dialog" aria-modal="true" aria-labelledby="employee-solo-title">
            <header>
              <div className="employee-solo-person">
                <EmployeeAvatar name={soloEmployee.name} src={soloEmployee.avatar} className="employee-avatar avatar-tone-2" />
                <div><p>SOLO EMPLOYEE RUN</p><h2 id="employee-solo-title">把一项工作交给 {soloEmployee.name}</h2><span>{soloEmployee.role} · {soloEmployee.modelProvider} / {soloEmployee.modelId || policyLabel(soloEmployee.modelPolicyKey)}</span></div>
              </div>
              <button type="button" aria-label="关闭" disabled={soloRun.isPending} onClick={closeSoloRun}><X size={18} /></button>
            </header>
            <div className="employee-solo-flow"><span><Sparkles size={15} /> {soloEmployee.name}</span><i /><span><Check size={15} /> 交付结果</span></div>
            <label className="employee-solo-prompt">
              <span>告诉员工要完成什么</span>
              <textarea autoFocus rows={6} value={soloInstruction} onChange={(event) => setSoloInstruction(event.target.value)} placeholder={`例如：${soloEmployee.defaultTask}。请说明目标、输入资料、期望格式和判断标准。`} />
            </label>
            <div className="employee-solo-capability-field">
              <div><strong>本次调用的能力</strong><span>只调用你选中的能力，便于逐项测试</span></div>
              <div className="employee-solo-capabilities">
                {soloEmployee.capabilities.map((capability) => {
                  const selected = soloCapabilities.includes(capability.key);
                  return <button type="button" className={selected ? "is-selected" : ""} aria-pressed={selected} onClick={() => setSoloCapabilities((current) => selected ? current.filter((key) => key !== capability.key) : [...current, capability.key])} key={capability.key}>{selected && <Check size={11} />}{capability.name}</button>;
                })}
                {!soloEmployee.capabilities.length && <span className="employee-solo-no-capability">不调用额外能力，仅使用员工绑定模型</span>}
              </div>
            </div>
            <div className="employee-solo-attachment">
              <label><Paperclip size={15} /><span>{soloFile ? soloFile.name : "附加项目文件（可选）"}</span><input type="file" accept={DOCUMENT_ACCEPT} onChange={(event) => setSoloFile(event.target.files?.[0] ?? null)} /></label>
              {soloFile && <button type="button" onClick={() => setSoloFile(null)}>移除</button>}
            </div>
            <footer>
              <p>{soloNotice || "系统会自动创建“员工任务 → 交付结果”的轻量工作流，并保存真实执行记录。"}</p>
              <button type="button" className="button button-primary" disabled={soloInstruction.trim().length < 4 || soloRun.isPending} onClick={() => soloRun.mutate()}>{soloRun.isPending ? <LoaderCircle className="spin" size={16} /> : <Play size={16} />} 创建并开始执行</button>
            </footer>
          </section>
        </div>
      )}
    </ProductPage>
  );

  function openSoloRun(employee: Employee) {
    setSoloEmployee(employee);
    setSoloInstruction("");
    setSoloCapabilities(recommendedCapabilities(employee));
    setSoloFile(null);
    setSoloNotice("");
  }

  function closeSoloRun() {
    setSoloEmployee(null);
    setSoloInstruction("");
    setSoloCapabilities([]);
    setSoloFile(null);
    setSoloNotice("");
  }
}

function recommendedCapabilities(employee: Employee) {
  const keys = employee.capabilities.map((item) => item.key);
  const role = `${employee.role} ${employee.defaultTask}`;
  const preference = /设计|视觉|图片|图像/.test(role)
    ? ["gpt_image_generation", "image_generation", "gpt_structured_output", "structured_output"]
    : ["gpt_structured_output", "structured_output", "gpt_web_search", "web_search"];
  const selected = preference.find((key) => keys.includes(key));
  return selected ? [selected] : [];
}

function policyLabel(key: string) {
  return ({ manager_frontier: "PM 前沿", planner_frontier: "策划前沿", research_standard: "研究标准", utility_fast: "快速工具", image_default: "图像默认" } as Record<string, string>)[key] ?? key;
}
