# GPT-FastAPI 能力接入与验收记录

- 日期：2026-08-14
- AgentHub：`192.168.9.168:/opt/agenthub`
- GPT-FastAPI：`http://192.168.10.48:3061`
- 接入方式：Project Token + 独立 `session_id`
- 安全说明：本文不记录 Project Token 明文。

## 接入结果

已新增五项独立能力，未修改原有 `web_search` 与 `image_generation`：

| 能力键 | 中文名 | 接口路径 | 接入状态 |
|---|---|---|---|
| `gpt_web_search` | GPT 联网搜索 | `/v1/sessions/{session_id}/messages` | 已接入；真实检索与来源 URL 验收通过 |
| `gpt_image_generation` | GPT 图像生成 | `/v1/images/generations` | 已接入；真实 PNG 生成和存储验收通过 |
| `gpt_file_read` | GPT 文件读取 | `/v1/files` + session messages | 已接入；文本附件读取验收通过，当前服务版本使用可观测回退 |
| `gpt_knowledge_retrieval` | GPT 知识检索 | `/v1/files` + session messages | 已接入；完整真实验收未完成，原因见下文 |
| `gpt_structured_output` | GPT 结构化输出 | `/v1/responses` | 已接入；完整真实验收未完成，原因见下文 |

五项能力均使用独立英文键和中文名，名称都包含 `GPT`。Worker 按“渠道 + 项目 + 员工版本（或节点）+ 能力”持久化 session 映射。

## 已通过的工程检查

- `pnpm typecheck`：通过，覆盖 9 个工作区项目。
- `pnpm lint`：通过，Web 与 Worker 均无警告。
- `pnpm test`：11 个测试文件、52 项测试全部通过。
- `pnpm build`：Next.js 生产构建与 Worker 构建通过。
- Token 身份：`project_id=agenthub1.0`，多智能体模式已启用。
- Worker 池：容量 3，测试前后均可恢复为 3 个可用 Worker。

## 真实接口问题与处理

### 1. `file_ids` 校验定义错误

实时 OpenAPI 中 `SessionMessageRequest.file_ids` 同时出现数组 `maxLength: 10` 和元素字符串 `maxLength: 10`。服务上传返回的合法 ID 形如 `file_<32 位标识>`，必然超过 10 字符，因此在 session message 中引用合法文件时返回：

```text
HTTP 422: file_ids[0] ensure this value has at most 10 characters
```

AgentHub 的处理：仍优先使用正式 `/v1/files` 上传与 `file_ids`；仅识别到这一特定 422 时，对文本类文件和 PDF 本地提取原文，再通过 session message 交给 GPT 分析。成果写入 `fileTransport: local_text_fallback`，不会把回退伪装成远端附件成功。待 GPT-FastAPI 修复校验后，无需改 AgentHub 即会自动恢复正式文件绑定路径。

### 2. 内嵌文件兼容路径不可用

依据实时 OpenAPI 尝试过 Chat Completions 的消息内嵌文件与 Responses 的 `input_file`：一条返回 HTTP 500，另一条长期无响应。该路径未进入生产实现，避免不可控挂起。

### 3. 浏览器页面瞬时故障

图像验收曾收到一次：

```text
HTTP 500: Provider error: Could not find chat input element
```

Worker 池随后恢复，重试批次完成了真实图片生成。客户端只针对明确的页面选择器、导航或 503 运行层故障做最多两次有限重试；参数、鉴权和业务错误不重试。

### 4. 未完成的长响应验收

批量验收中，GPT 知识检索在网页 Worker 层长时间没有返回；拆分后的 GPT 知识检索与 GPT 结构化输出独立测试也在等待外部浏览器响应时由人工停止。测试进程、测试 session 与测试文件均已清理。

这两项记录为“接口和执行器已接入，外部真实验收未完成”，不记录为成功。生产运行会保留 HTTP 状态、脱敏错误和 Run Event，便于后续复测。

## 后续复测

可按单项执行，避免某个慢请求阻塞全部能力：

```bash
GPT_FASTAPI_TOKEN='<Project Token>' GPT_SMOKE_ONLY=gpt_knowledge_retrieval pnpm test:gpt-smoke
GPT_FASTAPI_TOKEN='<Project Token>' GPT_SMOKE_ONLY=gpt_structured_output pnpm test:gpt-smoke
```

如需彻底取消文件回退，应先在 GPT-FastAPI 修复 `SessionMessageRequest.file_ids` 的元素长度约束，并用真实 `file_...` ID 验证成功。

## 生产上线结果

- 上线目录：`/opt/agenthub`
- 上线前快照：`/opt/agenthub-backups/pre-gpt-capabilities-20260814-102924`
- 数据库迁移：成功，`gpt_capability_sessions` 已创建，五项 GPT 能力已写入 `capabilities`。
- API 渠道：`gpt-fastapi-agenthub` 已创建并启用，Token 已加密保存，鉴权测试成功。
- 渠道测试结果：项目 `agenthub1.0`，GPT-FastAPI Worker `3/3` 可用。
- AgentHub 服务：Web 与 Worker 均为 `active`，`/api/health/ready` 返回 `ready`。
- 页面检查：`/capabilities` 返回 HTTP 200；原五项能力仍保留，新五项 GPT 能力均为启用状态。
- 服务日志：本次重启后未发现 error 级日志。
- 员工绑定：新能力初始 `employeeCount=0`，未擅自修改现有员工版本；管理员可按需分配并在工作流节点使用。
