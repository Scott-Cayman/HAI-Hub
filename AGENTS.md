# AgentHub 接管开发规范

## 项目位置与结构

- 生产服务器：`192.168.9.168`
- 生产项目根目录：`/opt/agenthub`
- Web/API：`apps/web`；执行 Worker：`apps/worker`
- 核心包：`packages/db`、`packages/model-router`、`packages/workflow-runtime`、`packages/agent-os`
- 数据库迁移：`packages/db/migrations`；部署与服务定义：`scripts`、`deploy`

## 产品与模型配置位置

- `/admin` 是系统级 **API 控制台**：统一管理 OpenAI 兼容、Ollama 等渠道的地址、加密凭证、能力声明、模型目录和通信测试。入口只放在左下角“系统设置”，不放进普通业务导航。
- `/employees/:id` 的“模型”页签负责员工级渠道和模型绑定；配置随员工版本固化，不同员工可使用不同模型。
- 工作流画布和项目空间只展示用户需要的员工、模型名称、连接状态、执行状态和用量；不得展示 API Key、完整请求体、原始 JSON 或内部错误堆栈。
- 文本、视觉理解、图片生成和向量模型是不同能力，渠道必须显式声明并通过对应真实通信测试后才能被路由。

## 开发规则

- 生产模式不得用 Mock 冒充成功；模型或图片渠道不可用时应明确失败并保留检查点。
- 画布保存的 `WorkflowDefinition` 必须与 Worker 实际执行一致；节点输入来自上游 Artifact，人工确认必须可持久暂停和恢复。
- 所有密钥仅在服务端加密保存和使用，不进入浏览器、日志、员工版本或产出物。
- 数据库变更必须新增迁移，禁止直接手改生产表；API、类型、Worker 和界面应同步修改。
- 合入前至少运行：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm --filter @agenthub/web build`。
- 生产由 `agenthub-web`、`agenthub-worker` 两个 systemd 服务运行；发布前备份代码与 PostgreSQL，健康检查失败必须回滚。

## AI 文档解析规范

- 所有需要交给 AI 阅读的用户文件，必须经服务端统一文档解析入口处理；新建项目、项目空间和未来新增的 AI 附件入口不得各自实现 PDF/Office 文本提取。
- 精确解析默认使用 MinerU `vlm`，开启表格、公式和 OCR；HTML 使用 `MinerU-HTML`。纯文本类文件也必须经过同一任务、状态和存储接口，可在服务端本地规范化。
- 支持 PDF、Word、PPT、Excel、常见图片、HTML 与常见文本格式，单文件上限 200MB；格式、大小和解析状态必须由前后端共同校验。
- 原文件和解析后的 Markdown 必须分别保存并与项目、Artifact 关联；Worker 和模型只读取已完成的解析结果，解析失败时明确停止，不得把空内容或 Mock 当作成功。
- MinerU Token 仅允许写入服务器环境变量 `MINERU_API_TOKEN`；不得进入浏览器、数据库产出物、日志、源码或示例配置。签名上传地址和结果下载地址也不得暴露给浏览器。
- 头像、封面等不需要 AI 阅读的纯媒体上传，以及工作流 JSON 导入，不经过文档解析服务；新增上传入口时必须先明确文件是否会成为 AI 上下文。

本地开发：`pnpm install` → `pnpm db:migrate` → `pnpm dev`，Worker 另启 `pnpm dev:worker`，默认访问 `http://localhost:3010`。
