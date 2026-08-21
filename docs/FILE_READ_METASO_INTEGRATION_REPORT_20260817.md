# 文件读取与秘塔联网搜索接入验收记录

日期：2026-08-17

## 本次范围

- `web_search`：切换为秘塔 AI 搜索 API 的真实工具调用。
- `file_read`：从项目上传存储读取真实文件并解析文本。
- 按用户最新要求，未继续配置或测试知识库检索、结构化输出和图像生成。

## 实现结果

### 联网搜索

- 渠道平台：`metaso`
- 接口：`POST /api/open/search/v2`
- 鉴权：Bearer API Key，密钥由 AgentHub 加密保存，不进入源码、事件正文或成果内容。
- 工作流：节点声明 `web_search` 后，Worker 调用秘塔；回答和来源保存为 `web_search_evidence`，随后交给员工模型整理最终成果。
- 管理端：API 控制台可以创建秘塔渠道并执行真实联网搜索测试。

### 文件读取

- 工作流：节点声明 `file_read` 且项目有上传附件时，Worker 从 `UPLOAD_STORAGE_PATH` 读取文件，保存 `file_read_evidence`，并把提取文本传给员工模型。
- 支持解析：PDF、TXT、Markdown、CSV、JSON、XML、HTML、YAML。
- 安全限制：提取文本最多进入运行上下文 50,000 字符。
- 无附件项目：不会因 `file_read` 被声明而失败，继续使用文本 Brief 和上游成果。

## 验证结果

- 全量单元测试：56 项通过。
- lint：Web、Worker 通过。
- build：全部 workspace、Next.js Web、Worker 通过。
- 秘塔 API 直连：成功，返回正文及 25 个来源。
- AgentHub 秘塔渠道真实通信：成功，约 10.8 秒，返回 20 个来源。
- 生产文件读取：真实写入临时 TXT、经对象存储读取和能力执行器解析成功；临时目录已清理。
- 生产健康检查：`ready`，Web/Worker active，Worker 数量 1。

## 当前限制与后续方案

项目创建页目前只提供单个 PDF 上传入口（10 MB、80 页以内）。执行器已经支持多种文本格式，但员工还不能从界面追加 TXT、Markdown、CSV 等文件。若后续需要通用文件读取，应新增项目附件表、多文件上传接口、附件选择器，并让节点按显式附件 ID 读取，避免默认把全部项目文件注入每个节点。

## 回滚点

- 生产源码快照：`/opt/agenthub-backups/pre-file-read-metaso-20260817-094057`
- 当前工作副本快照：`pre-metaso-search-20260817-093032.tar.gz`
