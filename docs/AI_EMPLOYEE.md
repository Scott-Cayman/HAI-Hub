# AI Employee

员工由岗位、头像、Role Prompt、具体模型渠道、默认任务、输出要求和 Capability 组成。头像可上传 JPG/PNG/WebP，或填写 HTTP(S) 图片 URL；员工中心、工作流画布、节点 Inspector 与运行工作台读取同一配置，未设置时显示姓名首字占位。

每次“迭代能力”创建新版本，工作流版本固定引用员工版本。OpenAI-compatible 与 Ollama 均为员工级选择，不同员工可绑定不同渠道和具体模型。当前 Seed 员工默认使用具备视觉能力的 `ollama / gemma4:26b`。

首版 Seed：Manager 中枢、调研师、客户分析师、策划师 A、设计师 A、采购 A（停用占位）。
