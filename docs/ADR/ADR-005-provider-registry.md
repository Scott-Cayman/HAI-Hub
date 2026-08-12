# ADR-005：Vercel AI SDK Provider Registry

员工保存逻辑模型策略，不保存散落的具体模型 ID。`model-router` 是 OpenAI/Anthropic 的唯一入口；模型 ID 可由服务端环境覆盖。

