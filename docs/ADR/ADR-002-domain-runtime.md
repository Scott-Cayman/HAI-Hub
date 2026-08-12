# ADR-002：AgentOS Domain 与 Runtime 分离

产品 Domain 不导入 LangGraph 类型。Runtime 只能通过 `WorkflowRuntimeAdapter` 消费发布后的工作流版本，保证替换执行引擎不会破坏员工、能力、Artifact 和 UI。

