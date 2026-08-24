# Capabilities

首版能力：`web_search`、`image_generation`、`file_read`、`knowledge_retrieval`、`structured_output`。

能力通过统一 `CapabilityExecutor` 调用。`image_generation` 在服务端有两种实现：

- Real：Vercel AI SDK `generateImage` + OpenAI-compatible image provider，支持独立 `OPENAI_IMAGE_BASE_URL` 和 `OPENAI_IMAGE_API_KEY`，保存二进制到对象存储。
- 测试不再提供运行时 Mock 图片。图片生成必须经过已配置、已验证的真实图片渠道；失败时保留错误与重试入口。

业务节点不直接读取 API Key，也不判断具体 Provider。

生产环境已使用 `gpt-image-1-mini` 完成真实 PNG 生成验收；OpenAI 文本渠道和图片渠道使用独立密钥/地址，避免仅支持图片的中转被误选为员工文本模型。

## GPT-FastAPI 独立能力

系统新增五项独立能力，原有 `web_search` 和 `image_generation` 不改名、不替换执行器，也不会自动切换到 GPT-FastAPI：

| 能力键 | 中文名 | 作用 |
|---|---|---|
| `gpt_web_search` | GPT 联网搜索 | 调用 ChatGPT 网页联网检索，并要求返回可核验来源 URL |
| `gpt_image_generation` | GPT 图像生成 | 通过 GPT-FastAPI 生成图片并保存到 AgentHub 对象存储 |
| `gpt_file_read` | GPT 文件读取 | 临时上传项目附件，读取分析后删除远端临时文件 |
| `gpt_knowledge_retrieval` | GPT 知识检索 | 基于项目上下文、会话历史和附件检索内部知识 |
| `gpt_structured_output` | GPT 结构化输出 | 通过 Responses 接口生成并校验 JSON 对象 |

管理员需要在“API 渠道”中新建 `GPT-FastAPI` 渠道，填写服务根地址和 Project Token，并选择上述五项能力。多智能体 Project Token 还必须填写远端已注册并授权的 `Agent ID`；AgentHub 会同时发送 `X-Agent-ID` 并在创建 Session 时写入 `agent_id`。Token 只在服务端加密保存，列表接口与浏览器端不会返回明文。

Worker 按“渠道 + 项目 + 员工版本（或节点）+ GPT 能力”持久化独立 `session_id`，同一智能体持续复用上下文，不同能力不共享 ChatGPT 网页对话。文件能力单文件限制 25 MB、每次最多 10 个、单次聚合最多 80 MB。正常情况下使用 GPT-FastAPI 的上传文件与 `file_ids`；若服务端返回已知的 `file_ids` 长度校验错误，文本类文件和 PDF 会在 AgentHub 内提取原文后继续交给 GPT 分析，并在成果中记录 `fileTransport: local_text_fallback`，不把降级路径伪装成远端附件成功。

上线前可用下列命令做真实接口冒烟验收；脚本不会输出 Token，并在完成后删除测试会话和临时文件：

```bash
GPT_FASTAPI_TOKEN='<Project Token>' GPT_FASTAPI_AGENT_ID='<远端 Agent ID，多智能体项目必填>' pnpm test:gpt-smoke
```
