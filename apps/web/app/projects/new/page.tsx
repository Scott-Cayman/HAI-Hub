"use client";

import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, FileText, LoaderCircle, Paperclip, Sparkles, UploadCloud, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ProductPage } from "@/components/app-shell";
import { api } from "@/lib/api";

type CreatedProject = { id: string; workflowId: string };

export default function NewProjectPage() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(true);
  const create = useMutation({
    mutationFn: async () => {
      const data = new FormData();
      data.set("name", name.trim());
      data.set("brief", brief.trim());
      if (file) data.set("file", file);
      return api<CreatedProject>("/api/projects", { method: "POST", body: data });
    },
    onSuccess: (project) => router.push(`/projects/${project.id}/workflow`)
  });
  const valid = name.trim().length >= 2 && (brief.trim().length >= 20 || !!file) && consent;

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
            <span className="soft-kicker"><Sparkles size={15} /> Manager 正在等你的 Brief</span>
            <h1>先把你脑海里的项目，<br /><em>交给我们理解</em></h1>
            <p>不需要写成正式提案。说清楚背景、目标、受众和想要的成果，Manager 会把它翻译成团队与工作计划。</p>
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
              <div className="label-row"><label htmlFor="project-brief">把需求说给 Manager</label><span>支持自然语言</span></div>
              <textarea id="project-brief" value={brief} onChange={(event) => setBrief(event.target.value)} placeholder="我买了 3 个机器人，在它们正式进行话剧表演之前，希望先做一张用于前期展示的视觉图片。画面要有真实舞台感、年轻、有戏剧性，但不要太冰冷……" rows={9} />
              <small>{brief.length} 字 · 建议 50 字以上</small>
            </div>
            <div className="form-section">
              <div className="label-row"><label>补充资料</label><span>PDF · 最大 10MB</span></div>
              <input ref={fileInput} type="file" hidden accept="application/pdf,.pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
              {file ? (
                <div className="attached-file"><span><FileText size={19} /></span><div><strong>{file.name}</strong><small>{(file.size / 1024 / 1024).toFixed(1)} MB</small></div><button type="button" onClick={() => setFile(null)} aria-label="移除附件"><X size={16} /></button></div>
              ) : (
                <button className="upload-zone" type="button" onClick={() => fileInput.current?.click()}><UploadCloud size={23} /><span><strong>上传 PDF</strong><small>客户资料、访谈或现有方案都可以</small></span><Paperclip size={16} /></button>
              )}
            </div>
            <label className="consent-row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>允许 Manager 基于以上内容生成项目理解和推荐工作流。</span></label>
            {create.isError && <p className="form-error">{create.error.message}</p>}
            <button className="button button-primary submit-brief" type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? <><LoaderCircle size={17} className="spin" /> Manager 正在理解项目…</> : <>生成项目工作流 <ArrowRight size={17} /></>}
            </button>
          </form>
        </main>
      </div>
    </ProductPage>
  );
}
