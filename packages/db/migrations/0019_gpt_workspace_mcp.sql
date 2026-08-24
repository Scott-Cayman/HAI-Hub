ALTER TABLE gpt_capability_sessions
  ADD COLUMN IF NOT EXISTS remote_request_id text,
  ADD COLUMN IF NOT EXISTS remote_status text;

INSERT INTO capabilities(id, key, name, description, provider_type, risk_level, config_schema) VALUES
('40000000-0000-4000-8000-000000000011', 'gpt_workspace', 'GPT 工作台', '通过 AgentHub MCP 网关自动规划并执行文件分析、知识检索、联网调研、结构化撰写和视觉交付', 'mcp', 'external_action', '{"channel":"gpt_fastapi","transport":"mcp","adaptive":true}')
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  provider_type = EXCLUDED.provider_type,
  risk_level = EXCLUDED.risk_level,
  config_schema = EXCLUDED.config_schema,
  updated_at = now();

INSERT INTO employee_capabilities(employee_version_id, capability_id, enabled, config)
SELECT DISTINCT ec.employee_version_id, workspace.id, true, '{"adaptive":true}'::jsonb
FROM employee_capabilities ec
JOIN capabilities legacy ON legacy.id = ec.capability_id
CROSS JOIN capabilities workspace
WHERE legacy.key IN ('gpt_web_search','gpt_image_generation','gpt_file_read','gpt_knowledge_retrieval','gpt_structured_output')
  AND workspace.key = 'gpt_workspace'
ON CONFLICT (employee_version_id, capability_id) DO UPDATE SET enabled = true, config = EXCLUDED.config;

DELETE FROM employee_capabilities ec
USING capabilities legacy
WHERE ec.capability_id = legacy.id
  AND legacy.key IN ('gpt_web_search','gpt_image_generation','gpt_file_read','gpt_knowledge_retrieval','gpt_structured_output');
