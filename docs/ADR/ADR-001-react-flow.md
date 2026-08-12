# ADR-001：React Flow

采用 `@xyflow/react` 作为画布交互层。React Flow node/edge 不是第二套 Domain，只从 `WorkflowDefinition` 派生；所有保存与运行仍经过 AgentOS Zod Schema。

