# Tech Stack

实际安装版本（2026-08-11）：

| 层 | 技术 | 版本 |
|---|---|---|
| Web | Next.js / React | 16.3.0 / 19.2.8 |
| Language | TypeScript | 6.0.3，`strict: true` |
| Canvas | @xyflow/react | 12.11.2 |
| UI | Tailwind CSS / Motion / Manrope | 4.3.3 / 13.0.0 / 5.3.0 |
| State | Zustand / TanStack Query | 5.0.14 / 5.101.4 |
| Validation | Zod | 4.4.3 |
| Database | PostgreSQL 16 + pgvector / Drizzle | 0.45.2 |
| AI | Vercel AI SDK / OpenAI / Anthropic | 7.0.58 / 4.0.36 / 4.0.36 |
| Runtime | @langchain/langgraph / checkpoint-postgres | 1.4.9 / 1.0.4 |
| Tests | Vitest / Playwright | 4.1.10 / 1.62.1 |
| Deploy | systemd + native Node / pnpm | 宿主 Node 24.12.0 / pnpm 11.6.0 |

服务器采用 systemd 生产进程（Web + Worker）接入宿主 PostgreSQL 16；`compose.yml` 同步保留完整的隔离容器部署方案，二者共用同一迁移、环境变量和对象存储边界。
