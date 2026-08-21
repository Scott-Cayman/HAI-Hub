"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, CircleCheck, FileText, LoaderCircle, Paperclip, Sparkles, UploadCloud, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { ProductPage } from "@/components/app-shell";
import { EmployeeAvatar } from "@/components/employee-avatar";
import { api } from "@/lib/api";
import { DOCUMENT_ACCEPT, documentParseStatus, parseDocument, type DocumentParseJobView } from "@/lib/document-parsing-client";

type CreatedProject = { id: string; workflowId: string };
type ProjectManagerOption = { id: string; name: string; role: string; description: string; avatar?: string | null; defaultTask: string; isProjectManager: boolean; status: string };

export default function NewProjectPage() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [parseJob, setParseJob] = useState<DocumentParseJobView | null>(null);
  const [parseError, setParseError] = useState("");
  const parseGeneration = useRef(0);
  const [consent, setConsent] = useState(true);
  const [selectedPmId, setSelectedPmId] = useState("");
  const employees = useQuery({ queryKey: ["employees", "project-managers"], queryFn: () => api<ProjectManagerOption[]>("/api/employees") });
  const projectManagers = useMemo(() => employees.data?.filter((employee) => employee.isProjectManager && employee.status === "active") ?? [], [employees.data]);
  const effectivePmId = selectedPmId || projectManagers[0]?.id || "";
  const create = useMutation({
    mutationFn: async () => {
      const data = new FormData();
      data.set("name", name.trim());
      data.set("brief", brief.trim());
      data.set("pmEmployeeId", effectivePmId);
      if (parseJob?.status === "completed") data.set("parseJobId", parseJob.id);
      return api<CreatedProject>("/api/projects", { method: "POST", body: data });
    },
    onSuccess: (project) => router.push(`/projects/${project.id}/workflow`)
  });
  const parsePending = !!file && parseJob?.status !== "completed" && !parseError;
  const valid = name.trim().length >= 2 && (brief.trim().length >= 20 || parseJob?.status === "completed") && !parsePending && !parseError && consent && !!effectivePmId;

  const selectFile = async (selected: File | null) => {
    const generation = ++parseGeneration.current;
    setFile(selected);
    setParseJob(null);
    setParseError("");
    if (!selected) return;
    try {
      const completed = await parseDocument(selected, (job) => { if (generation === parseGeneration.current) setParseJob(job); });
      if (generation === parseGeneration.current) setParseJob(completed);
    } catch (error) {
      if (generation === parseGeneration.current) setParseError(error instanceof Error ? error.message : "文档解析失败");
    }
  };

  return (
    <ProductPage>
      <div className="brief-page">
        <header className="brief-topbar">
          <Link href="/projects" className="back-link"><ArrowLeft size={16} /> 返回项目</Link>
          <div className="brief-steps"><span className="is-current"><i>1</i> 提交 Brief</span><b /><span><i>2</i> 调整工作流</span><b /><span><i>3</i> 开始执行</span></div>
          <span className="autosave-label">内容仅用于本项目</span>
        </header>
        <main className="brief-stage">
          <section className="brief-copy">
            <span className="soft-kicker"><Sparkles size={15} /> PM 正在等你的 Brief</span>
            <h1>先把你脑海里的项目，<br /><em>交给我们理解</em></h1>
            <p>不需要写成正式提案。说清楚背景、目标、受众和想要的成果，PM 会把它翻译成项目组与工作计划。</p>
            <div className="brief-tips">
              <p><Check size={15} /><span><strong>项目背景</strong> 为什么现在要做？</span></p>
              <p><Check size={15} /><span><strong>目标与受众</strong> 希望影响谁、达成什么？</span></p>
              <p><Check size={15} /><span><strong>交付与限制</strong> 时间、预算、形式或风格。</span></p>
            </div>
          </section>

          <form className="brief-form surface" onSubmit={(event) => { event.preventDefault(); if (valid) create.mutate(); }}>
            <div className="form-section">
              <label htmlFor="project-name">给项目起个名字</label>
              <input id="project-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：机器人话剧预热视觉" maxLength={80} />
              <small>{name.length}/80</small>
            </div>
            <div className="form-section">
              <div className="label-row"><label htmlFor="project-brief">把需求说给 PM</label><span>支持自然语言</span></div>
              <textarea id="project-brief" value={brief} onChange={(event) => setBrief(event.target.value)} placeholder="我买了 3 个机器人，在它们正式进行话剧表演之前，希望先做一张用于前期展示的视觉图片。画面要有真实舞台感、年轻、有戏剧性，但不要太冰冷……" rows={9} />
              <small>{brief.length} 字 · 建议 50 字以上</small>
            </div>
            <div className="form-section pm-selection-section">
              <div className="label-row"><label>选择本次项目 PM</label><span>项目创建后仍可在画布顶部替换</span></div>
              <div className="pm-selection-grid">
                {employees.isLoading && <div className="pm-selection-loading"><LoaderCircle className="spin" size={18} /> 正在准备 PM 团队…</div>}
                {projectManagers.map((pm, index) => <button type="button" className={effectivePmId === pm.id ? "is-selected" : ""} key={pm.id} onClick={() => setSelectedPmId(pm.id)}>
                  <EmployeeAvatar name={pm.name} src={pm.avatar} className={`pm-selection-avatar avatar-tone-${index % 5}`} />
                  <span><strong>{pm.name}</strong><small>{pm.role.replace(/^Project Manager\s*·?\s*/, "")}</small><p>{pm.description}</p></span>
                  <i>{effectivePmId === pm.id && <CircleCheck size={17} />}</i>
                </button>)}
              </div>
              {employees.isError && <small className="form-error">PM 列表加载失败：{employees.error.message}</small>}
            </div>
            <div className="form-section">
              <div className="label-row"><label>补充资料</label><span>PDF / Word / PPT / Excel / 图片 / 文本 · 最大 200MB</span></div>
              <input ref={fileInput} type="file" hidden accept={DOCUMENT_ACCEPT} onChange={(event) => { void selectFile(event.target.files?.[0] ?? null); event.currentTarget.value = ""; }} />
              {file ? (
                <div className={`attached-file document-parse-file is-${parseError ? "failed" : parseJob?.status ?? "uploading"}`}><span>{parsePending ? <LoaderCircle className="spin" size={19} /> : parseJob?.status === "completed" ? <CircleCheck size={19} /> : <FileText size={19} />}</span><div><strong>{file.name}</strong><small>{parseError || `${(file.size / 1024 / 1024).toFixed(1)} MB · ${documentParseStatus(parseJob)}`}</small></div><button type="button" onClick={() => { void selectFile(null); }} aria-label="移除附件"><X size={16} /></button></div>
              ) : (
                <button className="upload-zone" type="button" onClick={() => fileInput.current?.click()}><UploadCloud size={23} /><span><strong>上传并精确解析文件</strong><small>支持复杂版式、扫描件、表格、公式及 Office 文档</small></span><Paperclip size={16} /></button>
              )}
              <p className="document-parse-note">需要 AI 阅读的资料会先经过统一解析，原文件与解析后的 Markdown 均会安全保留；头像等非文档上传不会发送解析。</p>
            </div>
            <label className="consent-row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>允许 PM 基于以上内容生成项目理解和推荐工作流。</span></label>
            {create.isError && <p className="form-error">{create.error.message}</p>}
            <button className="button button-primary submit-brief" type="submit" disabled={!valid || create.isPending}>
              {parsePending ? <><LoaderCircle size={17} className="spin" /> 正在解析补充资料…</> : create.isPending ? <><LoaderCircle size={17} className="spin" /> PM 正在组建项目…</> : <>生成项目工作流 <ArrowRight size={17} /></>}
            </button>
          </form>
        </main>
      </div>
    </ProductPage>
  );
}
