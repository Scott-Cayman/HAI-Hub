# Implementation Status

更新日期：2026-08-11

| Phase | 状态 | 结果 |
|---|---|---|
| 0 Repository Audit | DONE | 新建独立仓库，避开服务器所有脏工作区 |
| 1 Design System + Shell | DONE | 白色轻盈设计系统、首页、导航、管理壳层 |
| 2 Workflow Canvas | DONE | React Flow 节点/边、拖拽、连接、删除、Inspector、员工、开关、指令、JSON 导入导出、版本保存 |
| 3 Workspace | DONE | 左流程、中成果流转、右 Manager、SSE、Handoff、Deliverables |
| 4 员工中心 | DONE | 列表、招聘、编辑、复制、停用/归档、版本、Role Prompt、员工级渠道与模型选择、头像 URL/上传与全站同步 |
| 5 能力中心 | DONE | 5 项能力、启停、员工版本绑定、风险级别；Worker 执行前强制校验全局启用和员工授权 |
| 6 Database | DONE | PostgreSQL/pgvector、Drizzle Schema、SQL migration、seed、repository |
| 7 AgentOS Domain | DONE | Zod Schema、图验证、真实 Edge Mapping、ContextPackage、GraphPatch、lineage、单测 |
| 8 Runtime | DONE | 独立 Worker、LangGraph StateGraph、PostgreSQL checkpointer、节点重试/人工重试、interrupt / resume、陈旧任务恢复 |
| 9 Model Provider | DONE | OpenAI / Ollama 员工级路由、实时模型目录、Gemma 结构化修复、真实渠道回退记录、Model Usage 审计 |
| 10 Manager | DONE | 项目理解、推荐工作流、派工、汇报、GraphPatch 建议 |
| 11 Demo Employees | DONE | Manager、策划师 A、设计师 A 等版本化 Seed |
| 12 Image Generation | DONE | OpenAI-compatible 图像中转已配置并完成真实 PNG 生成；密钥仅保存在服务器受限环境文件 |
| 13 Human Confirmation | DONE | approve / request_changes / regenerate / reject、幂等 decision、resume |
| 14 Demo | DONE | 生产服务已部署；机器人话剧闭环在 1440px、1920px 两组 Playwright 项目中通过 |

## 最近验证

- `pnpm lint`：通过
- `pnpm typecheck`：通过
- `pnpm test`：27 项 Domain / ContextPackage / Capability / Model Router / LangGraph Runtime 单测通过
- `pnpm build`：通过，Next.js 生产构建成功
- `pnpm test:e2e`：2 项通过（1440px、1920px），覆盖创建项目 → 画布 → 执行 → V1 图片 → 修改反馈 → V2 图片 → 再次人工确认 → 完成，并验证反馈进入 V2 Prompt
- Edge Mapping 生产验收：逐节点 `input_snapshot` 仅保存显式 `ContextPackage`；V2 图片正确引用 V1，`supersedes_artifact_id` 与输入产物血缘均已核对
- Model Usage 生产验收：完整闭环记录真实调用、图片数量、Token 与累计延迟；渠道回退原因和实际 Provider / Model 均可审计
- Ollama 生产验收：`192.168.8.151:11434` 运行 0.20.5，AgentHub 服务端可直连；17 个现有模型实时可见，嵌入/重排模型不可选为员工主模型
- Gemma 生产闭环：Ollama `/api/show` 确认 `gemma4:26b` 为 25.8B 且支持 vision / tools / thinking；六位 Seed 员工均已发布 26B 当前版本
- 任意员工节点验收：画布中新建的普通 `agent_task` 已真实调用所绑定员工模型并产出 `agent_output`，不再落入固定交付物分支
- 图像生产验收：运行 `411d1773-18ca-495e-8da3-0a329efb49b3` 完成 6 节点闭环，记录 5 次调用、5,430 输入 token、3,084 输出 token、1 张真实图片，所有 6 个 Artifact 均 `isMock=false`
- 员工版本绑定：Manager 当前 v3，其余 Seed 员工当前 v2；当前 QA 工作流已换绑新版本，NodeRun 保存实际 provider / modelId / config 快照
- 失败重试生产验收：隔离 QA 运行因必需映射缺失进入 `failed`，错误卡片与“从失败处重试”可见；重试接口返回 `queued`，Worker 重新执行并累计节点 attempt
- 视觉 QA：1440×900、1920×1080 生产截图检查通过，工作区三栏、流程卡、交付物与失败卡片无横向溢出或遮挡
- 生产健康检查：`ready`，运行模式 `hybrid`，Ollama 文本和 OpenAI-compatible 图片生成均已配置，Web 与 Worker systemd 服务均为 `active`
- Runtime checkpoint：`agenthub_runtime` PostgreSQL schema 已创建并持续写入
- 持久恢复：运行停在 `waiting_human` 后重启 Worker，再提交 `approve`，成功恢复到 `completed`
- 人工拒绝：全新生产运行从 `waiting_human` 提交 `reject`，经 LangGraph 恢复后进入 `canceled`
- 访问地址：`http://192.168.9.168:3010`

## 已知外部条件

- 缺少方案提到的图片 1 / 图片 2，无法做逐图并排视觉比对。
