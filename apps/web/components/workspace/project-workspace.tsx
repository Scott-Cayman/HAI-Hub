"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  Clock3,
  Download,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Layers3,
  LoaderCircle,
  MessageSquareText,
  MoreHorizontal,
  Paperclip,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  TriangleAlert,
  UserRound,
  WandSparkles,
  XCircle
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProductHeader } from "@/components/app-shell";
import { StudioAvatar, StudioRail } from "@/components/studio-rail";
import { api, formatDate } from "@/lib/api";
import { createClientId } from "@/lib/client-id";
import type { Artifact, EmployeeOption, NodeRunStatus, RunEvent, RunSnapshot, WorkflowNode, WorkflowPayload } from "@/lib/types";

type ManagerMessage = { id: string; role: "manager" | "human"; content: string; createdAt: string; messageType?: string };
type WorkspacePayload = WorkflowPayload & { latestRunId?: string | null; managerMessages: ManagerMessage[] };

export function ProjectWorkspace({ projectId }: { projectId: string }) {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const runFromUrl = params.get("run");
  const workspace = useQuery({ queryKey: ["workspace", projectId], queryFn: () => api<WorkspacePayload>(`/api/projects/${projectId}/workspace`) });
  const runId = runFromUrl ?? workspace.data?.latestRunId ?? null;
  const run = useQuery({
    queryKey: ["run", runId],
    queryFn: () => api<RunSnapshot>(`/api/runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (query) => ["completed", "failed", "canceled"].includes(query.state.data?.status ?? "") ? false : 1800
  });
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [localMessages, setLocalMessages] = useState<ManagerMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [decisionText, setDecisionText] = useState("");
  const messageListRef = useRef<HTMLDivElement>(null);
  const messages = useMemo(() => [...(workspace.data?.managerMessages ?? []), ...localMessages], [workspace.data?.managerMessages, localMessages]);

  useEffect(() => {
    if (!runId) return;
    const source = new EventSource(`/api/runs/${runId}/events`);
    source.onmessage = (event) => {
      const item = JSON.parse(event.data) as RunEvent;
      setEvents((current) => current.some((known) => known.id === item.id) ? current : [...current, item]);
      queryClient.invalidateQueries({ queryKey: ["run", runId] });
    };
    source.onerror = () => { if (["completed", "failed", "canceled"].includes(run.data?.status ?? "")) source.close(); };
    return () => source.close();
  }, [queryClient, run.data?.status, runId]);

  useEffect(() => {
    const list = messageListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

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

  if (workspace.isLoading) return <div className="canvas-loading"><LoaderCircle className="spin" /><span>正在打开项目空间…</span></div>;
  if (workspace.isError || !workspace.data) return <div className="canvas-loading"><strong>项目空间加载失败</strong><span>{workspace.error?.message}</span></div>;

  const definition = workspace.data.definition;
  const employees = workspace.data.employees;
  const snapshot = run.data;
  const statusByNode = Object.fromEntries(snapshot?.nodeRuns.map((nodeRun) => [nodeRun.nodeId, nodeRun.status]) ?? []) as Record<string, NodeRunStatus>;
  const assignedIds = new Set(definition.nodes.map((node) => node.assigneeEmployeeId).filter(Boolean));
  const projectEmployees = employees.filter((employee) => assignedIds.has(employee.id));
  const managerEmployee = projectEmployees.find((employee) => employee.id === definition.nodes.find((node) => node.nodeType === "manager")?.assigneeEmployeeId)
    ?? projectEmployees.find((employee) => employee.name.includes("Manager"));
  const currentNode = definition.nodes.find((node) => node.id === snapshot?.currentNodeId)
    ?? definition.nodes.find((node) => ["running", "waiting_human"].includes(statusByNode[node.id] ?? ""));
  const artifacts = [...(snapshot?.artifacts ?? [])].reverse();
  const latestEvent = [...events].reverse().find((item) => ["HANDOFF_COMPLETED", "ARTIFACT_CREATED", "NODE_COMPLETED"].includes(item.eventType));

  const refreshWorkspace = () => {
    workspace.refetch();
    if (runId) run.refetch();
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
            <span className={`project-space-status is-${snapshot?.status ?? "draft"}`}><i />{runStatus(snapshot?.status)}</span>
            <span className="project-space-version">工作流 V{workspace.data.version}</span>
          </div>
          <div className="project-space-tools">
            <Link href={`/projects/${projectId}/workflow`}><Layers3 size={15} /> 编辑工作流</Link>
            <button type="button" aria-label="刷新项目空间" onClick={refreshWorkspace}><RefreshCw size={17} /></button>
            <button type="button"><Share2 size={15} /> 分享</button>
            <button type="button" aria-label="更多操作"><MoreHorizontal size={18} /></button>
          </div>
        </header>

        <main className="project-space-layout">
          <aside className="project-team-panel">
            <header>
              <div><p>PROJECT TEAM</p><h2>项目员工</h2></div>
              <span>{projectEmployees.length}</span>
            </header>
            <p className="project-team-intro">这些员工已被指派到当前工作流，状态会随执行实时变化。</p>
            <div className="project-team-list">
              {projectEmployees.map((employee, index) => (
                <ProjectEmployeeCard
                  key={employee.id}
                  employee={employee}
                  nodes={definition.nodes.filter((node) => node.assigneeEmployeeId === employee.id)}
                  statusByNode={statusByNode}
                  tone={index}
                />
              ))}
              {!projectEmployees.length && <div className="project-team-empty"><Bot size={24} /><strong>还没有项目员工</strong><span>请先在工作流中指派员工。</span></div>}
            </div>
            <footer>
              <Link href={`/projects/${projectId}/workflow`}><UserRound size={15} /> 调整项目团队 <ChevronRight size={14} /></Link>
            </footer>
          </aside>

          <section className="project-output-column">
            <section className="project-live-card">
              <div className={`project-live-orb is-${snapshot?.status ?? "draft"}`}>
                {snapshot?.status === "completed" ? <Check size={22} /> : snapshot?.status === "failed" ? <TriangleAlert size={22} /> : <Sparkles size={22} />}
              </div>
              <div className="project-live-copy">
                <span>{snapshot ? "CURRENT RUN" : "READY TO START"}</span>
                <h2>{snapshot ? (snapshot.status === "waiting_human" ? "团队正在等你的判断" : currentNode?.name ?? runStatus(snapshot.status)) : "团队已经就位，等待启动"}</h2>
                <p>{snapshot ? stageDescription(snapshot.status, currentNode?.name) : "工作流配置完成后，AI 员工会在这里持续沉淀真实成果。"}</p>
              </div>
              <div className="project-run-progress">
                <div><span>执行进度</span><strong>{snapshot?.progress ?? 0}%</strong></div>
                <i><b style={{ width: `${snapshot?.progress ?? 0}%` }} /></i>
                <small>{latestEvent ? `${eventLabel(latestEvent.eventType)} · ${String(latestEvent.payload.title ?? latestEvent.payload.nodeName ?? "新进展")}` : snapshot?.startedAt ? `${formatDate(snapshot.startedAt)} 开始` : "尚未开始"}</small>
              </div>
              <div className="project-run-stats">
                <span><strong>{snapshot?.usage.calls ?? 0}</strong>模型调用</span>
                <span><strong>{snapshot?.usage.imagesGenerated ?? 0}</strong>生成图片</span>
                <span><strong>{artifacts.length}</strong>项目成果</span>
              </div>
              {!runId && <Link className="project-start-button" href={`/projects/${projectId}/workflow`}>配置并启动 <ChevronRight size={15} /></Link>}
            </section>

            {snapshot?.status === "failed" && (
              <section className="project-alert-card is-error">
                <TriangleAlert size={19} />
                <div><strong>执行已安全停止</strong><p>{snapshot.error ?? "运行没有返回具体错误，已有成果和检查点仍然保留。"}</p></div>
                <button type="button" disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />} 从失败处重试</button>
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

            <section className="project-artifacts-panel">
              <header>
                <div><p>PROJECT OUTPUT</p><h2>当前产出 <span>{artifacts.length}</span></h2></div>
                <p>图片、文档和交付物都以可预览的版本卡片沉淀在这里。</p>
              </header>
              <div className="project-artifact-gallery">
                {artifacts.map((artifact, index) => (
                  <ProjectArtifactCard artifact={artifact} employee={employees.find((item) => item.id === artifact.createdByEmployeeId)} index={index} key={artifact.id} />
                ))}
                {!artifacts.length && (
                  <div className="project-artifacts-empty">
                    <span><ImageIcon size={25} /></span>
                    <strong>还没有产出</strong>
                    <p>员工开始执行后，图片会显示真实缩略图，文档会显示内容摘要。</p>
                  </div>
                )}
              </div>
            </section>

            <section className="project-flow-strip">
              <header><div><Clock3 size={15} /><strong>工作进度</strong></div><span>{definition.nodes.filter((node) => statusByNode[node.id] === "completed").length} / {definition.nodes.filter((node) => node.enabled).length} 已完成</span></header>
              <div>
                {definition.nodes.filter((node) => node.enabled).map((node, index) => {
                  const status = statusByNode[node.id] ?? "waiting";
                  return <div className={`project-flow-step is-${status}`} key={node.id}><span>{status === "completed" ? <Check size={12} /> : index + 1}</span><div><strong>{node.name}</strong><small>{nodeStatus(status)}</small></div>{index < definition.nodes.filter((item) => item.enabled).length - 1 && <i />}</div>;
                })}
              </div>
            </section>
          </section>

          <aside className="project-manager-panel">
            <header><div><p>PROJECT MANAGER</p><h2>Manager 与你</h2></div><MessageSquareText size={19} /></header>
            <div className="project-manager-person">
              <StudioAvatar name={managerEmployee?.name ?? "Manager"} avatar={managerEmployee?.avatar} tone={3} />
              <div><strong>{managerEmployee?.name ?? "Manager 中枢"}</strong><span>统筹员工、检查成果与推进流转</span></div><i />
            </div>
            <div className="project-manager-messages" ref={messageListRef}>
              {!messages.length && <div className="project-manager-welcome"><Sparkles size={20} /><strong>Manager 已经就位</strong><p>你可以在这里询问项目状态或补充要求。</p></div>}
              {messages.map((item) => (
                <div className={`project-chat-message is-${item.role}`} key={item.id}>
                  <StudioAvatar name={item.role === "manager" ? managerEmployee?.name ?? "Manager" : "你"} avatar={item.role === "manager" ? managerEmployee?.avatar : null} tone={item.role === "manager" ? 3 : 1} />
                  <div><header><strong>{item.role === "manager" ? managerEmployee?.name ?? "Manager" : "你"}</strong><span>{formatDate(item.createdAt)}</span></header><p>{item.content}</p></div>
                </div>
              ))}
            </div>
            <div className="project-manager-composer">
              <textarea value={chatText} onChange={(event) => setChatText(event.target.value)} placeholder="发送消息给 Manager…" rows={3} />
              <div><button type="button" aria-label="添加附件"><Paperclip size={17} /></button><span>Enter 发送</span><button type="button" aria-label="发送消息" disabled={!chatText.trim() || message.isPending} onClick={() => message.mutate()}>{message.isPending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}</button></div>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );
}

function ProjectEmployeeCard({ employee, nodes, statusByNode, tone }: { employee: EmployeeOption; nodes: WorkflowNode[]; statusByNode: Record<string, NodeRunStatus>; tone: number }) {
  const states = nodes.map((node) => statusByNode[node.id] ?? "waiting");
  const state = states.includes("running") ? "running" : states.includes("waiting_human") ? "waiting_human" : states.length > 0 && states.every((item) => item === "completed") ? "completed" : states.includes("failed") ? "failed" : "waiting";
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

function ProjectArtifactCard({ artifact, employee, index }: { artifact: Artifact; employee?: EmployeeOption | undefined; index: number }) {
  const image = artifact.artifactType === "image";
  const href = image ? `/api/artifacts/${artifact.id}/content` : `/api/artifacts/${artifact.id}`;
  return (
    <motion.a
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * .035 }}
      className={`project-artifact-card ${image ? "is-image" : "is-document"}`}
      href={href}
      target="_blank"
    >
      <div className="project-artifact-preview">
        {image ? <img src={`/api/artifacts/${artifact.id}/content`} alt={artifact.title} /> : <DocumentPreview artifact={artifact} />}
        <span className="project-artifact-type">{artifactTypeLabel(artifact.artifactType)}</span>
        <span className="project-artifact-open"><Download size={15} /></span>
      </div>
      <div className="project-artifact-info">
        <strong>{artifact.title}</strong>
        <div><span>V{artifact.version}</span><i /> <span>{employee?.name ?? "项目团队"}</span><time>{formatDate(artifact.createdAt)}</time></div>
      </div>
    </motion.a>
  );
}

function DocumentPreview({ artifact }: { artifact: Artifact }) {
  return (
    <div className={`project-document-preview type-${artifact.artifactType}`}>
      <span><FileText size={23} /></span>
      <p>{artifactPreviewText(artifact)}</p>
      <div><i /><i /><i /></div>
    </div>
  );
}

function artifactPreviewText(artifact: Artifact) {
  const content = artifact.content ?? {};
  const candidates = [content.summary, content.description, content.text, content.markdown, content.result, content.content];
  const value = candidates.find((item) => typeof item === "string" && item.trim()) as string | undefined;
  if (value) return value.replace(/[#*_>`\n]+/g, " ").trim().slice(0, 120);
  return artifactTypeLabel(artifact.artifactType) + "已经生成，点击打开查看完整内容与版本记录。";
}

function artifactTypeLabel(type: string) {
  return ({ image: "图片", document: "文档", project_understanding: "Brief 分析", visual_requirement: "视觉需求", manager_report: "Manager 汇报", deliverable: "正式交付" } as Record<string, string>)[type] ?? "项目成果";
}

function stageDescription(status?: string, nodeName?: string) {
  if (status === "waiting_human") return "阶段成果已经保存，工作流会在你确认后继续。";
  if (status === "completed") return "全部项目节点已经完成，成果和流转记录均已归档。";
  if (status === "failed") return "执行已安全停止，已有成果和检查点仍然保留。";
  if (status === "canceled") return "本次执行已终止，已有成果和审计记录仍然保留。";
  return `${nodeName ?? "当前员工"}正在基于上游输入生成本阶段成果。`;
}

function runStatus(value?: string) {
  return ({ queued: "准备中", running: "执行中", waiting_human: "待确认", completed: "已完成", failed: "执行失败", canceled: "已取消", draft: "待启动" } as Record<string, string>)[value ?? "draft"];
}

function nodeStatus(value: string) {
  return ({ waiting: "待开始", queued: "已排队", running: "进行中", completed: "已完成", waiting_human: "等你确认", failed: "失败", disabled: "已关闭" } as Record<string, string>)[value] ?? value;
}

function employeeState(value: string) {
  return ({ waiting: "待命", running: "工作中", completed: "已完成", waiting_human: "待确认", failed: "需处理" } as Record<string, string>)[value] ?? value;
}

function eventLabel(type: string) {
  return ({ HANDOFF_COMPLETED: "成果已流转", ARTIFACT_CREATED: "新成果已生成", NODE_COMPLETED: "环节已完成" } as Record<string, string>)[type] ?? type;
}
