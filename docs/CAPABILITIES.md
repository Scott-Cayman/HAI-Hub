# Capabilities

首版能力：`web_search`、`image_generation`、`file_read`、`knowledge_retrieval`、`structured_output`。

能力通过统一 `CapabilityExecutor` 调用。`image_generation` 在服务端有两种实现：

- Real：Vercel AI SDK `generateImage` + OpenAI-compatible image provider，支持独立 `OPENAI_IMAGE_BASE_URL` 和 `OPENAI_IMAGE_API_KEY`，保存二进制到对象存储。
- Mock：生成标有 `MOCK VISUAL ARTIFACT` 的 SVG，Artifact 内容包含 `isMock: true`。

业务节点不直接读取 API Key，也不判断具体 Provider。

生产环境已使用 `gpt-image-1-mini` 完成真实 PNG 生成验收；OpenAI 文本渠道和图片渠道使用独立密钥/地址，避免仅支持图片的中转被误选为员工文本模型。
