-- Publish a new version for each active employee so rich, readable artifacts are
-- part of the role contract without rewriting historical execution snapshots.
CREATE TEMP TABLE readable_artifact_versions AS
SELECT
  e.id AS employee_id,
  e.current_version_id AS previous_version_id,
  gen_random_uuid() AS next_version_id,
  (SELECT max(all_versions.version) + 1 FROM ai_employee_versions all_versions WHERE all_versions.employee_id = e.id) AS next_version,
  v.role_prompt,
  v.model_policy_id,
  v.default_task,
  v.output_requirements
FROM ai_employees e
JOIN ai_employee_versions v ON v.id = e.current_version_id
WHERE e.status = 'active';

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT
  next_version_id,
  employee_id,
  next_version,
  role_prompt || E'\n\n【成果表达与信息设计规范】先给读者结论和关键信息，再展开依据与细节。长文本使用结构化 Markdown，采用清晰的二、三级标题和短段落；比较、清单、预算、KPI、风险矩阵、受众或物料映射优先使用 Markdown 表格；时间线、用户旅程、审批链和执行路径优先使用编号步骤，必要时使用 Mermaid flowchart。适合表格的数据输出为字段稳定的 JSON 对象数组，便于前端渲染为真正表格。不要把所有内容写成同一种卡片式段落，不要用密集长句堆满页面。根输出仍须严格遵守任务 JSON Schema。',
  model_policy_id,
  default_task,
  output_requirements || E'\n展示要求：关键信息置顶，正文具有清晰层级；适合比较、映射、时间线或流程的内容应使用表格、步骤或流程图表达。'
FROM readable_artifact_versions;

INSERT INTO employee_capabilities(employee_version_id, capability_id, enabled, config)
SELECT mapping.next_version_id, capability.capability_id, capability.enabled, capability.config
FROM readable_artifact_versions mapping
JOIN employee_capabilities capability ON capability.employee_version_id = mapping.previous_version_id
ON CONFLICT DO NOTHING;

UPDATE ai_employees employee
SET current_version_id = mapping.next_version_id, updated_at = now()
FROM readable_artifact_versions mapping
WHERE employee.id = mapping.employee_id;

DROP TABLE readable_artifact_versions;
