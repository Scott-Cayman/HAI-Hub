"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  PackageCheck,
  Sparkles,
  Target,
  Users,
  X
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Artifact } from "@/lib/types";
import { sanitizeArtifactContentForPresentation } from "@agenthub/shared";

type Preview = {
  kind: "image" | "pdf" | "word" | "spreadsheet" | "presentation" | "text" | "json" | "structured" | "large" | "unsupported";
  contentUrl?: string | null;
  downloadUrl?: string;
  previewUrl?: string;
  mimeType?: string;
  size: number;
  text?: string;
  html?: string;
  content?: Record<string, unknown>;
  message?: string;
  truncated?: boolean;
  sheets?: Array<{ name: string; rows: Array<Array<string | number | boolean | null>>; totalRows: number; truncated: boolean }>;
};

export function ArtifactPreviewModal({ artifact, onClose }: { artifact: Artifact | null; onClose: () => void }) {
  const preview = useQuery({
    queryKey: ["artifact-preview", artifact?.id],
    queryFn: () => api<Preview>(`/api/artifacts/${artifact!.id}/preview`),
    enabled: !!artifact
  });
  const [sheet, setSheet] = useState(0);

  useEffect(() => {
    if (!artifact) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [artifact, onClose]);

  if (!artifact) return null;
  const data = preview.data;
  return (
    <div className="artifact-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="artifact-modal" role="dialog" aria-modal="true" aria-labelledby="artifact-preview-title">
        <header>
          <span>{data?.kind === "image" ? <ImageIcon size={19} /> : <FileText size={19} />}</span>
          <div><p>PROJECT ARTIFACT</p><h2 id="artifact-preview-title">{artifact.title}</h2></div>
          {data?.downloadUrl && <a href={data.downloadUrl}><Download size={15} /> 下载原文件</a>}
          <button type="button" onClick={onClose} aria-label="关闭预览"><X size={19} /></button>
        </header>
        <div className="artifact-modal-meta"><span>{artifactLabel(artifact.artifactType)}</span><i /> <span>V{artifact.version}</span>{data && <><i /><span>{formatBytes(data.size)}</span></>}</div>
        <div className="artifact-modal-body">
          {preview.isLoading && <div className="artifact-preview-state"><LoaderCircle className="spin" /><strong>正在整理可视化内容…</strong><p>平台正在把原始结果转换成便于阅读的业务视图。</p></div>}
          {preview.isError && <div className="artifact-preview-state is-error"><FileArchive /><strong>预览生成失败</strong><p>{preview.error.message}</p></div>}
          {data && <ArtifactPreview key={artifact.id} artifact={artifact} data={data} sheet={sheet} setSheet={setSheet} />}
        </div>
      </section>
    </div>
  );
}

function ArtifactPreview({ artifact, data, sheet, setSheet }: { artifact: Artifact; data: Preview; sheet: number; setSheet: (value: number) => void }) {
  if (data.kind === "image") return <div className="artifact-image-view"><img src={data.previewUrl} alt="成果预览" /><small>已为在线预览压缩，下载仍为原始文件。</small></div>;
  if (data.kind === "pdf") return <iframe className="artifact-pdf-view" title="PDF 预览" src={`${data.contentUrl}#toolbar=1&navpanes=0&view=FitH`} />;
  if (data.kind === "word") {
    const srcDoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{max-width:820px;margin:42px auto;padding:0 48px;color:#263044;font:15px/1.75 system-ui,sans-serif}img{max-width:100%}table{border-collapse:collapse;width:100%}td,th{border:1px solid #dfe3ea;padding:6px}h1,h2,h3{line-height:1.3}</style>${data.html ?? ""}`;
    return <iframe className="artifact-word-view" sandbox="" title="Word 预览" srcDoc={srcDoc} />;
  }
  if (data.kind === "spreadsheet") {
    const activeIndex = Math.min(sheet, Math.max(0, (data.sheets?.length ?? 1) - 1));
    const active = data.sheets?.[activeIndex];
    return <div className="artifact-sheet-view"><nav>{data.sheets?.map((item, index) => <button type="button" className={index === sheet ? "is-active" : ""} key={item.name} onClick={() => setSheet(index)}>{item.name}</button>)}</nav>{active ? <div className="artifact-sheet-scroll"><table><tbody>{active.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{String(cell ?? "")}</td>)}</tr>)}</tbody></table>{active.truncated && <p>当前显示前 200 行 / 40 列，共检测到 {active.totalRows} 行；下载原文件可查看全部内容。</p>}</div> : <div className="artifact-preview-state"><strong>工作簿没有可显示的数据</strong></div>}</div>;
  }
  if (data.kind === "presentation") return <div><BusinessDocument artifactType={artifact.artifactType} content={data.content ?? artifact.content ?? {}} /><div className="artifact-preview-state"><PackageCheck /><strong>PPTX 已完成组装</strong><p>{data.message}</p>{data.downloadUrl && <a href={data.downloadUrl}><Download size={15} /> 下载 PPTX 原文件</a>}</div></div>;
  if (data.kind === "structured") return <BusinessDocument artifactType={artifact.artifactType} content={data.content ?? artifact.content ?? {}} />;
  if (data.kind === "json") {
    const parsed = parseJson(data.text ?? "");
    return parsed ? <BusinessDocument artifactType={artifact.artifactType} content={parsed} /> : <PlainDocument text={data.text ?? ""} />;
  }
  if (data.kind === "text") return looksLikeMarkdown(data.text ?? "") ? <MarkdownDocument text={data.text ?? ""} /> : <PlainDocument text={data.text ?? ""} />;
  return <div className="artifact-preview-state"><FileArchive /><strong>{data.kind === "large" ? "超大文件已保留原件" : "暂不支持此格式的在线解析"}</strong><p>{data.message}</p>{data.downloadUrl && <a href={data.downloadUrl}><Download size={15} /> 下载原文件</a>}</div>;
}

function BusinessDocument({ artifactType, content }: { artifactType: string; content: Record<string, unknown> }) {
  const presentationContent = sanitizeArtifactContentForPresentation(content, artifactType);
  if (isRecord(presentationContent.projectUnderstanding) && Array.isArray(presentationContent.tasks)) return <TaskPlanDocument content={presentationContent} />;
  const cleaned = visibleEntries(presentationContent);
  const summary = firstText(presentationContent, ["summary", "background", "description", "objective", "decisionNeeded"]);
  const metrics = documentMetrics(presentationContent);
  return (
    <div className="artifact-business-view">
      <div className="artifact-business-hero">
        <span><Sparkles size={20} /></span>
        <div><small>{artifactLabel(artifactType)}</small><h3>{businessTitle(artifactType)}</h3><p>{summary || "本阶段成果已经整理为可阅读的业务视图。"}</p></div>
        {metrics.length > 0 && <div className="artifact-business-metrics">{metrics.map((metric) => <div key={metric.label}><b>{metric.value}</b><small>{metric.label}</small></div>)}</div>}
      </div>
      <div className="artifact-business-grid">
        {cleaned.map(([key, value], index) => <BusinessSection key={key} name={labelFor(key)} value={value} index={index} />)}
      </div>
    </div>
  );
}

function TaskPlanDocument({ content }: { content: Record<string, unknown> }) {
  const understanding = isRecord(content.projectUnderstanding) ? content.projectUnderstanding : {};
  const projectTask = isRecord(content.projectTask) ? content.projectTask : {};
  const tasks = Array.isArray(content.tasks) ? content.tasks.filter(isRecord) : [];
  const objectives = stringList(understanding.objectives);
  const audiences = stringList(understanding.targetAudience);
  const deliverables = stringList(understanding.deliverables);
  const constraints = stringList(understanding.constraints);
  const requirements = stringList(content.specialRequirements);
  return (
    <div className="artifact-business-view artifact-task-plan">
      <div className="artifact-business-hero">
        <span><ClipboardCheck size={20} /></span>
        <div><small>PM PROJECT PLAN</small><h3>{asText(projectTask.title) || "项目任务计划"}</h3><p>{asText(projectTask.objective) || asText(understanding.background) || "PM 已完成项目理解并拆解执行任务。"}</p></div>
        <b>{tasks.length}<small>项任务</small></b>
      </div>
      <div className="artifact-plan-overview">
        <article><span><Target size={17} /></span><div><strong>项目目标</strong><p>{objectives.join("；") || asText(understanding.background)}</p></div></article>
        <article><span><Users size={17} /></span><div><strong>目标受众</strong><p>{audiences.join("、") || "等待补充"}</p></div></article>
        <article><span><PackageCheck size={17} /></span><div><strong>交付范围</strong><p>{deliverables.join("、") || "等待补充"}</p></div></article>
      </div>
      {(constraints.length > 0 || requirements.length > 0) && <div className="artifact-plan-guards">
        <AlertTriangle size={16} /><div><strong>执行边界与特殊要求</strong><p>{[...constraints, ...requirements].join("；")}</p></div>
      </div>}
      <section className="artifact-plan-timeline">
        <header><span><ListChecks size={16} /></span><div><strong>任务执行路径</strong><small>按依赖顺序递交，每一项都需通过 PM 或人工验收</small></div></header>
        <div>
          {tasks.map((task, index) => {
            const criteria = stringList(task.acceptanceCriteria);
            return <article key={`${asText(task.nodeId)}-${index}`}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <div><header><strong>{asText(task.title) || `任务 ${index + 1}`}</strong><i>{asText(task.assignee) || "待指派"}</i></header><p>{asText(task.objective)}</p>{criteria.length > 0 && <ul>{criteria.map((item) => <li key={item}><Check size={11} />{item}</li>)}</ul>}</div>
            </article>;
          })}
        </div>
      </section>
    </div>
  );
}

function BusinessSection({ name, value, index }: { name: string; value: unknown; index: number }) {
  if (value === null || value === undefined || value === "") return null;
  const icon = [Target, Lightbulb, Users, PackageCheck, CheckCircle2][index % 5]!;
  const Icon = icon;
  if (Array.isArray(value) && value.every(isRecord)) {
    return <section className="artifact-business-section is-wide"><header><span><Icon size={16} /></span><h4>{name}</h4></header>{value.length >= 3 ? <StructuredTable rows={value} /> : <div className="artifact-business-cards">{value.map((item, itemIndex) => <article key={itemIndex}>{visibleEntries(item).map(([key, child]) => <div key={key}><strong>{labelFor(key)}</strong><Value value={child} name={key} /></div>)}</article>)}</div>}</section>;
  }
  const wide = Array.isArray(value) && value.length > 4 || typeof value === "string" && value.length > 280;
  return <section className={`artifact-business-section ${wide ? "is-wide is-reading" : ""}`}><header><span><Icon size={16} /></span><h4>{name}</h4></header><Value value={value} name={name} /></section>;
}

function StructuredTable({ rows }: { rows: Record<string, unknown>[] }) {
  const columns = [...new Set(rows.flatMap((row) => visibleEntries(row).map(([key]) => key)))];
  return <div className="artifact-structured-table"><table><thead><tr>{columns.map((column) => <th key={column}>{labelFor(column)}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}><Value value={row[column]} name={column} /></td>)}</tr>)}</tbody></table></div>;
}

function Value({ value, name = "" }: { value: unknown; name?: string }): ReactNode {
  if (typeof value === "string") return looksLikeMarkdown(value) ? <MarkdownDocument text={value} embedded /> : <p>{value}</p>;
  if (typeof value === "number" || typeof value === "boolean") return <p>{value === true ? "是" : value === false ? "否" : String(value)}</p>;
  if (Array.isArray(value) && value.every(isRecord)) return <StructuredTable rows={value} />;
  if (Array.isArray(value) && /(流程|路径|步骤|阶段|旅程|timeline|workflow)/i.test(name)) return <div className="artifact-process-flow">{value.map((item, index) => <article key={index}><span>{index + 1}</span><div><strong>{asText(item)}</strong></div></article>)}</div>;
  if (Array.isArray(value)) return <ul>{value.map((item, index) => <li key={index}>{isRecord(item) ? <div>{visibleEntries(item).map(([key, child]) => <span key={key}><b>{labelFor(key)}</b>{asText(child)}</span>)}</div> : <><Check size={11} />{asText(item)}</>}</li>)}</ul>;
  if (isRecord(value)) return <dl>{visibleEntries(value).map(([key, child]) => <div key={key}><dt>{labelFor(key)}</dt><dd>{asText(child)}</dd></div>)}</dl>;
  return <p>{asText(value)}</p>;
}

function MarkdownDocument({ text, embedded = false }: { text: string; embedded?: boolean }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { blocks.push(<ul key={`list-${blocks.length}`}>{list.map((item, index) => <li key={index}><Check size={11} />{inlineText(item)}</li>)}</ul>); list = []; } };
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]!;
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith("```")) {
      flush();
      const language = line.slice(3).trim().toLowerCase();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index]!.trim().startsWith("```")) { code.push(lines[index]!); index += 1; }
      blocks.push(language === "mermaid" || language === "flow" ? <FlowDiagram key={`flow-${index}`} source={code.join("\n")} /> : <pre key={`code-${index}`}><code>{code.join("\n")}</code></pre>);
      continue;
    }
    if (line.includes("|") && index + 1 < lines.length && isMarkdownTableDivider(lines[index + 1]!)) {
      flush();
      const headers = parseMarkdownTableRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && lines[index]!.includes("|") && lines[index]!.trim()) { rows.push(parseMarkdownTableRow(lines[index]!)); index += 1; }
      index -= 1;
      blocks.push(<div className="artifact-markdown-table" key={`table-${index}`}><table><thead><tr>{headers.map((cell, cellIndex) => <th key={cellIndex}>{inlineText(cell)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{headers.map((_, cellIndex) => <td key={cellIndex}>{inlineText(row[cellIndex] ?? "")}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const listMatch = line.match(/^(?:[-*+] |\d+[.)] )(.*)$/);
    if (listMatch) { list.push(listMatch[1]!); continue; }
    flush();
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) { const Tag = `h${Math.min(heading[1]!.length + 2, 5)}` as "h3" | "h4" | "h5"; blocks.push(<Tag key={index}>{inlineText(heading[2]!)}</Tag>); continue; }
    if (line.startsWith("> ")) { blocks.push(<blockquote key={index}>{inlineText(line.slice(2))}</blockquote>); continue; }
    if (/^[-*_]{3,}$/.test(line)) { blocks.push(<hr key={index}/>); continue; }
    if ((line.match(/-->|→|⇒/g)?.length ?? 0) >= 2) { blocks.push(<FlowDiagram key={`inline-flow-${index}`} source={line} />); continue; }
    blocks.push(<p key={index}>{inlineText(line)}</p>);
  }
  flush();
  return <div className={embedded ? "artifact-markdown is-embedded" : "artifact-markdown"}>{blocks}</div>;
}

function FlowDiagram({ source }: { source: string }) {
  const definitions = new Map<string, string>();
  for (const match of source.matchAll(/([\w-]+)\s*[\[(]{1,2}["']?([^\]\)"]+)["']?[\])]{1,2}/g)) definitions.set(match[1]!, match[2]!.trim());
  const tokens = source.replace(/^\s*(?:flowchart|graph)\s+(?:LR|RL|TD|TB|BT)\s*/im, "").split(/\s*(?:-->|===?>|→|⇒)\s*|\n+/).map((value) => value.trim()).filter(Boolean).map((value) => {
    const id = value.match(/^([\w-]+)/)?.[1] ?? value;
    const bracket = value.match(/[\[(]{1,2}["']?([^\]\)"]+)["']?[\])]{1,2}/)?.[1];
    return (definitions.get(id) ?? bracket ?? value.replace(/^[\w-]+\s*/, "").replace(/^[:\-\s]+/, "").trim()) || id;
  });
  const steps = tokens.filter((value, index) => value && tokens.indexOf(value) === index).slice(0, 12);
  return <div className="artifact-flow-diagram">{steps.map((step, index) => <div key={`${step}-${index}`}><span>{index + 1}</span><strong>{step}</strong>{index < steps.length - 1 && <i>→</i>}</div>)}</div>;
}

function PlainDocument({ text }: { text: string }) {
  return <div className="artifact-business-view"><div className="artifact-business-hero"><span><FileText size={20} /></span><div><small>DOCUMENT</small><h3>文档内容</h3><p>已转换为舒适的阅读版式</p></div></div><div className="artifact-plain-document">{text.split(/\n{2,}/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div></div>;
}

function inlineText(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part.startsWith("`") && part.endsWith("`") ? <code key={index}>{part.slice(1, -1)}</code> : part);
}

const hiddenKeys = new Set(["provider", "modelId", "isMock", "mode", "artifactIds", "inputArtifactIds", "nodeId", "storageKey", "query", "context", "inputs", "previous", "approval", "upstreamContext", "upstreamArtifacts", "promptSnapshot", "inputSnapshot", "outputSnapshot", "coreCopyCharacters", "generationBatches"]);
const labels: Record<string, string> = {
  projectType: "项目类型", background: "项目背景", objectives: "核心目标", targetAudience: "目标受众",
  deliverables: "预期交付", constraints: "约束条件", recommendedEmployees: "建议团队", recommendedWorkflow: "建议流程",
  projectUnderstanding: "项目理解", projectTask: "项目总任务", specialRequirements: "特殊要求", tasks: "任务拆解",
  title: "名称", objective: "工作目标", assignee: "执行员工", dependencies: "前置依赖", acceptanceCriteria: "验收标准",
  requiresHumanApproval: "需要人工确认", summary: "成果摘要", completed: "已完成事项", decisionNeeded: "待决策事项",
  suggestedActions: "建议下一步", findings: "关键发现", nextActions: "后续行动", subject: "视觉主体", scene: "场景",
  actions: "画面动作", atmosphere: "氛围", lighting: "光线", visualStyle: "视觉风格", imagePrompt: "图片生成提示",
  visualRationale: "创作思路", content: "交付内容", result: "执行结果", approval: "审批记录",
  documentTitle: "方案标题", executiveSummary: "执行摘要", strategicInsight: "洞察与策略推导",
  creativeConcept: "创意概念与 Big Idea", activityArchitecture: "活动架构与内容", experienceAndSpace: "体验路径与空间",
  agendaAndExecution: "流程与执行", communicationPlan: "传播计划", operationsAndRisk: "运营与风险", measurementAndKpi: "衡量指标与 KPI",
  visualProductionBrief: "视觉生产 Brief", pptOutline: "PPT 页面大纲", directionName: "视觉方向", visualGuideline: "视觉规范", productionItems: "视觉生产清单", promptTarget: "目标图片模型", promptSpec: "结构化 Prompt 制作单", adapterId: "Prompt 适配器", contractVersion: "契约版本",
  visualDna: "视觉 DNA", outputType: "输出类型", environment: "环境", composition: "构图", camera: "镜头", spatialStructure: "空间结构", material: "材质", color: "色彩", action: "动作", emotion: "情绪", style: "渲染语言",
  assetName: "资产名称", category: "类别", purpose: "用途", mustShow: "必须表现", suggestedFormat: "建议格式", priority: "优先级", aspectRatio: "画幅", fileName: "文件名",
  imageCount: "图片数量", imageAssets: "视觉资产", slideCount: "PPT 页数", coreCopyCharacters: "策略正文字数", sectionSlides: "章节页数", outputFormat: "文件格式"
};

function visibleEntries(value: Record<string, unknown>) { return Object.entries(value).filter(([key, item]) => !hiddenKeys.has(key) && item !== null && item !== undefined && item !== ""); }
function documentMetrics(content: Record<string, unknown>) {
  const values = [
    typeof content.coreCopyCharacters === "number" ? { label: "策略正文", value: `${content.coreCopyCharacters.toLocaleString()} 字` } : null,
    Array.isArray(content.visualProductionBrief) ? { label: "视觉 Brief", value: `${content.visualProductionBrief.length} 项` } : null,
    Array.isArray(content.pptOutline) ? { label: "PPT 大纲", value: `${content.pptOutline.length} 页` } : null,
    Array.isArray(content.productionItems) ? { label: "生产任务", value: `${content.productionItems.length} 项` } : null,
    Array.isArray(content.imageAssets) ? { label: "视觉资产", value: `${content.imageAssets.length} 张` } : null
  ];
  return values.filter((item): item is { label: string; value: string } => !!item).slice(0, 3);
}
function parseMarkdownTableRow(value: string) { return value.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()); }
function isMarkdownTableDivider(value: string) { const cells = parseMarkdownTableRow(value); return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell)); }
function labelFor(key: string) { return labels[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2"); }
function parseJson(value: string) { try { const parsed: unknown = JSON.parse(value); return isRecord(parsed) ? parsed : null; } catch { return null; } }
function looksLikeMarkdown(value: string) { return /(^|\n)#{1,3}\s|(^|\n)(?:[-*+]|\d+[.)])\s|\*\*[^*]+\*\*|```|\|\s*:?-{3,}:?\s*\||-->|→/.test(value); }
function isRecord(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function stringList(value: unknown) { return Array.isArray(value) ? value.map(asText).filter(Boolean) : []; }
function firstText(content: Record<string, unknown>, keys: string[]) { for (const key of keys) { const value = asText(content[key]); if (value) return value; } return ""; }
function asText(value: unknown): string { if (typeof value === "string") return value; if (typeof value === "number") return String(value); if (typeof value === "boolean") return value ? "是" : "否"; if (Array.isArray(value)) return value.map(asText).filter(Boolean).join("、"); if (isRecord(value)) return visibleEntries(value).map(([key, child]) => `${labelFor(key)}：${asText(child)}`).join("；"); return ""; }
function businessTitle(type: string) { return ({ project_understanding: "项目理解与执行共识", visual_requirement: "视觉需求说明", campaign_proposal: "完整活动策划方案", visual_production_plan: "视觉生产清单与规范", visual_asset_collection: "整组视觉资产", campaign_proposal_pptx: "活动策划全案 PPTX", manager_report: "PM 阶段汇报", agent_output: "员工阶段交付", deliverable: "正式项目交付", project_task_plan: "PM 项目 Task 计划" } as Record<string, string>)[type] ?? "项目成果"; }
function formatBytes(value: number) { if (!value) return "结构化数据"; const units = ["B", "KB", "MB", "GB"]; const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 3); return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`; }
function artifactLabel(type: string) { return ({ image: "图片", pdf: "PDF", document: "Word 文档", spreadsheet: "Excel 表格", project_understanding: "Brief 分析", project_task_plan: "PM Task 计划", campaign_proposal: "完整策划方案", visual_production_plan: "视觉生产清单", visual_asset_collection: "整组视觉资产", campaign_proposal_pptx: "活动全案 PPTX", visual_requirement: "视觉需求", manager_report: "PM 汇报", deliverable: "正式交付", agent_output: "员工产出" } as Record<string, string>)[type] ?? "项目文件"; }
