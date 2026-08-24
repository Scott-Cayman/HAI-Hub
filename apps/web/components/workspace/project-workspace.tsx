"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  Download,
  FileText,
  FolderKanban,
  Layers3,
  LoaderCircle,
  MessageSquareText,
  MoreHorizontal,
  Paperclip,
  Pause,
  PackageCheck,
  Play,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  TriangleAlert,
  Upload,
  UserRound,
  WandSparkles,
  X,
  XCircle
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProductHeader } from "@/components/app-shell";
import { StudioAvatar, StudioRail } from "@/components/studio-rail";
import { api, formatDate } from "@/lib/api";
import { createClientId } from "@/lib/client-id";
import { DOCUMENT_ACCEPT, documentParseStatus, parseDocument } from "@/lib/document-parsing-client";
import type { Artifact, EmployeeOption, NodeRunStatus, RunEvent, RunSnapshot, WorkflowNode, WorkflowPayload } from "@/lib/types";
import { ArtifactPreviewModal } from "@/components/workspace/artifact-preview-modal";
import { LiveWorkflowFactory } from "@/components/workspace/live-workflow-factory";

type ManagerMessage = { id: string; role: "manager" | "human"; content: string; createdAt: string; messageType?: string };
type ManagerProgress = { id: string; role: "progress"; title: string; content: string; createdAt: string; tone: "info" | "success" | "warning" | "danger" };
type ManagerFeedItem = (ManagerMessage & { role: "manager" | "human" }) | ManagerProgress;
type WorkspacePayload = WorkflowPayload & { latestRunId?: string | null; managerMessages: ManagerMessage[] };

export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const runFromUrl = params.get("run");
  const workspace = useQuery({ queryKey: ["workspace", projectId, runFromUrl], queryFn: () => api<WorkspacePayload>(`/api/projects/${projectId}/workspace${runFromUrl ? `?runId=${encodeURIComponent(runFromUrl)}` : ""}`) });
  const runId = runFromUrl ?? workspace.data?.latestRunId ?? null;
  const run = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api<RunSnapshot>(`/api/runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (query) => ["paused", "completed", "failed", "canceled"].includes(query.state.data?.status ?? "") ? false : 1800
  });
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [localMessages, setLocalMessages] = useState<ManagerMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [decisionText, setDecisionText] = useState("");
  const [selectedArtifact, setSelectedArtifact] = useState<Artifact | null>(null);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const messageListRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messages = useMemo(() => [...(workspace.data?.managerMessages ?? []), ...localMessages], [workspace.data?.managerMessages, localMessages]);
  const workspaceSoloMode = workspace.data?.definition.metadata?.mode === "employee_solo";
  const managerFeed = useMemo<ManagerFeedItem[]>(() => {
    const messageTypes = new Set(messages.map((item) => item.messageType).filter(Boolean));
    const progress = events.filter((event) => !isPersistedProgress(event.eventType, messageTypes)).map((event) => managerProgressFromEvent(event, workspaceSoloMode)).filter((item): item is ManagerProgress => !!item);
    const visibleMessages = messages.map((item) => managerMessageToFeedItem(item, workspaceSoloMode));
    return [...visibleMessages, ...progress].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }, [events, messages, workspaceSoloMode]);

  useEffect(() => {
    if (!runId) return;
    const source = new EventSource(`/api/runs/${runId}/events`);
    source.onmessage = (event) => {
      const item = JSON.parse(event.data) as RunEvent;
      setEvents((current) => current.some((known) => known.id === item.id) ? current : [...current, item]);
      queryClient.invalidateQueries({ queryKey: ["run", runId] });
    };
    source.onerror = () => { if (["paused", "completed", "failed", "canceled"].includes(run.data?.status ?? "")) source.close(); };
    return () => source.close();
  }, [queryClient, run.data?.status, runId]);

  useEffect(() => {
    const list = messageListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [managerFeed]);

  useEffect(() => {
    if (!deliveryOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDeliveryOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deliveryOpen]);

  const decision = useMutation({
    mutationFn: ({ action, feedback }: { action: string; feedback?: string }) => api(`/api/runs/${runId}/resume`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": createClientId() },
      body: JSON.stringify({ action, feedback })
    }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["run", runId] }); setDecisionText(""); }
  });
  const message = useMutation({
    mutationFn: () => api<ManagerMessage>(`/api/projects/${projectId}/manager/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId, content: chatText })
    }),
    onSuccess: (item) => {
      setLocalMessages((current) => [...current, { id: createClientId(), role: "human", content: chatText, createdAt: new Date().toISOString() }, item]);
      setChatText("");
    }
  });
  const retry = useMutation({
    mutationFn: () => api(`/api/runs/${runId}/retry`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["run", runId] })
  });
  const control = useMutation({
    mutationFn: (action: "pause" | "resume") => api(`/api/runs/${runId}/control`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action })
    }),
    onSuccess: (_result, action) => {
      setNotice(action === "pause" ? "暂停指令已发送，当前环节保存后停止" : "已从保存的检查点继续执行");
      queryClient.invalidateQueries({ queryKey: ["run", runId] });
      queryClient.invalidateQueries({ queryKey: ["workspace", projectId] });
    },
    onError: (error) => setNotice(error.message)
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const parseJob = await parseDocument(file, (job) => setNotice(`${file.name} · ${documentParseStatus(job)}`));
      const form = new FormData();
      form.set("parseJobId", parseJob.id);
      form.set("title", file.name);
      if (runId) form.set("runId", runId);
      const response = await fetch(`/api/projects/${projectId}/artifacts`, { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "文件上传失败");
      return payload as Artifact;
    },
    onSuccess: (artifact) => {
      setNotice("文件已解析并加入项目资料");
      setSelectedArtifact(artifact);
      queryClient.invalidateQueries({ queryKey: ["run", runId] });
      queryClient.invalidateQueries({ queryKey: ["workspace", projectId] });
    },
    onError: (error) => setNotice(error.message)
  });

  if (workspace.isLoading) return <div className="canvas-loading"><LoaderCircle className="spin" /><span>正在打开项目空间…</span></div>;
  if (workspace.isError || !workspace.data) return <div className="canvas-loading"><strong>项目空间加载失败</strong><span>{workspace.error?.message}</span></div>;

  const definition = workspace.data.definition;
  const employees = workspace.data.employees;
  const soloMode = workspaceSoloMode;
  const snapshot = run.data;
  const statusByNode = Object.fromEntries(snapshot?.nodeRuns.map((nodeRun) => [nodeRun.nodeId, nodeRun.status]) ?? []) as Record<string, NodeRunStatus>;
  const assignedIds = new Set(definition.nodes.map((node) => node.assigneeEmployeeId).filter(Boolean));
  const projectEmployees = employees.filter((employee) => assignedIds.has(employee.id));
  const managerEmployee = projectEmployees.find((employee) => employee.id === definition.nodes.find((node) => node.nodeType === "manager")?.assigneeEmployeeId)
    ?? projectEmployees.find((employee) => employee.isProjectManager);
  const soloEmployee = soloMode
    ? projectEmployees.find((employee) => employee.id === definition.metadata?.soloEmployeeId) ?? projectEmployees[0]
    : undefined;
  const conversationEmployee = soloEmployee ?? managerEmployee;
  const currentNode = definition.nodes.find((node) => node.id === snapshot?.currentNodeId)
    ?? definition.nodes.find((node) => ["running", "waiting_human"].includes(statusByNode[node.id] ?? ""));
  const artifacts = [...(snapshot?.artifacts ?? [])].reverse();
  const formalDelivery = artifacts.find((artifact) => artifact.artifactType === "deliverable");
  const deliveryEntries = formalDelivery ? resolveDeliveryEntries(formalDelivery, snapshot?.artifacts ?? []) : [];
  const modelRequestCount = events.filter((item) => item.eventType === "MODEL_STATUS" && item.payload.status === "started").length;
  const displayedModelCalls = Math.max(snapshot?.usage.calls ?? 0, modelRequestCount);

  const refreshWorkspace = () => {
    workspace.refetch();
    if (runId) run.refetch();
  };

  const shareWorkspace = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setNotice("项目空间链接已复制");
  };

  const downloadManifest = () => {
    const manifest = JSON.stringify(formalDelivery?.content ?? { project: workspace.data.project.name, runId, exportedAt: new Date().toISOString(), artifacts }, null, 2);
    const url = URL.createObjectURL(new Blob([manifest], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${workspace.data.project.name}-成果清单.json`;
    link.click();
    URL.revokeObjectURL(url);
    setMoreOpen(false);
  };

  return (
    <div className="studio-screen studio-workspace-screen project-space-screen">
      <StudioRail active="workspace" />
      <div className="studio-surface">
        <ProductHeader active="workflow" />

        <header className="project-space-bar">
          <div className="project-space-identity">
            <Link href="/projects" aria-label="返回项目列表"><ArrowLeft size={17} /></Link>
            <span className="project-space-icon"><FolderKanban size={20} /></span>
            <h1>{workspace.data.project.name}</h1>
            <span className="project-space-version">{soloMode ? "单员工试运行" : `工作流 V${workspace.data.version}`}</span>
          </div>
          <section className={`project-space-run-summary is-${snapshot?.status ?? "draft"}`}>
            <div className="project-space-run-state"><span>{snapshot ? "CURRENT RUN" : "READY"}</span><strong>{snapshot ? (snapshot.status === "waiting_human" ? "等待你的判断" : snapshot.status === "paused" || snapshot.status === "pausing" ? runStatus(snapshot.status) : currentNode?.name ?? runStatus(snapshot.status)) : "等待启动"}</strong></div>
            <div className="project-space-run-progress"><span><small>执行进度</small><b>{snapshot?.progress ?? 0}%</b></span><i><b style={{ width: `${snapshot?.progress ?? 0}%` }} /></i></div>
            <div className="project-space-run-numbers"><span><b>{displayedModelCalls}</b><small>请求</small></span><span><b>{snapshot?.usage.imagesGenerated ?? 0}</b><small>图片</small></span><span><b>{artifacts.length}</b><small>成果</small></span></div>
            {formalDelivery ? <button type="button" onClick={() => setDeliveryOpen(true)}><PackageCheck size={14} /> 查看结果 <ChevronRight size={13} /></button> : !runId ? <Link href={`/projects/${projectId}/workflow`}>配置并启动 <ChevronRight size={13} /></Link> : null}
          </section>
          <div className="project-space-tools">
            <Link href={soloEmployee ? `/employees/${soloEmployee.id}` : `/projects/${projectId}/workflow`}><Layers3 size={15} /> {soloMode ? "员工配置" : "编辑工作流"}</Link>
            <button type="button" aria-label="刷新项目空间" onClick={refreshWorkspace}><RefreshCw size={17} /></button>
            {(snapshot?.status === "queued" || snapshot?.status === "running" || snapshot?.status === "pausing") && (
              <button
                type="button"
                className="project-run-control is-pause"
                disabled={control.isPending || snapshot.status === "pausing"}
                onClick={() => {
                  if (window.confirm("暂停后会保存当前进度、成果和模型用量。正在执行的环节将在完整落库后停止，是否继续？")) control.mutate("pause");
                }}
              >
                {control.isPending || snapshot.status === "pausing" ? <LoaderCircle className="spin" size={15} /> : <Pause size={15} />}
                {snapshot.status === "pausing" ? "正在保存" : "暂停执行"}
              </button>
            )}
            {snapshot?.status === "paused" && (
              <button type="button" className="project-run-control is-resume" disabled={control.isPending} onClick={() => control.mutate("resume")}>
                {control.isPending ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />} 继续执行
              </button>
            )}
            <button type="button" onClick={shareWorkspace}><Share2 size={15} /> 分享</button>
            <div className="project-space-more"><button type="button" aria-label="更多操作" onClick={() => setMoreOpen((value) => !value)}><MoreHorizontal size={18} /></button>{moreOpen && <div><button type="button" onClick={downloadManifest}><Download size={14} /> 下载成果清单</button><Link href={soloEmployee ? `/employees/${soloEmployee.id}` : `/projects/${projectId}/workflow`}><Layers3 size={14} /> {soloMode ? "查看员工配置" : "查看执行定义"}</Link></div>}</div>
          </div>
        </header>

        <main className="project-space-layout">
          <aside className="project-team-panel">
            <header>
              <div><p>{soloMode ? "SOLO EMPLOYEE" : "PROJECT TEAM"}</p><h2>{soloMode ? "本次执行员工" : "项目员工"}</h2></div>
              <span>{projectEmployees.length}</span>
            </header>
            <p className="project-team-intro">{soloMode ? "本次只由这位员工执行，模型、能力和员工版本均会写入运行记录。" : "这些员工已被指派到当前工作流，状态会随执行实时变化。"}</p>
            <div className="project-team-list">
              {projectEmployees.map((employee, index) => (
                <ProjectEmployeeCard
                  key={employee.id}
                  employee={employee}
                  nodes={definition.nodes.filter((node) => node.assigneeEmployeeId === employee.id)}
                  statusByNode={statusByNode}
                  runStatus={snapshot?.status}
                  tone={index}
                />
              ))}
              {!projectEmployees.length && <div className="project-team-empty"><Bot size={24} /><strong>还没有项目员工</strong><span>请先在工作流中指派员工。</span></div>}
            </div>
            <footer>
              <Link href={soloEmployee ? `/employees/${soloEmployee.id}` : `/projects/${projectId}/workflow`}><UserRound size={15} /> {soloMode ? "查看员工配置" : "调整项目团队"} <ChevronRight size={14} /></Link>
            </footer>
          </aside>

          <section className="project-output-column">
            {snapshot?.status === "failed" && (
              <section className="project-alert-card is-error">
                <TriangleAlert size={19} />
                <div><strong>执行已安全停止</strong><p>{friendlyRuntimeError(snapshot.error ?? "")}</p></div>
                <button type="button" disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />} 从失败处重试</button>
              </section>
            )}

            {snapshot?.status === "paused" && (
              <section className="project-alert-card is-paused">
                <Pause size={19} />
                <div><strong>执行状态已保存</strong><p>{snapshot.pausedAt ? `${formatDate(snapshot.pausedAt)} 已保存到 PostgreSQL 与运行时检查点。` : "成果、PM Task、模型用量与当前位置均已保存。"}</p></div>
                <button type="button" disabled={control.isPending} onClick={() => control.mutate("resume")}>{control.isPending ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />} 从此处继续</button>
              </section>
            )}

            {snapshot?.status === "waiting_human" && (
              <section className="project-decision-card">
                <div className="project-decision-title"><span><UserRound size={18} /></span><div><strong>当前成果需要你的确认</strong><p>通过后继续流转，也可以写下具体修改要求。</p></div></div>
                <textarea rows={2} value={decisionText} onChange={(event) => setDecisionText(event.target.value)} placeholder="告诉团队需要调整什么…" />
                <div className="project-decision-actions">
                  <button type="button" className="is-danger" disabled={decision.isPending} onClick={() => { if (window.confirm("确定终止本次工作流吗？已有成果会保留。")) decision.mutate({ action: "reject", feedback: decisionText }); }}><XCircle size={14} /> 终止</button>
                  <span />
                  <button type="button" disabled={decision.isPending} onClick={() => decision.mutate({ action: "regenerate", feedback: decisionText })}><WandSparkles size={14} /> 重新生成</button>
                  <button type="button" disabled={!decisionText.trim() || decision.isPending} onClick={() => decision.mutate({ action: "request_changes", feedback: decisionText })}>要求修改</button>
                  <button type="button" className="is-primary" disabled={decision.isPending} onClick={() => decision.mutate({ action: "approve" })}><Check size={14} /> 通过并继续</button>
                </div>
              </section>
            )}

            <LiveWorkflowFactory
              definition={definition}
              employees={employees}
              snapshot={snapshot}
              events={events}
              statusByNode={statusByNode}
              onOpenArtifact={setSelectedArtifact}
              onOpenDelivery={() => setDeliveryOpen(true)}
            />
          </section>

          <aside className="project-manager-panel">
            <header><div><p>{soloMode ? "DIRECT COLLABORATION" : "PROJECT MANAGER"}</p><h2>{soloMode ? "员工与你" : "PM 与你"}</h2></div><MessageSquareText size={19} /></header>
            <div className="project-manager-person">
              <StudioAvatar name={conversationEmployee?.name ?? "项目 PM"} avatar={conversationEmployee?.avatar} tone={3} />
              <div><strong>{conversationEmployee?.name ?? "项目 PM"}</strong><span>{soloMode ? "直接接收任务、调用已装备能力并交付结果" : "组建团队、接收汇报与推进关键决策"}</span></div><i />
            </div>
            <div className="project-manager-messages" ref={messageListRef}>
              {!managerFeed.length && <div className="project-manager-welcome"><Sparkles size={20} /><strong>{soloMode ? `${conversationEmployee?.name ?? "员工"}已经就位` : "PM 已经就位"}</strong><p>{soloMode ? "发送一项具体任务，执行进度和交付结果会持续显示在这里。" : "项目启动后，任务下放、员工递交、PM 验收和待你确认的事项都会主动显示在这里。"}</p></div>}
              {managerFeed.map((item) => item.role === "progress" ? (
                <div className={`project-progress-message is-${item.tone}`} key={item.id}>
                  <span>{item.tone === "success" ? <Check size={13} /> : item.tone === "warning" ? <TriangleAlert size={13} /> : item.tone === "danger" ? <XCircle size={13} /> : <Sparkles size={13} />}</span>
                  <div><header><strong>{item.title}</strong><time>{formatDate(item.createdAt)}</time></header><p>{item.content}</p></div>
                </div>
              ) : (
                <div className={`project-chat-message is-${item.role}`} key={item.id}>
                  <StudioAvatar name={item.role === "manager" ? conversationEmployee?.name ?? "项目 PM" : "你"} avatar={item.role === "manager" ? conversationEmployee?.avatar : null} tone={item.role === "manager" ? 3 : 1} />
                  <div><header><strong>{item.role === "manager" ? conversationEmployee?.name ?? "项目 PM" : "你"}</strong><span>{formatDate(item.createdAt)}</span></header><p>{item.content}</p></div>
                </div>
              ))}
            </div>
            <div className="project-manager-composer">
              <textarea value={chatText} onChange={(event) => setChatText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && chatText.trim() && !message.isPending) { event.preventDefault(); message.mutate(); } }} placeholder={soloMode ? `发送补充要求给${conversationEmployee?.name ?? "员工"}…` : "发送消息给 PM…"} rows={3} />
              <input ref={fileInputRef} type="file" hidden accept={DOCUMENT_ACCEPT} onChange={(event) => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.currentTarget.value = ""; }} />
              <div><button type="button" aria-label="添加附件" disabled={upload.isPending} onClick={() => fileInputRef.current?.click()}>{upload.isPending ? <LoaderCircle className="spin" size={16} /> : <Paperclip size={17} />}</button><span>Enter 发送 · Shift+Enter 换行</span><button type="button" aria-label="发送消息" disabled={!chatText.trim() || message.isPending} onClick={() => message.mutate()}>{message.isPending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}</button></div>
            </div>
          </aside>
        </main>
      </div>
      {notice && <button type="button" className="project-toast" onClick={() => setNotice("")}>{upload.isPending ? <Upload size={14} /> : <Check size={14} />}{notice}</button>}
      {deliveryOpen && formalDelivery && (
        <div className="project-delivery-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeliveryOpen(false); }}>
          <section className="project-delivery-modal" role="dialog" aria-modal="true" aria-labelledby="project-delivery-modal-title">
            <header>
              <div><span><PackageCheck size={20} /></span><div><p>DELIVERY RESULTS</p><h2 id="project-delivery-modal-title">项目交付结果</h2><small>共 {deliveryEntries.length} 项成果，可逐项在线查看</small></div></div>
              <button type="button" aria-label="关闭交付结果" onClick={() => setDeliveryOpen(false)}><X size={19} /></button>
            </header>
            <div className="project-delivery-modal-content">
              <ProjectDeliveryCatalog
                artifact={formalDelivery}
                entries={deliveryEntries}
                onOpenArtifact={(artifact) => { setDeliveryOpen(false); setSelectedArtifact(artifact); }}
              />
            </div>
          </section>
        </div>
      )}
      <ArtifactPreviewModal artifact={selectedArtifact} onClose={() => setSelectedArtifact(null)} />
    </div>
  );
}

type DeliveryCatalogEntry = {
  artifact: Artifact;
  sourceNodeName?: string;
  sourceEmployeeName?: string;
};

function ProjectDeliveryCatalog({ artifact, entries, onOpenArtifact }: { artifact: Artifact; entries: DeliveryCatalogEntry[]; onOpenArtifact: (artifact: Artifact) => void }) {
  const summary = typeof artifact.content?.summary === "string" ? artifact.content.summary : "工作流成果已经完成正式归档。";
  return (
    <section className="project-delivery-catalog">
      <header>
        <span><PackageCheck size={19} /></span>
        <div><p>FORMAL DELIVERY</p><h2>正式交付</h2><small>{summary}</small></div>
        <b>{entries.length}<small>项可在线查看</small></b>
      </header>
      <div>
        {entries.map(({ artifact: item, sourceNodeName, sourceEmployeeName }) => (
          <button type="button" onClick={() => onOpenArtifact(item)} key={item.id}>
            <span className={isImageArtifact(item) ? "is-image" : ""}>
              {isImageArtifact(item) ? <img src={`/api/artifacts/${item.id}/content`} alt="" /> : <FileText size={18} />}
            </span>
            <div>
              <strong>{item.title}</strong>
              <small>{[sourceNodeName, sourceEmployeeName, artifactTypeLabel(item.artifactType), `V${item.version}`].filter(Boolean).join(" · ")}</small>
            </div>
            <em>在线查看 <ChevronRight size={13} /></em>
          </button>
        ))}
        {!entries.length && <p>正式交付已经归档，但当前清单中没有可预览的上游成果。</p>}
      </div>
    </section>
  );
}

function resolveDeliveryEntries(delivery: Artifact, artifacts: Artifact[]): DeliveryCatalogEntry[] {
  const byId = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
  const items = Array.isArray(delivery.content?.items) ? delivery.content.items : [];
  const structured = items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const artifactId = typeof record.artifactId === "string" ? record.artifactId : "";
    const artifact = byId.get(artifactId);
    if (!artifact) return [];
    return [{
      artifact,
      ...(typeof record.sourceNodeName === "string" ? { sourceNodeName: record.sourceNodeName } : {}),
      ...(typeof record.sourceEmployeeName === "string" ? { sourceEmployeeName: record.sourceEmployeeName } : {})
    }];
  });
  if (structured.length) return structured;
  const legacyIds = Array.isArray(delivery.content?.artifactIds)
    ? delivery.content.artifactIds.filter((id): id is string => typeof id === "string")
    : delivery.inputArtifactIds;
  return legacyIds.map((id) => byId.get(id)).filter((item): item is Artifact => !!item).map((item) => ({ artifact: item }));
}

function isImageArtifact(artifact: Artifact) {
  return artifact.artifactType === "image" || artifact.artifactType === "gpt_image" || artifact.mimeType?.startsWith("image/") === true;
}

function artifactTypeLabel(value: string) {
  return ({ project_understanding: "项目理解", project_task_plan: "任务计划", campaign_proposal: "完整活动策划方案", visual_production_plan: "视觉生产清单", visual_asset_collection: "整组视觉资产", campaign_proposal_pptx: "活动策划全案 PPTX", visual_requirement: "视觉需求", image: "图片", gpt_image: "图片", manager_report: "阶段汇报", agent_output: "工作成果", document: "文档", gpt_structured_output: "结构化文档", gpt_capability_output: "综合成果" } as Record<string, string>)[value] ?? "项目成果";
}

function ProjectEmployeeCard({ employee, nodes, statusByNode, runStatus: activeRunStatus, tone }: { employee: EmployeeOption; nodes: WorkflowNode[]; statusByNode: Record<string, NodeRunStatus>; runStatus: string | undefined; tone: number }) {
  const states = nodes.map((node) => statusByNode[node.id] ?? "waiting");
  const managerState = employee.isProjectManager && activeRunStatus && activeRunStatus !== "queued" ? (activeRunStatus === "running" || activeRunStatus === "pausing" ? "running" : activeRunStatus === "paused" ? "paused" : activeRunStatus === "waiting_human" ? "waiting_human" : activeRunStatus === "completed" ? "completed" : activeRunStatus === "failed" ? "failed" : null) : null;
  const state = managerState ?? (states.includes("running") ? "running" : states.includes("waiting_human") ? "waiting_human" : states.length > 0 && states.every((item) => item === "completed") ? "completed" : states.includes("failed") ? "failed" : states.includes("completed") ? "ready" : "waiting");
  return (
    <motion.article initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: tone * .045 }} className={`project-employee-card is-${state}`}>
      <StudioAvatar name={employee.name} avatar={employee.avatar} tone={tone} />
      <div className="project-employee-copy">
        <div><strong>{employee.name}</strong><span><i />{employeeState(state)}</span></div>
        <p>{employee.role}</p>
        <small>{nodes.map((node) => node.name).slice(0, 2).join(" · ") || "等待分配任务"}</small>
        <div className="project-employee-tags">{employee.capabilities.slice(0, 2).map((capability) => <span key={capability.key}>{capability.name}</span>)}{employee.capabilities.length > 2 && <span>+{employee.capabilities.length - 2}</span>}</div>
      </div>
    </motion.article>
  );
}

function friendlyRuntimeError(value: string) {
  if (/timeout|超时|请求时限|aborted/i.test(value)) return "模型在当前请求时限内未完成本批次。已有上游成果和检查点均已保留，调整后可直接从失败位置继续。";
  return value || "运行没有返回具体错误，已有成果和检查点仍然保留。";
}

function runStatus(value?: string) {
  return ({ queued: "准备中", running: "执行中", pausing: "正在保存", paused: "已暂停", waiting_human: "待确认", completed: "已完成", failed: "执行失败", canceled: "已取消", draft: "待启动" } as Record<string, string>)[value ?? "draft"];
}

function employeeState(value: string) {
  return ({ waiting: "待命", ready: "阶段完成", running: "工作中", paused: "已暂停", completed: "已完成", waiting_human: "待确认", failed: "需处理" } as Record<string, string>)[value] ?? value;
}

function managerProgressFromEvent(event: RunEvent, solo = false): ManagerProgress | null {
  const title = String(event.payload.title ?? event.payload.nodeName ?? "当前任务");
  const assignee = String(event.payload.assignee ?? "项目员工");
  const note = String(event.payload.note ?? event.payload.error ?? "");
  const base = { id: `event-${event.id}`, role: "progress" as const, createdAt: event.createdAt };
  if (event.eventType === "TASK_PLAN_CREATED") return { ...base, tone: "info", title: solo ? "执行步骤已建立" : "项目计划已建立", content: solo ? `系统已建立 ${Number(event.payload.taskCount ?? 0)} 个执行步骤，并开始保存真实运行记录。` : `PM 已从全局拆解 ${Number(event.payload.taskCount ?? 0)} 项任务，并设置逐项验收标记。` };
  if (event.eventType === "TASK_DISPATCHED") return { ...base, tone: "info", title: solo ? "员工开始执行" : "PM 已下放任务", content: solo ? `${assignee}已开始“${title}”。` : `「${title}」已交给 ${assignee}，正在等待阶段成果。` };
  if (event.eventType === "TASK_SUBMITTED") return { ...base, tone: "info", title: "员工已递交成果", content: solo ? `「${title}」已经完成，正在写入交付记录。` : `「${title}」已送达 PM，正在进行验收检查。` };
  if (event.eventType === "TASK_ACCEPTED") return { ...base, tone: "success", title: solo ? "成果已记录" : "PM 验收通过", content: `「${title}」已通过验收${note ? `：${note}` : solo ? "，真实成果已保存。" : "，下一项任务可以继续流转。"}` };
  if (event.eventType === "TASK_REJECTED") return { ...base, tone: "warning", title: "PM 已退回修改", content: `「${title}」未通过本轮验收${note ? `：${note}` : "，已带着修改意见重新下放。"}` };
  if (event.eventType === "WAITING_HUMAN") return { ...base, tone: "warning", title: "需要你的确认", content: `「${title}」已暂停在人工检查点，请查看成果后决定继续、修改或终止。` };
  if (event.eventType === "RUN_PAUSE_REQUESTED") return { ...base, tone: "warning", title: "正在保存执行状态", content: "当前环节会先完整落库，随后停止，不会产生半截成果。" };
  if (event.eventType === "RUN_PAUSED") return { ...base, tone: "warning", title: "项目执行已暂停", content: "成果、Task 台账、模型用量和运行位置均已保存，可从当前检查点继续。" };
  if (event.eventType === "RUN_RESUME_REQUESTED" || event.eventType === "RUN_RESUMED") return { ...base, tone: "info", title: "项目执行已继续", content: "Worker 已读取数据库状态和运行时检查点，未完成环节将继续流转。" };
  if (event.eventType === "RUN_COMPLETED") return { ...base, tone: "success", title: "项目流程已完成", content: `本次运行已闭环，${Number(event.payload.artifactCount ?? 0)} 份成果和验收记录均已归档。` };
  if (event.eventType === "RUN_FAILED") return { ...base, tone: "danger", title: "项目运行已暂停", content: friendlyRuntimeError(note) };
  return null;
}

function managerMessageToFeedItem(item: ManagerMessage, solo = false): ManagerFeedItem {
  if (item.role !== "manager" || !item.messageType || item.messageType === "chat") return item;
  const presentation = ({
    task_plan: [solo ? "执行步骤已建立" : "PM 已完成全局拆解", "info"],
    task_accepted: [solo ? "成果已记录" : "PM 验收通过", "success"],
    human_confirmation: ["需要你的确认", "warning"],
    run_completed: ["项目流程已完成", "success"],
    run_paused: ["项目执行已暂停", "warning"],
    run_canceled: ["项目流程已终止", "danger"],
    report: ["PM 发来阶段汇报", "info"],
    employee_report: ["员工成果已送达 PM", "info"]
  } as Record<string, [string, ManagerProgress["tone"]]>)[item.messageType];
  if (!presentation) return item;
  return { id: item.id, role: "progress", title: presentation[0], tone: presentation[1], content: item.content, createdAt: item.createdAt };
}

function isPersistedProgress(eventType: string, messageTypes: Set<string | undefined>) {
  if (eventType === "TASK_ACCEPTED" && messageTypes.has("solo_task_completed")) return true;
  const mapped = ({ TASK_PLAN_CREATED: "task_plan", TASK_ACCEPTED: "task_accepted", WAITING_HUMAN: "human_confirmation", RUN_PAUSED: "run_paused", RUN_COMPLETED: "run_completed", RUN_CANCELED: "run_canceled" } as Record<string, string>)[eventType];
  return !!mapped && messageTypes.has(mapped);
}
