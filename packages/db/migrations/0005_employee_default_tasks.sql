UPDATE ai_employee_versions
SET
  default_task = '项目组建与动态调度',
  output_requirements = '输出统一项目 Brief、任务卡、员工分工、阶段汇报与决策记录。'
WHERE id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000001');

UPDATE ai_employee_versions
SET
  default_task = '外部情报搜集',
  output_requirements = '输出有来源、可核验的外部情报与研究摘要。'
WHERE id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000002');

UPDATE ai_employee_versions
SET
  default_task = '客户分析',
  output_requirements = '输出客户目标、受众、约束、验收标准与关键风险。'
WHERE id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000003');

UPDATE ai_employee_versions
SET
  default_task = '策略策划',
  output_requirements = '输出目标、策略、主题、内容结构、执行路径与衡量方式。'
WHERE id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000004');

UPDATE ai_employee_versions
SET
  default_task = '视觉设计',
  output_requirements = '输出视觉方向、图像 Prompt、设计说明与可复用图像成果。'
WHERE id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000005');
