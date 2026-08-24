"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bot,
  Cable,
  Check,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Eye,
  FileSearch,
  FileText,
  Image as ImageIcon,
  KeyRound,
  LoaderCircle,
  MessageSquareText,
  Plus,
  RadioTower,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle
} from "lucide-react";
import { ProductPage } from "@/components/app-shell";
import { api } from "@/lib/api";

type Health = { status: string; database: boolean; storage: boolean; worker: boolean; activeWorkerCount: number; runtimeMode: "real"; imageGenerationConfigured: boolean; imageGenerationVerified: boolean; version: string };
type ApiChannel = {
  id: string; key: string; name: string; platform: "openai" | "ollama" | "anthropic" | "gpt_fastapi" | "metaso" | "custom"; capabilities: string[]; baseUrl: string;
  authType: "none" | "bearer" | "x-api-key" | "api-key-header"; authHeaderName?: string | null; secretConfigured: boolean; secretHint?: string | null;
  defaultModel?: string | null; config: Record<string, unknown>; enabled: boolean; isDefault: boolean; lastTestStatus: string; lastTestMode?: string | null;
  lastTestLatencyMs?: number | null; lastTestMessage?: string | null; lastTestedAt?: string | null; updatedAt: string;
};
type ChannelForm = { key: string; name: string; platform: ApiChannel["platform"]; capabilities: string[]; baseUrl: string; authType: ApiChannel["authType"]; authHeaderName: string; apiKey: string; defaultModel: string; textModel: string; visionModel: string; imageModel: string; embeddingModel: string; contextWindow: string; maxOutputTokens: string; temperature: string; timeoutMs: string; imageTimeoutMs: string; gptAgentId: string; structuredAttempts: string; structuredMode: "auto" | "json_schema" | "json_object"; streamStructured: boolean; thinkingType: "default" | "auto" | "enabled" | "disabled"; enabled: boolean; isDefault: boolean; healthPath: string; testPath: string };
type TestCapability = "text" | "vision" | "image" | "embedding" | "rerank" | "audio" | "tools" | "other" | "web_search" | "gpt_web_search" | "gpt_image_generation" | "gpt_file_read" | "gpt_knowledge_retrieval" | "gpt_structured_output";
type TestResult = { status: "success" | "failed"; mode: "connectivity" | "communication"; capability?: TestCapability; latencyMs: number; message: string; detail?: { models?: string[]; statusCode?: number } };

const capabilityOptions = [
  { key: "text", label: "文本", icon: MessageSquareText },
  { key: "vision", label: "视觉理解", icon: Eye },
  { key: "image", label: "图片生成", icon: ImageIcon },
  { key: "embedding", label: "向量嵌入", icon: Database },
  { key: "rerank", label: "重排序", icon: Activity },
  { key: "audio", label: "音频", icon: RadioTower },
  { key: "tools", label: "工具调用", icon: Bot },
  { key: "other", label: "其他 API", icon: Cable },
  { key: "web_search", label: "联网搜索", icon: Search },
  { key: "gpt_web_search", label: "GPT 联网搜索", icon: Search },
  { key: "gpt_image_generation", label: "GPT 图像生成", icon: ImageIcon },
  { key: "gpt_file_read", label: "GPT 文件读取", icon: FileText },
  { key: "gpt_knowledge_retrieval", label: "GPT 知识检索", icon: FileSearch },
  { key: "gpt_structured_output", label: "GPT 结构化输出", icon: Sparkles }
] as const;

const emptyForm: ChannelForm = { key: "", name: "", platform: "openai", capabilities: ["text", "vision", "image"], baseUrl: "https://api.openai.com/v1", authType: "bearer", authHeaderName: "", apiKey: "", defaultModel: "", textModel: "", visionModel: "", imageModel: "", embeddingModel: "", contextWindow: "", maxOutputTokens: "", temperature: "0", timeoutMs: "300000", imageTimeoutMs: "720000", gptAgentId: "", structuredAttempts: "3", structuredMode: "auto", streamStructured: true, thinkingType: "default", enabled: true, isDefault: false, healthPath: "", testPath: "" };

export default function AdminPage() {
  const queryClient = useQueryClient();
  const health = useQuery({ queryKey: ["health"], queryFn: () => api<Health>("/api/health/ready"), refetchInterval: 15_000 });
  const channels = useQuery({ queryKey: ["api-channels"], queryFn: () => api<{ channels: ApiChannel[] }>("/api/api-channels") });
  const [selectedId, setSelectedId] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<{ id: string; value: ChannelForm } | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const activeId = selectedId ?? channels.data?.channels[0]?.id ?? null;
  const selected = useMemo(() => channels.data?.channels.find((item) => item.id === activeId), [activeId, channels.data]);
  const initialForm = activeId === "new" ? emptyForm : selected ? channelToForm(selected) : emptyForm;
  const form = draft?.id === activeId ? draft.value : initialForm;
  const updateForm = (value: ChannelForm) => setDraft({ id: activeId ?? "new", value });
  const selectChannel = (id: string | "new") => { setSelectedId(id); setDraft(null); setTestResult(null); };

  const save = useMutation({
    mutationFn: () => {
      const metadata = form.textModel ? { [form.textModel]: { contextWindow: positiveNumber(form.contextWindow), maxOutputTokens: positiveNumber(form.maxOutputTokens) } } : {};
      const payload = { ...form, defaultModel: form.textModel || form.imageModel || form.visionModel || form.defaultModel || undefined, apiKey: form.apiKey || undefined, config: { ...(selected?.config ?? {}), healthPath: form.healthPath || undefined, testPath: form.testPath || undefined, agentId: form.platform === "gpt_fastapi" ? form.gptAgentId.trim() || undefined : undefined, contextWindow: positiveNumber(form.contextWindow), maxOutputTokens: positiveNumber(form.maxOutputTokens), temperature: finiteNumber(form.temperature, 0), timeoutMs: positiveNumber(form.timeoutMs), imageTimeoutMs: positiveNumber(form.imageTimeoutMs), structuredAttempts: positiveNumber(form.structuredAttempts), structuredMode: form.structuredMode, streamStructured: form.streamStructured, thinkingType: form.thinkingType === "default" ? undefined : form.thinkingType, modelMetadata: { ...(isRecord(selected?.config.modelMetadata) ? selected.config.modelMetadata : {}), ...metadata }, models: { text: form.textModel || undefined, vision: form.visionModel || form.textModel || undefined, image: form.imageModel || undefined, embedding: form.embeddingModel || undefined } } };
      return activeId === "new" ? api<ApiChannel>("/api/api-channels", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }) : api<ApiChannel>(`/api/api-channels/${activeId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    },
    onSuccess: (item) => { setSelectedId(item.id); setDraft({ id: item.id, value: channelToForm(item) }); queryClient.invalidateQueries({ queryKey: ["api-channels"] }); queryClient.invalidateQueries({ queryKey: ["model-catalog"] }); }
  });
  const test = useMutation({
    mutationFn: ({ mode, capability }: { mode: TestResult["mode"]; capability?: TestCapability }) => api<TestResult>(`/api/api-channels/${activeId}/test`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode, capability }) }),
    onSuccess: (result) => { setTestResult(result); queryClient.invalidateQueries({ queryKey: ["api-channels"] }); }
  });
  const remove = useMutation({
    mutationFn: () => api<void>(`/api/api-channels/${activeId}`, { method: "DELETE" }),
    onSuccess: () => { setSelectedId(null); setTestResult(null); queryClient.invalidateQueries({ queryKey: ["api-channels"] }); }
  });
  const clearKey = useMutation({
    mutationFn: () => api<ApiChannel>(`/api/api-channels/${activeId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ clearApiKey: true }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-channels"] })
  });

  const data = health.data;
  const channelList = channels.data?.channels ?? [];
  const onlineCount = channelList.filter((item) => item.lastTestStatus === "success" && item.enabled).length;
  const configuredCount = channelList.filter((item) => item.secretConfigured || item.authType === "none").length;

  return (
    <ProductPage>
      <div className="page-wrap api-console-page">
        <header className="page-heading api-console-heading">
          <div><p className="eyebrow">CENTRAL API GOVERNANCE</p><h1>API 控制台</h1><p>统一管理模型、图片、向量与未来外部服务的地址、凭证、能力范围和通信验证。</p></div>
          <div className="api-console-actions"><span className={`status-pill ${data?.status === "ready" ? "ready" : ""}`}><i /> {data?.status === "ready" ? "系统可用" : "正在检查"}</span><button className="reference-primary" onClick={() => selectChannel("new")}><Plus size={16} /> 新增 API 渠道</button></div>
        </header>

        <section className="api-console-overview">
          <article><span><Cable size={20} /></span><div><strong>{channelList.length}</strong><small>已登记渠道</small></div><p>所有新平台都从渠道注册开始</p></article>
          <article><span><KeyRound size={20} /></span><div><strong>{configuredCount}</strong><small>凭证已就绪</small></div><p>密钥加密保存，仅显示末四位</p></article>
          <article><span><RadioTower size={20} /></span><div><strong>{onlineCount}</strong><small>最近验证通过</small></div><p>区分连通、鉴权与真实通信</p></article>
          <article><span><ShieldCheck size={20} /></span><div><strong>AES-256</strong><small>服务端加密</small></div><p>运行时解密，不进入日志与快照</p></article>
        </section>

        <div className="api-console-layout">
          <aside className="api-channel-directory surface">
            <header><div><h2>渠道注册表</h2><p>按平台与能力统一归档</p></div><span>{channelList.length}</span></header>
            <div className="api-channel-list">
              {channels.isLoading && <div className="loading-shimmer" />}
              {channelList.map((channel) => <ChannelCard channel={channel} active={activeId === channel.id} onClick={() => selectChannel(channel.id)} key={channel.id} />)}
              {!channels.isLoading && !channelList.length && <button className="api-channel-empty" onClick={() => selectChannel("new")}><Plus size={19} /><strong>登记第一个 API</strong><span>OpenAI、Ollama、Anthropic 或自定义 REST</span></button>}
            </div>
            <footer><ShieldCheck size={14} /> API Key 不会通过接口返回浏览器</footer>
          </aside>

          <main className="api-channel-editor surface">
            <header>
              <div><span className={`api-platform-mark platform-${form.platform}`}><PlatformIcon platform={form.platform} /></span><div><p>{activeId === "new" ? "NEW CHANNEL" : platformLabel(form.platform)}</p><h2>{activeId === "new" ? "登记新的 API 渠道" : selected?.name ?? "选择渠道"}</h2></div></div>
              {activeId !== "new" && selected && <span className={`channel-test-state state-${selected.lastTestStatus}`}><i /> {testStatusLabel(selected.lastTestStatus)}</span>}
            </header>
            <div className="api-editor-scroll">
              <section className="api-form-section">
                <div className="api-section-title"><span>01</span><div><h3>渠道身份</h3><p>用于平台归档、运行时路由和审计记录。</p></div></div>
                <div className="api-form-grid">
                  <label>显示名称<input value={form.name} onChange={(event) => updateForm({ ...form, name: event.target.value })} placeholder="例如：公司 OpenAI 中转" /></label>
                  <label>渠道标识<input value={form.key} onChange={(event) => updateForm({ ...form, key: slug(event.target.value) })} placeholder="company-openai" /><small>小写字母、数字和连字符，保存后用于系统引用</small></label>
                  <label>平台<select value={form.platform} onChange={(event) => changePlatform(event.target.value as ChannelForm["platform"], form, updateForm)}><option value="openai">OpenAI 兼容</option><option value="ollama">Ollama</option><option value="anthropic">Anthropic</option><option value="gpt_fastapi">GPT-FastAPI</option><option value="metaso">秘塔 AI 搜索</option><option value="custom">自定义 REST API</option></select></label>
                  <label>默认回退模型<input value={form.defaultModel} onChange={(event) => updateForm({ ...form, defaultModel: event.target.value })} placeholder={form.platform === "ollama" ? "gemma4:26b" : "未单独配置能力时使用"} /></label>
                </div>
              </section>

              <section className="api-form-section">
                <div className="api-section-title"><span>02</span><div><h3>地址与凭证</h3><p>凭证只提交到服务端；留空表示保留现有密钥。</p></div></div>
                <div className="api-form-grid">
                  <label className="span-2">Base URL<input value={form.baseUrl} onChange={(event) => updateForm({ ...form, baseUrl: event.target.value })} placeholder="https://api.example.com/v1" /></label>
                  <label>鉴权方式<select value={form.authType} onChange={(event) => updateForm({ ...form, authType: event.target.value as ChannelForm["authType"] })}><option value="none">无需鉴权</option><option value="bearer">Authorization: Bearer</option><option value="x-api-key">x-api-key</option><option value="api-key-header">自定义请求头</option></select></label>
                  {form.authType === "api-key-header" ? <label>请求头名称<input value={form.authHeaderName} onChange={(event) => updateForm({ ...form, authHeaderName: event.target.value })} placeholder="X-API-Key" /></label> : <div className="api-credential-state"><span><KeyRound size={16} /></span><div><strong>{selected?.secretConfigured ? selected.secretHint ?? "已配置" : form.authType === "none" ? "无需密钥" : "尚未配置"}</strong><small>浏览器不可读取原始值</small></div></div>}
                  {form.authType !== "none" && <label className="span-2 api-key-field">API Key<input type="password" autoComplete="new-password" value={form.apiKey} onChange={(event) => updateForm({ ...form, apiKey: event.target.value })} placeholder={selected?.secretConfigured ? "输入新密钥以替换；留空则保留" : "粘贴平台 API Key"} />{selected?.secretConfigured && <button type="button" onClick={() => { if (window.confirm("确定清除该渠道保存的 API Key 吗？")) clearKey.mutate(); }}>清除已保存密钥</button>}</label>}
                </div>
              </section>

              <section className="api-form-section">
                <div className="api-section-title"><span>03</span><div><h3>能力声明</h3><p>员工和工作流只能把任务路由到声明了对应能力的渠道。</p></div></div>
                <div className="api-capability-picker">{capabilityOptions.map(({ key, label, icon: Icon }) => <button type="button" className={form.capabilities.includes(key) ? "is-selected" : ""} onClick={() => updateForm({ ...form, capabilities: toggleValue(form.capabilities, key) })} key={key}><Icon size={17} /><span>{label}</span><i>{form.capabilities.includes(key) && <Check size={12} />}</i></button>)}</div>
                <div className="api-form-grid api-model-map">
                  {form.capabilities.includes("text") && <label>文本模型<input value={form.textModel} onChange={(event) => updateForm({ ...form, textModel: event.target.value })} placeholder={form.platform === "ollama" ? "gemma4:26b" : "gpt-4.1 / 兼容模型 ID"} /><small>用于 PM、员工任务和结构化输出</small></label>}
                  {form.capabilities.includes("vision") && <label>视觉理解模型<input value={form.visionModel} onChange={(event) => updateForm({ ...form, visionModel: event.target.value })} placeholder="留空则复用文本模型" /><small>用于图片理解与多模态输入</small></label>}
                  {form.capabilities.includes("image") && <label>图片生成模型<input value={form.imageModel} onChange={(event) => updateForm({ ...form, imageModel: event.target.value })} placeholder="gpt-image-1-mini" /><small>用于 /images/generations 真实出图</small></label>}
                  {form.capabilities.includes("embedding") && <label>向量嵌入模型<input value={form.embeddingModel} onChange={(event) => updateForm({ ...form, embeddingModel: event.target.value })} placeholder="text-embedding-3-small" /><small>用于知识库与语义检索</small></label>}
                </div>
                {form.platform === "gpt_fastapi" && <div className="api-form-grid api-advanced-grid"><label>远端 Agent ID<input value={form.gptAgentId} onChange={(event) => updateForm({ ...form, gptAgentId: event.target.value.trimStart() })} placeholder="例如 agenthub-connector" /><small>多智能体 Project Token 必填；必须先在 GPT-FastAPI 中创建并授权</small></label><label>图片任务超时（毫秒）<input type="number" min="60000" value={form.imageTimeoutMs} onChange={(event) => updateForm({ ...form, imageTimeoutMs: event.target.value })} /><small>包含排队和图片生成时间，建议不少于 720000</small></label><label>会话/文件超时（毫秒）<input type="number" min="1000" value={form.timeoutMs} onChange={(event) => updateForm({ ...form, timeoutMs: event.target.value })} /><small>文本、文件读取和结构化输出的客户端等待时间</small></label></div>}
                {form.capabilities.includes("text") && <div className="api-form-grid api-advanced-grid"><label>上下文窗口（Token）<input type="number" min="1" value={form.contextWindow} onChange={(event) => updateForm({ ...form, contextWindow: event.target.value })} placeholder="例如 1048576" /><small>仅用于展示与运行时预算判断</small></label><label>最大输出（Token）<input type="number" min="1" value={form.maxOutputTokens} onChange={(event) => updateForm({ ...form, maxOutputTokens: event.target.value })} placeholder="例如 393216" /><small>节点仍可按任务设置更小上限</small></label><label>结构化输出模式<select value={form.structuredMode} onChange={(event) => updateForm({ ...form, structuredMode: event.target.value as ChannelForm["structuredMode"] })}><option value="auto">自动适配</option><option value="json_schema">原生 JSON Schema</option><option value="json_object">JSON Object</option></select><small>火山方舟等兼容渠道可显式启用原生约束</small></label><label>结构化返回<select value={form.streamStructured ? "stream" : "batch"} onChange={(event) => updateForm({ ...form, streamStructured: event.target.value === "stream" })}><option value="stream">实时流式（推荐）</option><option value="batch">完成后整包返回</option></select><small>流式模式可显示首字节、思考与生成进度</small></label><label>思考模式<select value={form.thinkingType} onChange={(event) => updateForm({ ...form, thinkingType: event.target.value as ChannelForm["thinkingType"] })}><option value="default">模型默认</option><option value="auto">自动判断</option><option value="enabled">开启深度思考</option><option value="disabled">关闭深度思考</option></select><small>长篇结构化生产可关闭思考以缩短首字节时间</small></label><label>温度<input type="number" min="0" max="2" step="0.1" value={form.temperature} onChange={(event) => updateForm({ ...form, temperature: event.target.value })} /><small>结构化任务建议 0–0.2</small></label><label>请求超时（毫秒）<input type="number" min="1000" value={form.timeoutMs} onChange={(event) => updateForm({ ...form, timeoutMs: event.target.value })} /><small>长方案生成建议 600000–900000</small></label><label>结构校验尝试次数<input type="number" min="2" max="4" value={form.structuredAttempts} onChange={(event) => updateForm({ ...form, structuredAttempts: event.target.value })} /><small>首次生成加自动定向修复，总计 2–4 次</small></label></div>}
                {selected && Array.isArray(selected.config.discoveredModels) && selected.config.discoveredModels.length > 0 && <div className="api-discovered-models"><header><div><strong>已同步模型目录</strong><small>连接验证后从平台返回，员工模型选择器与此目录保持同步</small></div><span>{selected.config.discoveredModels.length}</span></header><div>{selected.config.discoveredModels.filter((model): model is string => typeof model === "string").map((model) => <span className={model === form.textModel || model === form.visionModel || model === form.imageModel || model === form.embeddingModel ? "is-configured" : ""} key={model}>{model}</span>)}</div></div>}
                {form.platform === "custom" && <div className="api-form-grid api-advanced-grid"><label>健康检查路径<input value={form.healthPath} onChange={(event) => updateForm({ ...form, healthPath: event.target.value })} placeholder="/health" /></label><label>通信测试路径<input value={form.testPath} onChange={(event) => updateForm({ ...form, testPath: event.target.value })} placeholder="/v1/ping" /></label></div>}
                <div className="api-switch-row"><label><button type="button" className={`switch ${form.enabled ? "is-on" : ""}`} onClick={() => updateForm({ ...form, enabled: !form.enabled })}><i /></button><span><strong>启用渠道</strong><small>关闭后不参与运行时路由</small></span></label><label><button type="button" className={`switch ${form.isDefault ? "is-on" : ""}`} onClick={() => updateForm({ ...form, isDefault: !form.isDefault })}><i /></button><span><strong>设为优先渠道</strong><small>相同平台和能力优先使用</small></span></label></div>
              </section>
            </div>
            <footer className="api-editor-footer">
              {activeId !== "new" && <button className="api-delete-button" disabled={remove.isPending} onClick={() => { if (window.confirm("确定删除这个 API 渠道吗？该操作会写入审计记录。")) remove.mutate(); }}><Trash2 size={15} /> 删除</button>}
              <span />
              {(save.error || clearKey.error) && <p>{save.error?.message ?? clearKey.error?.message}</p>}
              <button className="reference-primary" disabled={!form.name || !form.key || !form.baseUrl || !form.capabilities.length || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} 保存渠道</button>
            </footer>
          </main>

          <aside className="api-test-panel surface">
            <header><span><RadioTower size={19} /></span><div><h2>连接与通信验证</h2><p>保存后可执行两级测试</p></div></header>
            {activeId === "new" || !selected ? <div className="api-test-empty"><Cable size={24} /><p>先保存渠道，再验证服务连接。</p></div> : <>
              <div className="api-endpoint-preview"><p>当前目标</p><strong>{selected.baseUrl}</strong><span>{selected.defaultModel || "未指定测试模型"}</span></div>
              <button className="api-test-button" disabled={test.isPending} onClick={() => test.mutate({ mode: "connectivity" })}><span><Activity size={18} /></span><div><strong>连接、鉴权与模型同步</strong><small>验证地址和 API Key，并同步平台模型目录</small></div></button>
              {selected.capabilities.includes("text") && <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability: "text" })}><span><MessageSquareText size={18} /></span><div><strong>真实文本通信</strong><small>使用配置的文本模型完成最小响应</small></div></button>}
              {selected.capabilities.includes("vision") && <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability: "vision" })}><span><Eye size={18} /></span><div><strong>真实视觉理解</strong><small>提交最小图片，验证多模态模型响应</small></div></button>}
              {selected.capabilities.includes("image") && <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability: "image" })}><span><ImageIcon size={18} /></span><div><strong>真实图片通信</strong><small>调用图片模型生成最小测试图，可能产生少量费用</small></div></button>}
              {selected.capabilities.includes("embedding") && <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability: "embedding" })}><span><Database size={18} /></span><div><strong>真实向量通信</strong><small>验证嵌入模型和向量返回结构</small></div></button>}
              {selected.capabilities.includes("web_search") && <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability: "web_search" })}><span><Search size={18} /></span><div><strong>真实联网搜索</strong><small>调用秘塔搜索并验证正文与来源返回</small></div></button>}
              {selected.capabilities.filter(isGptTestCapability).map((capability) => <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate({ mode: "communication", capability })} key={capability}><span><Bot size={18} /></span><div><strong>{capabilityLabel(capability)}真实通信</strong><small>{gptTestDescription(capability)}</small></div></button>)}
              {test.isPending && <div className="api-test-running"><LoaderCircle className="spin" size={18} /><span>正在等待平台响应…</span></div>}
              {(testResult || selected.lastTestedAt) && <TestReport result={testResult} channel={selected} />}
              {test.error && <div className="api-test-report is-failed"><XCircle size={18} /><div><strong>测试请求失败</strong><p>{test.error.message}</p></div></div>}
              <div className="api-test-policy"><ShieldCheck size={15} /><p>测试响应只保留状态、耗时和脱敏摘要，不保存模型正文或密钥。</p></div>
            </>}
            <section className="api-system-mini"><h3>基础服务</h3><HealthRow icon={Database} label="PostgreSQL" ok={data?.database} /><HealthRow icon={Server} label={`Workflow Worker${data?.activeWorkerCount ? ` (${data.activeWorkerCount})` : ""}`} ok={data?.worker} /><HealthRow icon={ImageIcon} label={data?.imageGenerationConfigured ? "图片能力 · 已配置" : "图片能力"} ok={data?.imageGenerationVerified} /><footer>AgentHub {data?.version ?? "1.3.0"} · {data?.runtimeMode ?? "real"}</footer></section>
          </aside>
        </div>
      </div>
    </ProductPage>
  );
}

function ChannelCard({ channel, active, onClick }: { channel: ApiChannel; active: boolean; onClick: () => void }) {
  return <button className={`api-channel-card ${active ? "is-active" : ""}`} onClick={onClick}><span className={`api-platform-mark platform-${channel.platform}`}><PlatformIcon platform={channel.platform} /></span><div><header><strong>{channel.name}</strong>{channel.isDefault && <i>优先</i>}</header><p>{channel.baseUrl}</p><footer>{channel.capabilities.slice(0, 3).map((item) => <span key={item}>{capabilityLabel(item)}</span>)}{channel.capabilities.length > 3 && <span>+{channel.capabilities.length - 3}</span>}</footer></div><i className={`api-channel-dot state-${channel.enabled ? channel.lastTestStatus : "disabled"}`} /></button>;
}
function PlatformIcon({ platform }: { platform: ApiChannel["platform"] }) { if (platform === "ollama") return <Server size={19} />; if (platform === "anthropic") return <Cpu size={19} />; if (platform === "gpt_fastapi") return <Bot size={19} />; if (platform === "metaso") return <Search size={19} />; if (platform === "custom") return <Cable size={19} />; return <Cloud size={19} />; }
function TestReport({ result, channel }: { result: TestResult | null; channel: ApiChannel }) { const success = result ? result.status === "success" : channel.lastTestStatus === "success"; return <div className={`api-test-report ${success ? "is-success" : "is-failed"}`}>{success ? <CheckCircle2 size={18} /> : <XCircle size={18} />}<div><strong>{success ? "验证通过" : "验证失败"}</strong><p>{result?.message ?? channel.lastTestMessage}</p><small>{result?.latencyMs ?? channel.lastTestLatencyMs ?? 0} ms · {result?.mode === "communication" || channel.lastTestMode?.startsWith("communication") ? `真实${result?.capability === "image" ? "图片" : "文本"}通信` : "连接鉴权"}</small>{result?.detail?.models?.length ? <div>{result.detail.models.slice(0, 5).map((model) => <span key={model}>{model}</span>)}</div> : null}</div></div>; }
function HealthRow({ icon: Icon, label, ok }: { icon: typeof Database; label: string; ok: boolean | undefined }) { return <div><span><Icon size={14} />{label}</span><strong className={ok ? "health-ok" : "health-wait"}>{ok ? "正常" : "检查中"}</strong></div>; }
function platformLabel(value: ApiChannel["platform"]) { return ({ openai: "OPENAI COMPATIBLE", ollama: "OLLAMA LOCAL", anthropic: "ANTHROPIC", gpt_fastapi: "GPT-FASTAPI", metaso: "METASO SEARCH", custom: "CUSTOM REST API" } as const)[value]; }
function testStatusLabel(value: string) { return ({ success: "最近验证通过", failed: "最近验证失败", untested: "尚未验证" } as Record<string, string>)[value] ?? value; }
function capabilityLabel(value: string) { return capabilityOptions.find((item) => item.key === value)?.label ?? value; }
function isGptTestCapability(value: string): value is Extract<TestCapability, `gpt_${string}`> { return value.startsWith("gpt_"); }
function gptTestDescription(value: Extract<TestCapability, `gpt_${string}`>) { return ({ gpt_web_search: "创建独立会话并核验公开来源 URL", gpt_image_generation: "真实生成最小测试图并校验图片字节", gpt_file_read: "上传测试附件并校验读取标记", gpt_knowledge_retrieval: "从测试资料中检索唯一标记", gpt_structured_output: "调用 Responses 并校验 JSON 字段" } as const)[value]; }
function toggleValue(values: string[], value: string) { return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]; }
function slug(value: string) { return value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64); }
function channelToForm(channel: ApiChannel): ChannelForm { const models = isRecord(channel.config.models) ? channel.config.models : {}; const model = (key: string) => typeof models[key] === "string" ? String(models[key]) : ""; const textModel = model("text") || (channel.capabilities.includes("text") ? channel.defaultModel ?? "" : ""); const metadata = isRecord(channel.config.modelMetadata) && isRecord(channel.config.modelMetadata[textModel]) ? channel.config.modelMetadata[textModel] : {}; const structuredMode = channel.config.structuredMode === "json_schema" || channel.config.structuredMode === "json_object" ? channel.config.structuredMode : "auto"; const thinkingType = channel.config.thinkingType === "auto" || channel.config.thinkingType === "enabled" || channel.config.thinkingType === "disabled" ? channel.config.thinkingType : "default"; return { key: channel.key, name: channel.name, platform: channel.platform, capabilities: channel.capabilities, baseUrl: channel.baseUrl, authType: channel.authType, authHeaderName: channel.authHeaderName ?? "", apiKey: "", defaultModel: channel.defaultModel ?? "", textModel, visionModel: model("vision"), imageModel: model("image") || (channel.capabilities.includes("image") ? channel.defaultModel ?? "" : ""), embeddingModel: model("embedding"), contextWindow: stringNumber(metadata.contextWindow ?? channel.config.contextWindow), maxOutputTokens: stringNumber(metadata.maxOutputTokens ?? channel.config.maxOutputTokens), temperature: stringNumber(channel.config.temperature, "0"), timeoutMs: stringNumber(channel.config.timeoutMs, "300000"), imageTimeoutMs: stringNumber(channel.config.imageTimeoutMs, "720000"), gptAgentId: String(channel.config.agentId ?? ""), structuredAttempts: stringNumber(channel.config.structuredAttempts, "3"), structuredMode, streamStructured: channel.config.streamStructured !== false, thinkingType, enabled: channel.enabled, isDefault: channel.isDefault, healthPath: String(channel.config.healthPath ?? ""), testPath: String(channel.config.testPath ?? "") }; }
function changePlatform(platform: ChannelForm["platform"], form: ChannelForm, setForm: (value: ChannelForm) => void) { const defaults = platform === "ollama" ? { baseUrl: "http://127.0.0.1:11434", authType: "none" as const } : platform === "anthropic" ? { baseUrl: "https://api.anthropic.com/v1", authType: "x-api-key" as const } : platform === "gpt_fastapi" ? { baseUrl: "http://192.168.10.48:3061", authType: "bearer" as const } : platform === "metaso" ? { baseUrl: "https://metaso.cn", authType: "bearer" as const } : platform === "custom" ? { baseUrl: "https://", authType: "bearer" as const } : { baseUrl: "https://api.openai.com/v1", authType: "bearer" as const }; setForm({ ...form, platform, ...defaults, ...(platform === "gpt_fastapi" ? { key: form.key || "gpt-fastapi", name: form.name || "GPT-FastAPI", capabilities: ["gpt_web_search", "gpt_image_generation", "gpt_file_read", "gpt_knowledge_retrieval", "gpt_structured_output"], defaultModel: "catgpt-browser", textModel: "", visionModel: "", imageModel: "", embeddingModel: "" } : platform === "metaso" ? { key: form.key || "metaso-web-search", name: form.name || "秘塔 AI 搜索", capabilities: ["web_search"], defaultModel: "", textModel: "", visionModel: "", imageModel: "", embeddingModel: "" } : {}) }); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function positiveNumber(value: string) { const parsed = Number(value); return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined; }
function finiteNumber(value: string, fallback: number) { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : fallback; }
function stringNumber(value: unknown, fallback = "") { return typeof value === "number" && Number.isFinite(value) ? String(value) : fallback; }
