# ADR-003：LangGraph 运行时与边界

状态：Accepted（2026-08-11）

第一版使用 `LangGraphRuntimeAdapter` 编译 AgentOS 工作流，并通过 `PostgresSaver` 实现 checkpoint、interrupt、resume 与节点重试。检查点位于 `agenthub_runtime` schema；产品 Run、NodeRun、Artifact、HumanDecision 与 RunEvent 继续位于 AgentHub 业务表。

LangGraph 依赖和类型仅允许出现在 `packages/workflow-runtime`。Worker 通过纯 AgentOS 类型和 hooks 执行业务副作用，Web 与 Domain 均不直接依赖 `StateGraph`。这一边界保留未来替换 `TemporalRuntimeAdapter` 的可能性。
