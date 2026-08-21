"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Plus, Search } from "lucide-react";
import { useState } from "react";
import { ProductPage } from "@/components/app-shell";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { api } from "@/lib/api";

export type Employee = {
  id: string; name: string; role: string; description: string; status: "draft" | "active" | "inactive" | "archived";
  avatar?: string | null; modelPolicyKey: string; modelProvider: string; modelId: string; modelChannelId?: string; imageModelProvider?: string; imageModelId?: string; imageModelChannelId?: string; modelPolicyName: string; defaultTask: string; category: "PM" | "策划" | "分析研究" | "设计创作" | "交付支持"; isProjectManager: boolean; capabilities: { key: string; name: string }[]; version: number; updatedAt: string;
};

export default function EmployeesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const employees = useQuery({ queryKey: ["employees"], queryFn: () => api<Employee[]>("/api/employees") });
  const duplicate = useMutation({
    mutationFn: (id: string) => api<Employee>(`/api/employees/${id}/duplicate`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["employees"] })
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
                <footer><span>v{employee.version} · {employee.modelProvider === "ollama" ? "本地" : employee.modelProvider} / {employee.modelId || policyLabel(employee.modelPolicyKey)}</span><button onClick={() => duplicate.mutate(employee.id)} disabled={duplicate.isPending}><Copy size={14} /> 复制</button></footer>
              </article>
            ))}
            <Link href="/employees/new" className="hire-card"><span><Plus size={22} /></span><strong>招聘新员工</strong><p>用角色、能力和模型策略定义一位新同事。</p></Link>
          </div>
        )}
      </div>
    </ProductPage>
  );
}

function policyLabel(key: string) {
  return ({ manager_frontier: "PM 前沿", planner_frontier: "策划前沿", research_standard: "研究标准", utility_fast: "快速工具", image_default: "图像默认" } as Record<string, string>)[key] ?? key;
}
