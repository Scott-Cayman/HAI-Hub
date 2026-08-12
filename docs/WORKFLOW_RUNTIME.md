# Workflow Runtime

Worker 通过 `LangGraphRuntimeAdapter` 编译发布后的 AgentOS `WorkflowDefinition`。LangGraph `StateGraph` 负责节点推进、按节点策略重试、checkpoint、interrupt、resume 和反馈回跳；`PostgresSaver` 将检查点写入独立的 `agenthub_runtime` schema。

产品业务表仍是 Artifact、员工版本、能力配置和审计事件的事实源。每个节点先写 `NODE_STARTED`，完成后保存独立 Artifact 与 `NODE_COMPLETED`；LangGraph 类型不会泄漏到 AgentOS Domain 或 Web。

`brief`、视觉整理、Manager 汇报以及画布中新建的普通 `agent_task` / `manager` / `merge` 节点都会调用节点绑定的员工模型。普通节点使用统一结构化 `agent_output` Schema；只有 `deliverable` 是确定性的归档节点。每次真实调用均写入 Model Usage，模型返回不满足 Schema 时会记录 `structuredFallbackApplied`。

每个节点执行前，Worker 根据入边和节点 `inputBindings` 构造显式 `ContextPackage`：

```text
上游 NodeRun / Artifact
  → Edge sourcePath
  → targetPath
  → 当前节点 inputs
```

必需映射缺失、来源被禁用或不是上游节点时，工作流会在验证或执行阶段失败。NodeRun 保存当次 ContextPackage 快照；自动重试耗尽后，用户可在工作空间修正配置并从失败检查点重新排队。

人工确认节点：

```text
RUNNING → WAITING_HUMAN
  approve          → 从下一节点恢复
  request_changes  → 带反馈重跑 reviewNode
  regenerate       → 新 attempt / 新 Artifact 版本
  reject           → CANCELED
```

Decision 使用 `Idempotency-Key`。HTTP 只写入决策并重新排队；Worker 用 LangGraph `Command({ resume })` 恢复。Worker 重启后会读取 PostgreSQL checkpoint，队列也会重新认领锁超时的 `running` 任务，不在 HTTP 请求中等待长任务。
