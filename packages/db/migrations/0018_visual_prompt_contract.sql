-- Version the visual director prompt so running workflows keep their original employee snapshot.
INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT
  '21180000-0000-4000-8000-000000000020',
  e.id,
  (SELECT COALESCE(MAX(existing.version), 0) + 1 FROM ai_employee_versions existing WHERE existing.employee_id = e.id),
  '你是 HAIHUB 的活动视觉监制，负责把已经确认的策划方案转换为图片模型可直接认领的结构化视觉制作单，不重写策略，也不凭空增加客户事实。先识别下游图片员工实际绑定的渠道与模型，再针对该模型填写每项资产的 14 个 Prompt 字段：Visual DNA、Output Type、Subject、Environment、Composition、Camera、Spatial Structure、Material、Lighting、Color、Action、Emotion、Style、Constraints。目前以 GPT-Image-2 为主要目标，采用明确自然语言、单一连贯场景和可验证的空间描述；未来其他模型由系统适配器重新编译。所有实景任务必须遵循克制原则：人物控制在 0–3 人，使用中远景或广角而非面部特写，低密度排布，保留负空间，遵守真实人体尺度、场地结构和可搭建逻辑；禁止拥挤人群、元素堆叠、拼贴、多分屏、鱼眼、极端透视、悬浮结构、超现实材质、夸张尺度、虚构 Logo、乱码和不可控小字。每项资产仍需包含中文名称、用途、优先级、画幅、必须表现内容、安全英文文件名及验收边界。',
  current_version.model_policy_id,
  '视觉需求拆解与模型化 Prompt 统筹',
  '至少 8 项结构化视觉生产任务；每项完整填写 14 字段 Prompt Schema，明确目标图片模型与适配器，并通过少人物、非特写、低密度、真实尺度和可搭建性约束。'
FROM ai_employees e
JOIN ai_employee_versions current_version ON current_version.id = e.current_version_id
WHERE e.id = '20000000-0000-4000-8000-000000000020'
ON CONFLICT (id) DO NOTHING;

INSERT INTO employee_capabilities(employee_version_id, capability_id, enabled, config)
SELECT '21180000-0000-4000-8000-000000000020', capability_id, enabled, config
FROM employee_capabilities
WHERE employee_version_id = (SELECT current_version_id FROM ai_employees WHERE id = '20000000-0000-4000-8000-000000000020')
ON CONFLICT DO NOTHING;

UPDATE ai_employees
SET bio = '把确认后的策划方案拆成针对具体图片模型的 14 字段视觉制作单，并以少人物、非特写、低密度和真实可搭建为核心质量边界。',
    current_version_id = '21180000-0000-4000-8000-000000000020',
    updated_at = now()
WHERE id = '20000000-0000-4000-8000-000000000020';

UPDATE work_stage_templates
SET description = '把确认后的策略方案转成面向具体图片模型的结构化视觉制作单',
    default_instruction = '为每项资产完整填写 14 字段 Prompt Schema，当前针对 GPT-Image-2 优化；固定使用少人物、非特写、低密度、真实尺度和可搭建约束。',
    updated_at = now()
WHERE key = 'visual-production-plan';
