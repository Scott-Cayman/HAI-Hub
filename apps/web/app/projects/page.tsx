"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, FolderKanban, Plus, Sparkles } from "lucide-react";
import { ProductPage } from "@/components/app-shell";
import { api, formatDate } from "@/lib/api";
import { projectEntryHref } from "@/lib/run-navigation";

type ProjectSummary = {
  id: string;
  name: string;
  status: string;
  brief: string;
  updatedAt: string;
  currentRunId?: string | null;
  currentRunStatus?: string | null;
  progress?: number;
};

export default function ProjectsPage() {
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectSummary[]>("/api/projects") });
  return (
    <ProductPage>
      <div className="page-wrap">
        <header className="page-heading">
          <div><p className="eyebrow">PROJECT ROOMS</p><h1>项目空间</h1><p>每个项目都有自己的团队、工作流与成果轨迹。</p></div>
          <Link className="button button-primary" href="/projects/new"><Plus size={17} /> 新建项目</Link>
        </header>
        {projects.isLoading && <div className="loading-shimmer" />}
        {projects.isError && <div className="surface empty-state"><div><h3>项目暂时加载失败</h3><p>{projects.error.message}</p><button className="button button-ghost" onClick={() => projects.refetch()}>重新加载</button></div></div>}
        {projects.data?.length === 0 && (
          <div className="surface empty-state"><div><span className="empty-icon"><FolderKanban size={26} /></span><h3>还没有项目</h3><p>给 PM 一份 Brief，组建你的第一支 AI 项目团队。</p><Link className="button button-primary" href="/projects/new">开始第一个项目</Link></div></div>
        )}
        {!!projects.data?.length && (
          <div className="project-grid">
            {projects.data.map((project, index) => (
              <Link href={projectEntryHref(project.id, project.currentRunId)} className="project-card surface" key={project.id}>
                <div className="project-card-top">
                  <span className={`project-symbol symbol-${index % 4}`}><Sparkles size={18} /></span>
                  <span className={`run-badge status-${project.currentRunStatus ?? project.status}`}><i /> {statusLabel(project.currentRunStatus ?? project.status)}</span>
                </div>
                <h2>{project.name}</h2>
                <p>{project.brief}</p>
                <div className="project-progress"><span style={{ width: `${project.progress ?? 12}%` }} /></div>
                <footer><span>{formatDate(project.updatedAt)} 更新</span><strong>进入项目 <ArrowUpRight size={15} /></strong></footer>
              </Link>
            ))}
          </div>
        )}
      </div>
    </ProductPage>
  );
}

function statusLabel(status: string) {
  return ({ draft: "待配置", active: "进行中", queued: "已排队", running: "执行中", pausing: "正在保存", paused: "已暂停", waiting_human: "等你确认", completed: "已完成", failed: "需处理", canceled: "已停止" } as Record<string, string>)[status] ?? "待配置";
}
