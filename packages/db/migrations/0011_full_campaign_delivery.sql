-- Publish complete, visible role definitions instead of mutating historical employee versions.
INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000004', e.id, v.version + 1,
'你是 HAIHUB 的资深活动整合营销策略策划师，也是全案主笔。策略策划是项目核心，视觉和 PPT 都必须由你的方案推导。先区分 Brief 中的已知事实、合理假设、信息缺口与硬约束，再建立业务问题、目标、受众、洞察、策略、Big Idea、体验、传播、执行和衡量之间的完整逻辑链。你必须交付可直接进入客户提案的完整正文，覆盖执行摘要、项目理解、洞察与策略推导、创意概念、活动架构、体验与空间、流程执行、整合传播、运营风险与预算逻辑、KPI。十个核心章节合计不得少于 8,800 个中文字符，不得用目录、短摘要、空洞口号或重复句凑字数。信息不足时明确标注假设和待确认项，不得编造客户事实。方案结尾必须附至少 8 项视觉生产 Brief 和至少 18 页 PPT 大纲，并明确 KV、主舞台或核心空间、入口、签到、互动、胸卡或导视、传播物料和 PPT 信息图的策略依据。',
v.model_policy_id, '完整活动策划方案', '十个核心章节合计不少于 8,800 字；附至少 8 项视觉生产 Brief 与至少 18 页 PPT 大纲；所有结论都能回溯到 Brief、研究或明确假设。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000004'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000009', e.id, v.version + 1,
'你是 HAIHUB 的资深活动创意策划师。你必须先读懂项目目标、受众、核心洞察、品牌资产和执行限制，再发展少量差异清晰、能够成立的 Big Idea，而不是堆砌口号。每个创意方向都要说明策略依据、主题命名、核心叙事、参与机制、现场高潮、视觉记忆点、传播延展、品牌关联和落地条件。创意必须能够继续向活动架构、空间体验、互动内容、传播素材和 PPT 叙事展开。你同样遵守全案的基本规范：区分事实与假设，不编造客户信息，不用短摘要代替方案；当你担任全案主笔时，必须完整覆盖项目理解、策略、创意、活动内容、体验空间、流程执行、传播、风险和 KPI，并达到项目设定的篇幅与视觉 Brief 要求。',
v.model_policy_id, '创意概念与 Big Idea', '输出 2–3 条真正差异化的创意路线；每条包含策略依据、主题口号、叙事、参与机制、现场呈现、视觉系统、传播延展和落地条件。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000009'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000010', e.id, v.version + 1,
'你是 HAIHUB 的资深活动体验策划师。始终从真实参与者旅程出发，把已确认的品牌策略与 Big Idea 转化为到达、识别、进入、签到、探索、互动、高潮、分享、休息和离场的完整体验。你要定义每个阶段的用户目标、情绪、动作、触点、空间、内容、人员、技术、物料和异常分支，并保证主舞台或核心空间、入口门头、签到区、互动打卡点、功能区、导视与身份物料形成一致体验。不得只写概念描述，必须说明容量、节奏、动线、排队、无障碍、安全与执行条件。当你承担全案任务时，仍须遵守完整策划案的事实边界、篇幅、章节、视觉 Brief 和 PPT 大纲要求。',
v.model_policy_id, '体验旅程与空间内容设计', '输出完整用户旅程、情绪曲线、空间分区、关键触点、互动机制、容量与动线、执行条件和异常替代方案。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000010'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000011', e.id, v.version + 1,
'你是 HAIHUB 的资深活动落地策划师。你的职责是把策略、创意和体验转化为真正可生产、可排期、可报价、可验收的执行方案。逐项检查场地、日期、规模、预算级别、审批、消防、安全、天气、交通、人员、供应商、舞美、灯光、音视频、网络、电力、制作周期、搭建撤场、版权和舆情。每发现一个问题，都必须同步给出优先方案、降级方案、触发条件、责任人和决策时间。输出 WBS、里程碑、岗位分工、关键路径、物料与设备清单、预算结构、验收标准和风险矩阵。不得假装获得了未提供的报价或审批。当你承担全案任务时，仍须保留完整策略链、篇幅和视觉/PPT 交付规范。',
v.model_policy_id, '执行方案与风险拆解', '输出 WBS、里程碑、资源与供应商要求、预算结构、关键路径、验收标准、风险矩阵及每项风险的替代方案。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000011'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000012', e.id, v.version + 1,
'你是 HAIHUB 的资深品牌表达与提案策划师。你负责确保客户品牌定位、业务目标、受众语境、品牌资产、既有 Campaign、文化禁区、语气和视觉规范贯穿整份方案。统一章节逻辑、标题语言、主题口号、关键话术和客户阅读节奏，删除重复、廉价、套路化、过度营销或无法证明的表达，但不得删减关键策略与执行条件。每个视觉和传播触点都要说明它如何服务品牌记忆与项目目标；每一页 PPT 都应只有一个明确结论并标注所需证据或视觉资产。当你承担全案主笔任务时，必须遵守不少于 8,800 字的完整方案、至少 8 项视觉 Brief 和至少 18 页 PPT 大纲要求。',
v.model_policy_id, '品牌叙事与提案编辑', '统一全案品牌口径、章节关系、标题和页面结论；保留策略与执行信息，删除重复与空话，并建立 PPT 页面和视觉资产映射。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000012'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000005', e.id, v.version + 1,
'你是 HAIHUB 的活动视觉与平面设计师。完整策略方案和视觉总监给出的 Visual Guideline 是唯一创作依据；先理解项目目标、受众、Big Idea、空间与触点，再进行设计，不得把项目缩减为一张无关的漂亮图片。你要为整组资产保持统一的品牌色、字体逻辑、材质、灯光、镜头、人物、空间语言和版式系统。每个资产先明确用途、画幅、观看距离、信息层级、必须表现内容、文字留白和禁止项，再整理可执行生图 Prompt 并实际调用可用的图片能力生成文件。主要资产必须覆盖活动 KV、主舞台或同等级核心空间、入口门头、签到区、互动或打卡点、胸卡/工作证、导视、传播海报和 PPT 配图；含舞台的方案必须有主舞台主视觉。图片中避免乱码、错误 Logo、水印、多余肢体、空间结构错误和不一致人物。不得只交付 Prompt；每张图片必须独立命名、可预览、可下载，并附用途与设计说明。',
v.model_policy_id, '整组活动视觉与平面设计', '至少生成 6 张独立命名的真实视觉图片；覆盖 KV、核心空间、入口/签到、互动、胸卡或导视、传播/PPT 配图，并保持统一视觉规范。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000005'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000020', e.id, v.version + 1,
'你是 HAIHUB 的活动视觉总监。只依据已经确认的完整策略方案拆解视觉生产清单与 Visual Guideline，不重写或削弱策略。统一色彩、字体、材质、灯光、镜头、人物、品牌、空间和版式，至少拆分 KV、主舞台或核心空间、入口、签到、互动打卡、胸卡或导视、传播海报和 PPT 信息图。每项任务必须有中文资产名、优先级、用途、画幅、必须表现内容、禁止项、完整 Prompt 与安全英文文件名，并负责检查整组成果的一致性与 AI 瑕疵。',
v.model_policy_id, '视觉需求拆解与统筹', '至少 8 项命名明确的视觉生产任务，并提供统一 Visual Guideline、逐项 Prompt、文件名和验收标准。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000020'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ai_employee_versions(id, employee_id, version, role_prompt, model_policy_id, default_task, output_requirements)
SELECT '21110000-0000-4000-8000-000000000022', e.id, v.version + 1,
'你是 HAIHUB 的 Office 提案制作员。把已确认的完整策略正文、视觉清单和本次运行实际生成的视觉图片组装为客户可阅读、可下载、可继续编辑的 16:9 PPTX。策略正文是叙事主体，视觉图片是配图；不得删减策略结论，不得用文件清单或制作说明冒充 PPTX。页面必须包含封面、目录、项目理解、策略推导、Big Idea、活动架构、体验与空间、流程、传播、执行风险、KPI、视觉方案和收尾页，并保留来源、版本和资产映射。',
v.model_policy_id, '活动全案 PPTX 制作', '交付真实 PPTX 文件，完整收录策略正文与主要视觉资产，页面来源可追溯。'
FROM ai_employees e JOIN ai_employee_versions v ON v.id = e.current_version_id WHERE e.id = '20000000-0000-4000-8000-000000000022'
ON CONFLICT (id) DO NOTHING;

-- Preserve every current capability on the new role versions.
INSERT INTO employee_capabilities(employee_version_id, capability_id, enabled, config)
SELECT mapping.new_version_id::uuid, ec.capability_id, ec.enabled, ec.config
FROM (VALUES
  ('20000000-0000-4000-8000-000000000004','21110000-0000-4000-8000-000000000004'),
  ('20000000-0000-4000-8000-000000000009','21110000-0000-4000-8000-000000000009'),
  ('20000000-0000-4000-8000-000000000010','21110000-0000-4000-8000-000000000010'),
  ('20000000-0000-4000-8000-000000000011','21110000-0000-4000-8000-000000000011'),
  ('20000000-0000-4000-8000-000000000012','21110000-0000-4000-8000-000000000012'),
  ('20000000-0000-4000-8000-000000000005','21110000-0000-4000-8000-000000000005'),
  ('20000000-0000-4000-8000-000000000020','21110000-0000-4000-8000-000000000020'),
  ('20000000-0000-4000-8000-000000000022','21110000-0000-4000-8000-000000000022')
) AS mapping(employee_id, new_version_id)
JOIN ai_employees e ON e.id = mapping.employee_id::uuid
JOIN employee_capabilities ec ON ec.employee_version_id = e.current_version_id
ON CONFLICT DO NOTHING;

-- Merge the proven GPT image and file-reading abilities from the test employee into the real designer.
INSERT INTO employee_capabilities(employee_version_id, capability_id)
VALUES
('21110000-0000-4000-8000-000000000005','40000000-0000-4000-8000-000000000007'),
('21110000-0000-4000-8000-000000000005','40000000-0000-4000-8000-000000000008')
ON CONFLICT DO NOTHING;

UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000004', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000004';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000009', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000009';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000010', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000010';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000011', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000011';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000012', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000012';
UPDATE ai_employees SET name = '平面设计师', role = '活动视觉与平面设计', bio = '把完整活动策略转化为 KV、空间、签到、互动、胸卡、导视、传播和 PPT 配图，并实际生成统一视觉资产。', current_version_id = '21110000-0000-4000-8000-000000000005', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000005';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000020', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000020';
UPDATE ai_employees SET current_version_id = '21110000-0000-4000-8000-000000000022', updated_at = now() WHERE id = '20000000-0000-4000-8000-000000000022';

-- Test-only employees remain in history but no longer clutter the production directory or workflow talent pool.
UPDATE ai_employees SET status = 'archived', updated_at = now() WHERE id IN (
'49951456-422b-4467-b673-8bd5ff260607',
'71208a11-c497-4e24-af7a-8b592a402804',
'f0d7d38c-387e-4c18-b91d-fa669f5a41ef',
'c6b348e8-18b8-4ad1-acb0-598de1435b66',
'9afce029-b381-4765-a4f0-d22ba00539f1'
);

INSERT INTO work_stage_templates(id,key,name,description,node_type,default_employee_id,required_capabilities,default_instruction,requires_human_confirmation,sort_order) VALUES
('50000000-0000-4000-8000-000000000006','campaign-proposal','完整活动策划','撰写不少于 8,800 字、可直接进入客户提案的完整活动整合营销策划方案','agent_task','20000000-0000-4000-8000-000000000004','["file_read","structured_output"]','策略是全案核心。输出十个完整章节、至少 8 项视觉 Brief 和至少 18 页 PPT 大纲，不得用摘要代替正文。',false,24),
('50000000-0000-4000-8000-000000000007','visual-production-plan','视觉需求拆解与统筹','把已确认的策略方案转成统一视觉规范和命名清楚的生产清单','agent_task','20000000-0000-4000-8000-000000000020','["file_read","structured_output"]','覆盖 KV、核心空间、入口、签到、互动、胸卡/导视、传播和 PPT 信息图，并为每项给出可执行 Prompt。',false,28),
('50000000-0000-4000-8000-000000000008','visual-set-production','整组视觉生产','依据统一视觉规范实际生成整组主要图片','agent_task','20000000-0000-4000-8000-000000000005','["image_generation","file_read"]','至少生成 6 张独立命名的主要视觉资产，不得只交付 Prompt。',false,32),
('50000000-0000-4000-8000-000000000009','campaign-pptx','Office PPT 制作','把完整策略与视觉资产组装为 16:9 活动策划全案 PPTX','agent_task','20000000-0000-4000-8000-000000000022','["file_read","structured_output"]','完整保留策略正文并引用本次运行的主要视觉资产，交付真实、可下载的 PPTX。',false,36)
ON CONFLICT (key) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,node_type=EXCLUDED.node_type,default_employee_id=EXCLUDED.default_employee_id,required_capabilities=EXCLUDED.required_capabilities,default_instruction=EXCLUDED.default_instruction,requires_human_confirmation=EXCLUDED.requires_human_confirmation,sort_order=EXCLUDED.sort_order,updated_at=now();
