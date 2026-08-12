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
  Image as ImageIcon,
  KeyRound,
  LoaderCircle,
  MessageSquareText,
  Plus,
  RadioTower,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle
} from "lucide-react";
import { ProductPage } from "@/components/app-shell";
import { api } from "@/lib/api";

type Health = { status: string; database: boolean; storage: boolean; runtimeMode: "mock" | "real" | "hybrid"; imageGenerationConfigured: boolean; version: string };
type ApiChannel = {
  id: string; key: string; name: string; platform: "openai" | "ollama" | "anthropic" | "custom"; capabilities: string[]; baseUrl: string;
  authType: "none" | "bearer" | "x-api-key" | "api-key-header"; authHeaderName?: string | null; secretConfigured: boolean; secretHint?: string | null;
  defaultModel?: string | null; config: Record<string, unknown>; enabled: boolean; isDefault: boolean; lastTestStatus: string; lastTestMode?: string | null;
  lastTestLatencyMs?: number | null; lastTestMessage?: string | null; lastTestedAt?: string | null; updatedAt: string;
};
type ChannelForm = { key: string; name: string; platform: ApiChannel["platform"]; capabilities: string[]; baseUrl: string; authType: ApiChannel["authType"]; authHeaderName: string; apiKey: string; defaultModel: string; enabled: boolean; isDefault: boolean; healthPath: string; testPath: string };
type TestResult = { status: "success" | "failed"; mode: "connectivity" | "communication"; latencyMs: number; message: string; detail?: { models?: string[]; statusCode?: number } };

const capabilityOptions = [
  { key: "text", label: "文本", icon: MessageSquareText },
  { key: "vision", label: "视觉理解", icon: Eye },
  { key: "image", label: "图片生成", icon: ImageIcon },
  { key: "embedding", label: "向量嵌入", icon: Database },
  { key: "rerank", label: "重排序", icon: Activity },
  { key: "audio", label: "音频", icon: RadioTower },
  { key: "tools", label: "工具调用", icon: Bot },
  { key: "other", label: "其他 API", icon: Cable }
] as const;

const emptyForm: ChannelForm = { key: "", name: "", platform: "openai", capabilities: ["text"], baseUrl: "https://api.openai.com/v1", authType: "bearer", authHeaderName: "", apiKey: "", defaultModel: "", enabled: true, isDefault: false, healthPath: "", testPath: "" };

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
      const payload = { ...form, apiKey: form.apiKey || undefined, config: { healthPath: form.healthPath || undefined, testPath: form.testPath || undefined } };
      return activeId === "new" ? api<ApiChannel>("/api/api-channels", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }) : api<ApiChannel>(`/api/api-channels/${activeId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    },
    onSuccess: (item) => { setSelectedId(item.id); setDraft({ id: item.id, value: channelToForm(item) }); queryClient.invalidateQueries({ queryKey: ["api-channels"] }); queryClient.invalidateQueries({ queryKey: ["model-catalog"] }); }
  });
  const test = useMutation({
    mutationFn: (mode: TestResult["mode"]) => api<TestResult>(`/api/api-channels/${activeId}/test`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) }),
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
                  <label>平台<select value={form.platform} onChange={(event) => changePlatform(event.target.value as ChannelForm["platform"], form, updateForm)}><option value="openai">OpenAI 兼容</option><option value="ollama">Ollama</option><option value="anthropic">Anthropic</option><option value="custom">自定义 REST API</option></select></label>
                  <label>默认测试模型<input value={form.defaultModel} onChange={(event) => updateForm({ ...form, defaultModel: event.target.value })} placeholder={form.platform === "ollama" ? "gemma4:26b" : "模型 ID"} /></label>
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
              <button className="api-test-button" disabled={test.isPending} onClick={() => test.mutate("connectivity")}><span><Activity size={18} /></span><div><strong>连接与鉴权</strong><small>验证地址、网络和 API Key，不产生模型输出</small></div></button>
              <button className="api-test-button is-billable" disabled={test.isPending} onClick={() => test.mutate("communication")}><span><Sparkles size={18} /></span><div><strong>真实最小通信</strong><small>调用测试模型；图片渠道可能产生少量费用</small></div></button>
              {test.isPending && <div className="api-test-running"><LoaderCircle className="spin" size={18} /><span>正在等待平台响应…</span></div>}
              {(testResult || selected.lastTestedAt) && <TestReport result={testResult} channel={selected} />}
              {test.error && <div className="api-test-report is-failed"><XCircle size={18} /><div><strong>测试请求失败</strong><p>{test.error.message}</p></div></div>}
              <div className="api-test-policy"><ShieldCheck size={15} /><p>测试响应只保留状态、耗时和脱敏摘要，不保存模型正文或密钥。</p></div>
            </>}
            <section className="api-system-mini"><h3>基础服务</h3><HealthRow icon={Database} label="PostgreSQL" ok={data?.database} /><HealthRow icon={Server} label="Workflow Worker" ok={data?.status === "ready"} /><HealthRow icon={ImageIcon} label="图片能力" ok={data?.imageGenerationConfigured} /><footer>AgentHub {data?.version ?? "1.2.0"} · {data?.runtimeMode ?? "hybrid"}</footer></section>
          </aside>
        </div>
      </div>
    </ProductPage>
  );
}

function ChannelCard({ channel, active, onClick }: { channel: ApiChannel; active: boolean; onClick: () => void }) {
  return <button className={`api-channel-card ${active ? "is-active" : ""}`} onClick={onClick}><span className={`api-platform-mark platform-${channel.platform}`}><PlatformIcon platform={channel.platform} /></span><div><header><strong>{channel.name}</strong>{channel.isDefault && <i>优先</i>}</header><p>{channel.baseUrl}</p><footer>{channel.capabilities.slice(0, 3).map((item) => <span key={item}>{capabilityLabel(item)}</span>)}{channel.capabilities.length > 3 && <span>+{channel.capabilities.length - 3}</span>}</footer></div><i className={`api-channel-dot state-${channel.enabled ? channel.lastTestStatus : "disabled"}`} /></button>;
}
function PlatformIcon({ platform }: { platform: ApiChannel["platform"] }) { if (platform === "ollama") return <Server size={19} />; if (platform === "anthropic") return <Cpu size={19} />; if (platform === "custom") return <Cable size={19} />; return <Cloud size={19} />; }
function TestReport({ result, channel }: { result: TestResult | null; channel: ApiChannel }) { const success = result ? result.status === "success" : channel.lastTestStatus === "success"; return <div className={`api-test-report ${success ? "is-success" : "is-failed"}`}>{success ? <CheckCircle2 size={18} /> : <XCircle size={18} />}<div><strong>{success ? "验证通过" : "验证失败"}</strong><p>{result?.message ?? channel.lastTestMessage}</p><small>{result?.latencyMs ?? channel.lastTestLatencyMs ?? 0} ms · {result?.mode === "communication" || channel.lastTestMode === "communication" ? "真实通信" : "连接鉴权"}</small>{result?.detail?.models?.length ? <div>{result.detail.models.slice(0, 5).map((model) => <span key={model}>{model}</span>)}</div> : null}</div></div>; }
function HealthRow({ icon: Icon, label, ok }: { icon: typeof Database; label: string; ok: boolean | undefined }) { return <div><span><Icon size={14} />{label}</span><strong className={ok ? "health-ok" : "health-wait"}>{ok ? "正常" : "检查中"}</strong></div>; }
function platformLabel(value: ApiChannel["platform"]) { return ({ openai: "OPENAI COMPATIBLE", ollama: "OLLAMA LOCAL", anthropic: "ANTHROPIC", custom: "CUSTOM REST API" } as const)[value]; }
function testStatusLabel(value: string) { return ({ success: "最近验证通过", failed: "最近验证失败", untested: "尚未验证" } as Record<string, string>)[value] ?? value; }
function capabilityLabel(value: string) { return capabilityOptions.find((item) => item.key === value)?.label ?? value; }
function toggleValue(values: string[], value: string) { return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]; }
function slug(value: string) { return value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64); }
function channelToForm(channel: ApiChannel): ChannelForm { return { key: channel.key, name: channel.name, platform: channel.platform, capabilities: channel.capabilities, baseUrl: channel.baseUrl, authType: channel.authType, authHeaderName: channel.authHeaderName ?? "", apiKey: "", defaultModel: channel.defaultModel ?? "", enabled: channel.enabled, isDefault: channel.isDefault, healthPath: String(channel.config.healthPath ?? ""), testPath: String(channel.config.testPath ?? "") }; }
function changePlatform(platform: ChannelForm["platform"], form: ChannelForm, setForm: (value: ChannelForm) => void) { const defaults = platform === "ollama" ? { baseUrl: "http://127.0.0.1:11434", authType: "none" as const } : platform === "anthropic" ? { baseUrl: "https://api.anthropic.com/v1", authType: "x-api-key" as const } : platform === "custom" ? { baseUrl: "https://", authType: "bearer" as const } : { baseUrl: "https://api.openai.com/v1", authType: "bearer" as const }; setForm({ ...form, platform, ...defaults }); }
