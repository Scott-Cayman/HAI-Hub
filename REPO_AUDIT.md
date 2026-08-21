# Repository Audit

审计日期：2026-08-10

## 初始状态

- 本地工作区 `C:\Users\Administrator\Documents\策划方案` 为空，没有可复用仓库或用户改动。
- 目标服务器已有多个业务仓库，其中若干存在未提交修改；本项目没有覆盖或复用它们。
- 服务器具备 Ubuntu 24.04、Node 24、pnpm、Docker/Compose、PostgreSQL 客户端和 nginx。
- `3010–3019` 初始均空闲；AgentHub 使用独立目录和端口 `3010`。

## 决策

- 新建 pnpm workspace，不迁移或覆盖任何既有项目。
- 生产部署使用独立 systemd Web/Worker 服务与宿主 PostgreSQL 16，不新增公网数据库端口；`compose.yml` 同步保留隔离容器部署方案。
- 项目部署在 `/opt/agenthub`，旧 release 保留为 `/opt/agenthub-backup-20260810185000`，不触碰服务器其他脏仓库。
- 生产执行已切换为真实模型；文本默认使用已验证的 Ollama Gemma，图片使用独立的 OpenAI 兼容渠道。渠道缺失或验证失败会中止对应环节，不会伪装成功。
- 方案提到的两张 UI 参考图未随文件提供，视觉按文字规范完成：白色、低边框、轻量色彩、大留白、强调数据流动而非暗黑科技风。
