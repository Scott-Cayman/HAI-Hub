# Architecture

```text
Next.js Web / REST / SSE
          │
          ▼
AgentOS Domain + Zod Schema
          │
          ▼
WorkflowRuntimeAdapter / LangGraph StateGraph
          │
          ▼
PostgreSQL Source of Truth ◀── Worker Polling / SKIP LOCKED
 Business Tables + Checkpoint        │
          │                          ├─ Model Router
          │                          ├─ Capability Registry
          │                          └─ Object Storage Adapter
          ▼
Workflow Version / Run Event / Artifact / Human Decision
```

`workflow_versions.definition` 是运行时权威 JSON；`workflow_nodes` 和 `workflow_edges` 是同一事务维护的查询投影。React Flow 只是 Definition 的视图，Runtime 直接解析同一份 Zod 类型。

Edge Mapping 是真实的数据契约。Worker 只把映射后的 `ContextPackage` 交给员工，NodeRun 的 `input_snapshot` 保存该包；Artifact 的 `input_artifact_ids` 和 `supersedes_artifact_id` 记录血缘与版本替代。模型和图片调用写入 `model_usage`，工作空间展示本次运行的调用次数与图片数量。

模型路由以员工版本为准。`ai_employee_versions.model_policy_id` 指向包含 `provider`、`model_id` 与非敏感参数的策略记录；NodeRun 再保存实际执行快照。OpenAI 使用 Vercel AI SDK，Ollama 使用原生 `/api/chat`，支持关闭 thinking、JSON Schema、token/延迟审计和结构化修复。模型选择界面通过服务端 `/api/model-catalog` 实时读取 Ollama `/api/tags`，嵌入与重排模型会显示但不可选为员工主模型。

运行采用 PostgreSQL 队列和 `FOR UPDATE SKIP LOCKED`，不引入 Redis。Web 与 Worker 通过持久化 `run_events` 解耦；SSE 支持历史回放与 `Last-Event-ID`。

LangGraph 被限制在 `WorkflowRuntimeAdapter` 边界，产品 Domain 不引用其类型。当前单机 MVP 使用 LangGraph PostgreSQL checkpointer 保存执行状态；AgentHub 业务表保存 Run、NodeRun、HumanDecision、Artifact 与审计事件。未来可在不改 UI/Domain 的前提下替换为 Temporal adapter。
