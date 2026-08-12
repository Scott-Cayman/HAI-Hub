# AgentHub

AgentHub 是面向营销与线下体验项目的 AI 员工协作平台。用户提交 Brief 后，由 Manager 推荐一份真实可编辑的工作流；画布保存的同一份 `WorkflowDefinition` 会被 Worker 执行，节点产出独立 Artifact，并在人工确认处持久暂停、恢复。

## 已实现闭环

```text
Brief → Manager 项目理解 → 画布调整 → AI 员工执行
      → Artifact 显式流转 → Manager 汇报 → 人工确认
      → 修改 / 重新生成 / 通过 → 正式交付
```

首版包含首页、创建项目、React Flow 工作流画布、三栏项目工作空间、AI 员工中心、员工版本编辑、能力中心、基础管理页、REST API、SSE、PostgreSQL/Drizzle、LangGraph.js + PostgreSQL checkpoint 独立 Worker、对象存储适配和 Docker Compose。

画布连线不是视觉装饰：每条 Edge 的 `sourcePath → targetPath` 会在 Worker 中生成当前节点专属的 `ContextPackage`。员工不会读取整个项目聊天或全部 Artifact；缺失的必需输入会触发节点重试并留下失败快照。模型与图像调用统一写入 `model_usage`。

## 启动

```bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm build
pnpm --filter @agenthub/web start
```

另开一个终端运行 `pnpm --filter @agenthub/worker start`。访问 `http://localhost:3010`。目标服务器由 `deploy/agenthub-web.service` 与 `deploy/agenthub-worker.service` 守护生产进程，使用独立 `agenthub` 系统用户并开机自启。生产默认 `AGENTHUB_RUNTIME_MODE=hybrid`：员工文本任务按员工版本选择 OpenAI 或 Ollama 渠道，当前 Ollama 地址为 `http://192.168.8.151:11434`，默认使用现有 `gemma4:e4b`。图片能力与员工文本模型解耦；未配置 `OPENAI_API_KEY` 时继续生成明确标记的 Mock 图片，配置后通过 Vercel AI SDK 调用 `OPENAI_IMAGE_MODEL`。

员工模型页会实时读取 Ollama 模型列表，并保存 `provider + modelId` 到员工新版本。新项目自动引用员工当前版本，画布重新选择员工时也会同步其版本 ID。Ollama 结构化输出按“JSON Schema → 模型自修复 → 类型安全字段补齐”执行，补齐过的产物会记录 `structuredFallbackApplied`。

当前服务器地址：`http://192.168.9.168:3010`，与 `3011` 上的其他应用完全隔离。仓库也保留了可独立部署的 `compose.yml`。

常用命令：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

## 安全说明

- 模型密钥只读取服务端环境变量，不进入员工 JSON、浏览器或数据库。
- Ollama 通过服务端内网调用，浏览器不直接请求模型服务。
- 上传第一版只接受最大 10MB 的 PDF；文件保存到对象存储适配器，PostgreSQL 只保存元数据。
- 容器内 PostgreSQL 不映射主机端口。
- 外部写能力保留 `riskLevel`，产品规则要求默认进入人工确认。
- Worker 会同时校验能力是否全局启用、是否分配给当前员工版本；管理页配置会真实影响执行。

更多说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [docs/DEMO.md](docs/DEMO.md)。
