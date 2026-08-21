CREATE TABLE IF NOT EXISTS gpt_capability_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES api_channels(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  employee_version_id uuid REFERENCES ai_employee_versions(id) ON DELETE SET NULL,
  agent_key text NOT NULL,
  capability_key text NOT NULL,
  remote_session_id text NOT NULL,
  provider_thread_id text,
  status text NOT NULL DEFAULT 'active',
  last_used_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gpt_capability_session_scope_unique UNIQUE(channel_id, project_id, agent_key, capability_key)
);

CREATE INDEX IF NOT EXISTS gpt_capability_sessions_project_idx
  ON gpt_capability_sessions(project_id, last_used_at);

INSERT INTO capabilities(id, key, name, description, provider_type, risk_level, config_schema) VALUES
('40000000-0000-4000-8000-000000000006', 'gpt_web_search', 'GPT 联网搜索', '通过 GPT-FastAPI 调用 ChatGPT 网页联网检索并返回可核验来源', 'tool', 'read', '{"channel":"gpt_fastapi"}'),
('40000000-0000-4000-8000-000000000007', 'gpt_image_generation', 'GPT 图像生成', '通过 GPT-FastAPI 独立会话生成真实图片并保存到项目成果', 'tool', 'external_action', '{"channel":"gpt_fastapi"}'),
('40000000-0000-4000-8000-000000000008', 'gpt_file_read', 'GPT 文件读取', '上传项目文件到 GPT-FastAPI 并读取、分析附件内容', 'tool', 'read', '{"channel":"gpt_fastapi","max_files":10,"max_file_mb":25}'),
('40000000-0000-4000-8000-000000000009', 'gpt_knowledge_retrieval', 'GPT 知识检索', '基于 GPT 独立会话、项目上下文与附件检索项目知识', 'tool', 'read', '{"channel":"gpt_fastapi"}'),
('40000000-0000-4000-8000-000000000010', 'gpt_structured_output', 'GPT 结构化输出', '通过 GPT-FastAPI Responses 接口生成可校验 JSON 成果', 'tool', 'read', '{"channel":"gpt_fastapi","format":"json"}')
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  provider_type = EXCLUDED.provider_type,
  risk_level = EXCLUDED.risk_level,
  config_schema = EXCLUDED.config_schema,
  updated_at = now();
